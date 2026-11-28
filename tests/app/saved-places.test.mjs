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

test("login preserves device locations until the user decides and the server acknowledges the merge", async () => {
  const store = createAppStore();
  const guest = [place("ev", "Cihazdaki Ev")];
  store.set({ savedPlaces: guest });
  const values = new Map([["savedPlaces", guest]]);
  const storage = { get: (key) => values.get(key), set(key, value) { values.set(key, value); return true; } };
  let fail = true;
  const model = createSavedPlaces(store, { storage, request: async (path, { method, body }) => {
    if (path === "/auth/login") return { user: { email: "merge@example.test" }, token: crypto.randomUUID() };
    if (path === "/auth/logout") return null;
    if (!method) return { version: 5, places: [place("ev", "Hesaptaki Ev")] };
    assert.equal(body.version, 5);
    if (fail) throw new Error("unavailable");
    return { version: 6, places: body.places };
  } });
  await model.restore();
  assert.equal((await model.login({})).length, 1);
  assert.equal(values.has("accountToken"), false);
  await assert.rejects(() => model.completeImport({ ev: "guest" }), /unavailable/);
  assert.deepEqual(values.get("savedPlaces"), guest);
  fail = false;
  await model.completeImport({ ev: "guest" });
  assert.deepEqual(values.get("savedPlaces"), []);
  assert.deepEqual(model.places, guest);
  await model.logout();
  assert.deepEqual(model.places, []);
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
