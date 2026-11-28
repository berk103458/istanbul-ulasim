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
  const base = globalThis.window?.Capacitor?.isNativePlatform?.() ? "https://istanbul-ulasim.pages.dev" : "";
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

export function createSavedPlaces(store, { storage = KV, request = accountRequest, redraw = () => {} } = {}) {
  const state = store.get();
  let guest = [];
  let token;
  let user;
  let version;
  let pending;
  let running = false;

  function show(list, clearRoute = false) {
    const savedPlaces = { ev: null, is: null };
    for (const p of list) if (p.type !== "ozel") savedPlaces[p.type] = routePlace(p, p.address);
    const routeFields = ["nereden", "nereye"].filter((field) => state.rota[field]?.savedPlaceId);
    if (clearRoute && routeFields.length) {
      for (const field of routeFields) state.rota[field] = null;
      state.rota.sonuclar = null;
      state.rota.gosterilenSonuclar = null;
    }
    store.set({ savedPlaces, placeList: list, accountUser: user });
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

  async function forget() {
    token = user = version = pending = undefined;
    await storage.set("accountToken", null);
    show(guest, true);
  }

  async function refresh(accountUser = user) {
    const data = await request("/places", { token });
    user = accountUser;
    version = data.version;
    show(data.places);
  }

  async function restoreSession() {
    try {
      const account = await request("/account", { token });
      await refresh(account.user);
    } catch (error) {
      if (error.status !== 401) throw error;
      await forget();
    }
  }

  async function completeImport(choices) {
    const { places, conflicts } = mergeGuestPlaces(pending.remote.places, guest, choices);
    if (conflicts.length) return conflicts;
    if (!normalizePlaces(places)) throw new Error("limit");
    if (guest.length) {
      try {
        pending.remote = await request("/places", { method: "PUT", token: pending.token,
          body: { places, version: pending.remote.version } });
      } catch (error) {
        if (error.status !== 409) throw error;
        pending.remote = await request("/places", { token: pending.token });
        throw error;
      }
      if (!(await storage.set("savedPlaces", []))) throw new Error("storage");
      guest = [];
    }
    ({ user, token } = pending);
    version = pending.remote.version;
    const list = pending.remote.places;
    pending = undefined;
    await storage.set("accountToken", token);
    show(list, true);
    return [];
  }

  return {
    get user() { return user; },
    get hasSession() { return Boolean(token); },
    get places() { return state.placeList || []; },
    restore: exclusive(async () => {
      guest = readGuestPlaces(state.savedPlaces);
      token = await storage.get("accountToken");
      show(token ? [] : guest);
      if (token) await restoreSession();
    }),
    reconnect: exclusive(restoreSession),
    register: exclusive((body) => request("/auth/register", { method: "POST", body })),
    login: exclusive(async (body) => {
      if (pending) {
        const previous = pending.token;
        pending = undefined;
        await request("/auth/logout", { method: "POST", token: previous }).catch(() => {});
      }
      const session = await request("/auth/login", { method: "POST", body });
      pending = { ...session, remote: await request("/places", { token: session.token }) };
      return completeImport();
    }),
    completeImport: exclusive(completeImport),
    cancelImport: exclusive(async () => {
      const session = pending;
      pending = undefined;
      if (session) await request("/auth/logout", { method: "POST", token: session.token });
    }),
    logout: exclusive(async () => {
      try {
        await request("/auth/logout", { method: "POST", token });
      } catch (error) {
        if (error.status !== 401) throw error;
      }
      await forget();
    }),
    removeAccount: exclusive(async () => {
      await request("/account", { method: "DELETE", token });
      await forget();
    }),
    exportAccount: exclusive(() => request("/account/export", { token })),
    change: exclusive(async (update) => {
      const list = normalizePlaces(orderPlaces(update(state.placeList || [])));
      if (!list) throw new Error("limit");
      if (token) {
        if (version == null) throw new Error("unavailable");
        try {
          const result = await request("/places", { method: "PUT", token, body: { places: list, version } });
          version = result.version;
          show(result.places);
        } catch (error) {
          if (error.status === 409) await refresh();
          if (error.status === 401) await forget();
          throw error;
        }
      } else {
        if (!(await storage.set("savedPlaces", list))) throw new Error("storage");
        guest = list;
        show(list);
      }
    }),
  };
}
