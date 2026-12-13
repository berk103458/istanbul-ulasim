import assert from "node:assert/strict";
import { test } from "node:test";
import { searchAddresses } from "../../src/core/addressSearch.js";
import { createSavedPlaces, mergeGuestPlaces, readGuestPlaces } from "../../src/core/savedPlaces.js";
import { createAppStore } from "../../src/state/store.js";

const place = (id, address, sort = 0) => ({ id, type: id === "ev" || id === "is" ? id : "ozel",
  name: id === "ev" ? "Ev" : id === "is" ? "İş" : "Okul", address, lat: 41.02, lng: 29.02,
  icon: id === "ev" ? "home" : id === "is" ? "work" : "konum", sort });

test("legacy Ev and İş are lifted from the device without losing coordinates", () => {
  const places = readGuestPlaces({ ev: { ad: "Ev adresi", lat: 41.02, lon: 29.02 }, is: { ad: "İş adresi", lat: 41.02, lon: 29.02 } });
  assert.deepEqual(places, [place("ev", "Ev adresi"), place("is", "İş adresi", 1)]);
});

test("merge prompts for conflicting fixed locations and named custom places while keeping independent locations", () => {
  const remote = [place("ev", "Hesaptaki Ev"), place("school-1", "Okul Caddesi", 1)];
  const guest = [place("ev", "Cihazdaki Ev"), place("school-2", "Yeni Okul Caddesi", 1), place("is", "İş Caddesi", 2)];
  const pending = mergeGuestPlaces(remote, guest);
  assert.deepEqual(pending.conflicts.map(({ guest }) => guest.id), ["ev", "school-2"]);
  const merged = mergeGuestPlaces(remote, guest, { ev: "guest", "school-2": "account" });
  assert.deepEqual(merged, { conflicts: [], places: [{ ...guest[0], sort: 0 }, remote[1], guest[2]] });
});

function memoryStorage(entries) {
  const values = new Map(entries);
  return { values, get: (key) => values.get(key), set(key, value) { values.set(key, value); return true; } };
}

test("places are saved on the device without any account", async () => {
  const store = createAppStore();
  const storage = memoryStorage([]);
  const model = createSavedPlaces(store, { storage, request: async () => { throw new Error("no server call expected"); } });
  await model.restore();
  await model.change(() => [place("is", "İş Caddesi")]);
  assert.deepEqual(storage.values.get("savedPlaces"), [place("is", "İş Caddesi")]);
  assert.deepEqual(model.places, [place("is", "İş Caddesi")]);
  assert.equal("login" in model, false);
});

test("a former signed-in user keeps their account places on the device and the session is closed", async () => {
  const store = createAppStore();
  const guest = [place("school-1", "Cihazdaki Okul")];
  store.set({ savedPlaces: guest });
  const storage = memoryStorage([["savedPlaces", guest], ["accountToken", "eski-oturum"]]);
  const calls = [];
  const model = createSavedPlaces(store, { storage, request: async (path, { method } = {}) => {
    calls.push(`${method || "GET"} ${path}`);
    if (path === "/places") return { version: 3, places: [place("ev", "Hesaptaki Ev")] };
    return null;
  } });
  await model.restore();
  assert.deepEqual(calls, ["GET /places", "POST /auth/logout"]);
  assert.equal(storage.values.get("accountToken"), null);
  assert.deepEqual(model.places.map((p) => p.id), ["ev", "school-1"]);
  assert.deepEqual(storage.values.get("savedPlaces"), model.places);
});

test("offline migration keeps the session for a later retry and shows device places", async () => {
  const store = createAppStore();
  const guest = [place("ev", "Cihazdaki Ev")];
  store.set({ savedPlaces: guest });
  const storage = memoryStorage([["savedPlaces", guest], ["accountToken", "eski-oturum"]]);
  const model = createSavedPlaces(store, { storage, request: async () => { throw new Error("unavailable"); } });
  await model.restore();
  assert.equal(storage.values.get("accountToken"), "eski-oturum");
  assert.deepEqual(model.places, guest);
});

const street = { type: "ADDRESS", name: "Yunus Emre Caddesi", lat: 41.0355582, lon: 29.1736935,
  areas: [{ name: "İstanbul", adminLevel: 4 }, { name: "Çekmeköy", adminLevel: 6 }, { name: "Merkez Mahallesi", adminLevel: 8 }] };
const query = "Merkez Mahallesi Yunus Emre Caddesi 9/1";

test("house number 9/1 missing upstream falls back to a labelled street in the right district", async () => {
  const searches = [];
  const result = await searchAddresses(query, async (text) => {
    searches.push(text);
    return [street, { ...street, type: "STOP" }];
  });
  assert.deepEqual(searches, [query, "Merkez Mahallesi Yunus Emre Caddesi"]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0], { title: street.name, area: "Merkez Mahallesi, Çekmeköy, İstanbul",
    address: "Yunus Emre Caddesi, Merkez Mahallesi, Çekmeköy, İstanbul", lat: street.lat, lng: street.lon, approximate: true });
});

test("exact door number ranks first and does not trigger a street-level retry", async () => {
  const exact = { ...street, name: "Yunus Emre Caddesi 9/1", lat: 41.036, houseNumber: "9/1" };
  const result = await searchAddresses(query, async (text) => {
    assert.equal(text, query);
    return [street, exact];
  });
  assert.equal(result[0].title, exact.name);
  assert.equal(result[0].approximate, false);
  assert.equal(result[1].approximate, true);
});

test("adres arama: aynı adlı yerlerde mahallesi de o adı taşıyan önce (Levent → Beşiktaş)", async () => {
  const { searchAddresses } = await import("../../src/core/addressSearch.js");
  const area = (ilce, mah) => [{ adminLevel: 4, name: "İstanbul" }, { adminLevel: 6, name: ilce }, { adminLevel: 8, name: mah }];
  const rows = [
    { name: "Levent", type: "PLACE", lat: 41.01, lon: 28.96, areas: area("Fatih", "Hobyar Mahallesi") },
    { name: "Levent", type: "PLACE", lat: 41.08, lon: 29.01, areas: area("Beşiktaş", "Levent Mahallesi") },
  ];
  const hits = await searchAddresses("Levent", async () => rows);
  assert.match(hits[0].area, /Beşiktaş/);
});
