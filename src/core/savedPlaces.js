import { normalizePlaces } from "../../shared/placeFields.js";
import { t } from "../i18n/index.js";
import { KV } from "./storage.js";

const fixed = ["ev", "is"];
export const fixedIcon = (type) => type === "ev" ? "home" : type === "is" ? "work" : undefined;
export const placeLabel = (type, name) => type === "ev" ? t("route.home") : type === "is" ? t("route.work") : name;
export const orderPlaces = (places) => places.map((place, sort) => ({ ...place, sort }));

export function readGuestPlaces(value) {
  if (Array.isArray(value)) return normalizePlaces(value) || [];
  return orderPlaces(fixed.flatMap((type, sort) => {
    const p = value?.[type];
    return normalizePlaces([{ id: type, type, name: type === "ev" ? "Ev" : "İş", address: p?.ad,
      lat: p?.lat, lng: p?.lon, icon: fixedIcon(type), sort }]) || [];
  }));
}

const fields = ["type", "name", "address", "lat", "lng", "icon"];
export const samePlace = (a, b) => Boolean(a && b && fields.every((key) => a[key] === b[key]));
const nameKey = (place) => place.name.normalize("NFC").toLocaleLowerCase("tr-TR");

export function mergeGuestPlaces(accountPlaces, guestPlaces, choices = {}) {
  const places = [...accountPlaces];
  const conflicts = [];
  for (const guest of guestPlaces) {
    let index = places.findIndex(({ id }) => id === guest.id);
    if (index < 0 && guest.type === "ozel") {
      const named = (p) => p.type === "ozel" && nameKey(p) === nameKey(guest);
      if (guestPlaces.filter(named).length === 1 && accountPlaces.filter(named).length === 1) {
        index = accountPlaces.findIndex(named);
      }
    }
    if (index < 0) {
      places.push(guest);
      continue;
    }
    const account = places[index];
    if (samePlace(account, guest)) continue;
    if (choices[guest.id] === "guest") places[index] = { ...guest, id: account.id };
    else if (choices[guest.id] !== "account") conflicts.push({ guest, account });
  }
  return { places: orderPlaces(places), conflicts };
}

export function routePlace(place, name = place.name) {
  return { savedPlaceId: place.id, ad: name, alt: place.address, lat: place.lat, lon: place.lng, tur: "yer" };
}

export async function accountRequest(path, { method = "GET", token, body } = {}) {
  const base = globalThis.window?.Capacitor?.isNativePlatform?.() ? "https://istanbululasim.org" : "";
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(base + "/api" + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit", cache: "no-store", signal: controller.signal,
    });
    if (response.status === 204) return null;
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw Object.assign(new Error(data?.error || "unavailable"), { status: response.status });
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

// Hesap/kayıt özelliği kaldırıldı: yerler yalnız bu cihazda saklanır. Eskiden giriş yapmış
// kullanıcıların yerleri bir kez sunucudan alınıp cihaza taşınır, ardından oturum kapatılır.
export function createSavedPlaces(store, { storage = KV, request = accountRequest, redraw = () => {} } = {}) {
  const state = store.get();
  let guest = [];
  let running = false;

  function show(list) {
    const savedPlaces = { ev: null, is: null };
    for (const p of list) if (p.type !== "ozel") savedPlaces[p.type] = routePlace(p, p.address);
    store.set({ savedPlaces, placeList: list });
    redraw();
  }

  function exclusive(callback) {
    return async (...args) => {
      if (running) throw new Error("busy");
      running = true;
      try {
        return await callback(...args);
      } finally {
        running = false;
      }
    };
  }

  async function migrateAccount() {
    const token = await storage.get("accountToken");
    if (!token) return;
    let remote;
    try {
      remote = await request("/places", { token });
    } catch (error) {
      // Çevrimdışı ya da sunucu hatası: bir dahaki açılışta yeniden denenir.
      if (error.status !== 401) return;
    }
    if (remote?.places?.length) {
      // Oturum açıkken gösterilen liste hesaptakiydi; çakışmada o kalır, cihazdaki yeni yerler eklenir.
      const { places } = mergeGuestPlaces(remote.places, guest, Object.fromEntries(guest.map((p) => [p.id, "account"])));
      const list = normalizePlaces(places) || guest;
      if (!(await storage.set("savedPlaces", list))) return;
      guest = list;
      show(list);
    }
    await request("/auth/logout", { method: "POST", token }).catch(() => {});
    await storage.set("accountToken", null);
  }

  return {
    get places() { return state.placeList || []; },
    restore: exclusive(async () => {
      guest = readGuestPlaces(state.savedPlaces);
      show(guest);
      await migrateAccount();
    }),
    change: exclusive(async (update) => {
      const list = normalizePlaces(orderPlaces(update(state.placeList || [])));
      if (!list) throw new Error("limit");
      if (!(await storage.set("savedPlaces", list))) throw new Error("storage");
      guest = list;
      show(list);
    }),
  };
}
