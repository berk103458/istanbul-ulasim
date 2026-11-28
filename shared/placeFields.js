export const PLACE_ICONS = ["konum", "star", "folder", "home", "work"];
export const MAX_PLACES = 50;

export function normalizePlaces(input) {
  if (!Array.isArray(input) || input.length > MAX_PLACES) return null;
  const ids = new Set();
  const fixed = new Set();
  const places = [];
  for (const place of input) {
    const { id, type, name, address, lat, lng, icon, sort } = place ?? {};
    if (!/^[\w-]{1,64}$/.test(typeof id === "string" ? id : "") || ids.has(id) ||
        !["ev", "is", "ozel"].includes(type) ||
        (type === "ozel" ? ["ev", "is"].includes(id) : id !== type || fixed.has(type)) ||
        typeof name !== "string" || !name.trim() || name.length > 80 ||
        typeof address !== "string" || !address.trim() || address.length > 300 ||
        !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180 ||
        !PLACE_ICONS.includes(icon) || !Number.isInteger(sort) || sort < 0 || sort >= MAX_PLACES) return null;
    ids.add(id);
    if (type !== "ozel") fixed.add(type);
    places.push({ id, type, name: name.trim(), address: address.trim(), lat, lng, icon, sort });
  }
  return places.sort((a, b) => a.sort - b.sort).map((place, sort) => ({ ...place, sort }));
}
