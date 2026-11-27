import assert from "node:assert/strict";
import test from "node:test";

import { decodeFavoriteBackup, encodeFavoriteBackup, favoriteStopId } from "../../src/core/favorites.js";
import { KV } from "../../src/core/storage.js";
import {
  createAppStore, exportFavoriteBackup, importFavoriteBackup, restorePreferences, saveFavoriteFolders,
} from "../../src/state/store.js";
import { stubLocalStorage } from "../fixtures/helpers.mjs";

const legacyStop = { kod: "1001", ad: "Kadıköy" };
const metro = { stopId: 12, ad: "Ayrılık Çeşmesi", lat: 41, lon: 29.03, tur: "metro" };
const location = { kod: "", stopId: "", ad: "Üsküdar", lat: 41, lon: 29 };
const folder = { id: "commute", name: "İşe gidiş", lines: ["500T"], stops: [favoriteStopId(legacyStop)] };

function seedLegacy(ls, lines = ["500T"]) {
  ls.setItem("ulasim.favoriler", JSON.stringify({ t: 1, d: lines }));
  ls.setItem("ulasim.favoriDuraklar", JSON.stringify({ t: 1, d: [legacyStop] }));
}

async function reopen() {
  const store = createAppStore();
  await restorePreferences(store);
  return store;
}

test("eski favoriler korunur, ilk klasör kaydı taşınır ve klasör silme favorileri silmez", { timeout: 5000 }, async (t) => {
  const ls = stubLocalStorage(t);
  seedLegacy(ls);
  const original = ls.getItem("ulasim.favoriDuraklar");
  const store = await reopen();
  assert.deepEqual(store.get().favoriteFolders, []);
  assert.equal(ls.getItem("ulasim.favorites"), null);

  await saveFavoriteFolders(store, [folder]);
  const reopened = await reopen();
  assert.deepEqual(reopened.get().favoriteFolders, [folder]);
  assert.deepEqual(reopened.get().favoriDuraklar, [legacyStop]);
  assert.equal(ls.getItem("ulasim.favoriDuraklar"), original);

  // The current UI still writes its individual legacy preference keys.
  await KV.set("favoriler", ["14BK"]);
  assert.deepEqual((await reopen()).get().favoriteFolders, [{ ...folder, lines: [] }]);
  await saveFavoriteFolders(reopened, []);
  const afterDelete = await reopen();
  assert.deepEqual(afterDelete.get().favoriteFolders, []);
  assert.deepEqual(afterDelete.get().favoriler, ["14BK"]);
  assert.deepEqual(afterDelete.get().favoriDuraklar, [legacyStop]);
});

test("JSON yedeği eski durakları, sayısal kimlikleri, konumları ve klasörleri taşır", { timeout: 5000 }, async (t) => {
  const ls = stubLocalStorage(t);
  seedLegacy(ls, []);
  const store = await reopen();
  const favorites = {
    favoriler: ["500T", "34BZ", "9ÇN"],
    favoriDuraklar: [legacyStop, metro, location],
    favoriteFolders: [{ ...folder, stops: [legacyStop, metro, location].map(favoriteStopId) }],
  };
  const json = encodeFavoriteBackup(favorites);
  assert.deepEqual(await importFavoriteBackup(store, json), favorites);
  assert.deepEqual(JSON.parse(exportFavoriteBackup(store)), JSON.parse(json));
  assert.equal(exportFavoriteBackup(await reopen()), json);

  seedLegacy(ls, ["18K"]);
  const overlapping = encodeFavoriteBackup({
    favoriler: ["34BZ"],
    favoriDuraklar: [{ ...legacyStop, ad: "Başka ad" }],
    favoriteFolders: [{ ...folder, name: "Başka klasör adı", lines: ["34BZ"] }],
  });
  const merged = await importFavoriteBackup(store, overlapping);
  assert.deepEqual(merged.favoriler, favorites.favoriler);
  assert.deepEqual(merged.favoriDuraklar, favorites.favoriDuraklar);
  assert.deepEqual(merged.favoriteFolders, [{ ...favorites.favoriteFolders[0], lines: ["500T", "34BZ"] }]);
  assert.deepEqual(await importFavoriteBackup(store, overlapping), merged);
  assert.deepEqual(decodeFavoriteBackup(exportFavoriteBackup(await reopen())), merged);
});

test("geçersiz yedek ve başarısız depolama store'u veya önceki yedeği değiştirmez", { timeout: 5000 }, async (t) => {
  const ls = stubLocalStorage(t);
  seedLegacy(ls);
  const store = await reopen();
  await saveFavoriteFolders(store, [folder]);
  const backupBefore = ls.getItem("ulasim.favorites");
  const stateBefore = exportFavoriteBackup(store);
  let notifications = 0;
  store.subscribe(() => notifications++);
  const data = JSON.parse(stateBefore);
  for (const [input, code] of [
    ["{", "invalid-json"],
    ["null", "invalid-data"],
    [JSON.stringify({ ...data, version: 2 }), "unsupported-version"],
    [JSON.stringify({ ...data, favoriler: [500] }), "invalid-data"],
    [JSON.stringify({ ...data, favoriler: ["constructor"] }), "invalid-data"],
    [JSON.stringify({ ...data, favoriDuraklar: [{ ...legacyStop, lat: 91 }] }), "invalid-data"],
    [JSON.stringify({ ...data, favoriteFolders: [folder, folder] }), "invalid-data"],
    [JSON.stringify({ ...data, favoriteFolders: [{ ...folder, name: " " }] }), "invalid-data"],
    [JSON.stringify({ ...data, favoriteFolders: [{ ...folder, stops: ["kod:missing"] }] }), "invalid-data"],
  ]) {
    await assert.rejects(importFavoriteBackup(store, input), { name: "FavoriteBackupError", code });
  }

  ls.setItem = () => { throw new Error("Quota exceeded"); };
  await assert.rejects(importFavoriteBackup(store, encodeFavoriteBackup({
    favoriler: ["34BZ"], favoriDuraklar: [metro], favoriteFolders: [],
  })), { name: "FavoriteBackupError", code: "storage-failed" });
  assert.equal(notifications, 0);
  assert.equal(exportFavoriteBackup(store), stateBefore);
  assert.equal(ls.getItem("ulasim.favorites"), backupBefore);
  assert.equal(exportFavoriteBackup(await reopen()), stateBefore);
});

test("eşzamanlı içe aktarımlar favorileri birlikte kalıcılaştırır", { timeout: 5000 }, async (t) => {
  const ls = stubLocalStorage(t);
  seedLegacy(ls);
  const store = await reopen();
  const backup = (line) => encodeFavoriteBackup({ favoriler: [line], favoriDuraklar: [], favoriteFolders: [] });
  await Promise.all([importFavoriteBackup(store, backup("34BZ")), importFavoriteBackup(store, backup("18K"))]);
  assert.deepEqual(store.get().favoriler, ["500T", "34BZ", "18K"]);
  assert.equal(exportFavoriteBackup(await reopen()), exportFavoriteBackup(store));
});
