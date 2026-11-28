const numberPattern = "\\d+[a-zA-Z]?(?:\\s*/\\s*\\d+[a-zA-Z]?)?";
const houseNumber = new RegExp(`(?:,\\s*|\\s+)(?:(?:no|numara|kapı no)\\.?\\s*:?\\s*)?(${numberPattern})(?=\\s*(?:,|$))`, "iu");

export async function searchAddresses(query, geocode) {
  const text = query.trim().replace(/\s+/g, " ");
  const match = houseNumber.exec(text);
  const street = match ? text.replace(match[0], "").trim() : text;
  const number = match?.[1].replace(/\s/g, "");
  const addresses = (rows) => rows.filter((row) => row.type === "ADDRESS" && row.name &&
    Number.isFinite(row.lat) && Number.isFinite(row.lon));
  const exact = (row) => {
    const supplied = row.houseNumber ?? row.house_number ?? houseNumber.exec(row.name)?.[1];
    return number && String(supplied).replace(/\s/g, "").toUpperCase() === number.toUpperCase();
  };
  const full = addresses(await geocode(text));
  const found = full.filter(exact);
  let fallback = [];
  if (number && !found.length) {
    try {
      fallback = addresses(await geocode(street));
    } catch (error) {
      if (!full.length) throw error;
    }
  }
  const keys = new Set();
  return [...found, ...fallback, ...full].flatMap((row) => {
    const key = `${row.lat.toFixed(5)},${row.lon.toFixed(5)}`;
    if (keys.has(key)) return [];
    keys.add(key);
    const areas = (row.areas || []).filter(({ adminLevel }) => [4, 6, 8].includes(adminLevel));
    const area = areas.sort((a, b) => b.adminLevel - a.adminLevel).map(({ name }) => name).join(", ");
    const confirmed = exact(row);
    const address = [row.name + (confirmed && !houseNumber.test(row.name) ? ` ${number}` : ""), area].filter(Boolean).join(", ");
    return [{ title: row.name, area, address, lat: row.lat, lng: row.lon, approximate: Boolean(number && !confirmed) }];
  }).slice(0, 7);
}
