export const FAVORITES_KEY = "favorites";
export const FAVORITE_FIELDS = ["favoriler", "favoriDuraklar", "favoriteFolders"];

const BACKUP_FORMAT = "istanbul-ulasim/favorites";
const BACKUP_VERSION = 1;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && value.trim().length > 0;
const isId = (value) => (isText(value) && !Object.hasOwn(Object.prototype, value)) || Number.isSafeInteger(value);
const isLineCode = (value) => typeof value === "string" && isId(value) && /^[\p{L}\p{M}\p{N}-]+$/u.test(value);
const isCoordinate = (value, max) => Number.isFinite(value) && Math.abs(value) <= max;

export function favoriteStopId(stop) {
  if (!isObject(stop)) return null;
  if (isId(stop.kod)) return `kod:${stop.kod}`;
  if (isId(stop.stopId)) return `stopId:${stop.stopId}`;
  if (isText(stop.ad) && isCoordinate(stop.lat, 90) && isCoordinate(stop.lon, 180)) {
    return `place:${JSON.stringify([stop.ad, stop.lat, stop.lon])}`;
  }
  return null;
}

export class FavoriteBackupError extends Error {
  constructor(code) {
    super(code);
    this.name = "FavoriteBackupError";
    this.code = code;
  }
}

function validateStop(stop) {
  if (!favoriteStopId(stop)) throw new FavoriteBackupError("invalid-data");

  // Keep the fields consumed by the existing stop board and accept older stops
  // that were saved with only a code and a name.
  const result = {};
  for (const key of ["kod", "stopId", "ad", "lat", "lon", "tur"]) {
    const value = stop[key];
    if (value === undefined) continue;
    let valid;
    if (key === "lat" || key === "lon") valid = value === null || isCoordinate(value, key === "lat" ? 90 : 180);
    else if (key === "kod" || key === "stopId") valid = value === "" || isId(value);
    else valid = typeof value === "string";
    if (!valid) throw new FavoriteBackupError("invalid-data");
    result[key] = value;
  }
  return result;
}

export function validateFavoriteFolders(folders, favorites) {
  const lines = new Set(favorites.favoriler);
  const stops = new Set(favorites.favoriDuraklar.map(favoriteStopId));
  const ids = new Set();
  if (!Array.isArray(folders)) throw new FavoriteBackupError("invalid-data");
  return Array.from(folders, (folder) => {
    if (!isObject(folder) || !isText(folder.id) || ids.has(folder.id) || !isText(folder.name)
      || !Array.isArray(folder.lines) || ![...folder.lines].every((line) => isLineCode(line) && lines.has(line))
      || !Array.isArray(folder.stops) || ![...folder.stops].every((stop) => isText(stop) && stops.has(stop))) {
      throw new FavoriteBackupError("invalid-data");
    }
    ids.add(folder.id);
    return { id: folder.id, name: folder.name.trim(), lines: [...new Set(folder.lines)], stops: [...new Set(folder.stops)] };
  });
}

export function favoriteFoldersFor(favorites) {
  const lines = new Set(Array.isArray(favorites.favoriler) ? favorites.favoriler : []);
  const stops = new Set(Array.isArray(favorites.favoriDuraklar) ? favorites.favoriDuraklar.map(favoriteStopId) : []);
  if (!Array.isArray(favorites.favoriteFolders)) return [];
  return favorites.favoriteFolders
    .filter((folder) => isObject(folder) && Array.isArray(folder.lines) && Array.isArray(folder.stops))
    .map((folder) => ({
      ...folder,
      lines: folder.lines.filter((id) => lines.has(id)),
      stops: folder.stops.filter((id) => stops.has(id)),
    }));
}

function validateFavorites(favorites) {
  if (!isObject(favorites) || !Array.isArray(favorites.favoriler) || ![...favorites.favoriler].every(isLineCode)
    || !Array.isArray(favorites.favoriDuraklar)) {
    throw new FavoriteBackupError("invalid-data");
  }
  return {
    favoriler: [...favorites.favoriler],
    favoriDuraklar: Array.from(favorites.favoriDuraklar, validateStop),
    favoriteFolders: validateFavoriteFolders(favorites.favoriteFolders, favorites),
  };
}

export function encodeFavoriteBackup(favorites) {
  const data = validateFavorites(favorites);
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, ...data }, null, 2);
}

export function decodeFavoriteBackup(json) {
  if (typeof json !== "string") throw new FavoriteBackupError("invalid-json");
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    throw new FavoriteBackupError("invalid-json");
  }
  if (!isObject(data) || data.format !== BACKUP_FORMAT) throw new FavoriteBackupError("invalid-data");
  if (data.version !== BACKUP_VERSION) throw new FavoriteBackupError("unsupported-version");
  return validateFavorites(data);
}

export function mergeFavorites(current, incoming) {
  const favoriteStops = [...current.favoriDuraklar];
  const stopIds = new Set(favoriteStops.map(favoriteStopId));
  for (const stop of incoming.favoriDuraklar) {
    const id = favoriteStopId(stop);
    if (stopIds.has(id)) continue;
    stopIds.add(id);
    favoriteStops.push(stop);
  }

  const folders = new Map(favoriteFoldersFor(current).map((folder) => [folder.id, folder]));
  for (const folder of incoming.favoriteFolders) {
    const existing = folders.get(folder.id);
    folders.set(folder.id, existing ? {
      ...existing,
      lines: [...new Set([...existing.lines, ...folder.lines])],
      stops: [...new Set([...existing.stops, ...folder.stops])],
    } : folder);
  }

  return {
    favoriler: [...new Set([...current.favoriler, ...incoming.favoriler])],
    favoriDuraklar: favoriteStops,
    favoriteFolders: [...folders.values()],
  };
}
