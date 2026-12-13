const numberPattern = "\\d+[a-zA-Z]?(?:\\s*/\\s*\\d+[a-zA-Z]?)?";
const houseNumber = new RegExp(`(?:,\\s*|\\s+)(?:(?:no|numara|kapı no)\\.?\\s*:?\\s*)?(${numberPattern})(?=\\s*(?:,|$))`, "iu");
const ACCEPTED_TYPES = new Set(["ADDRESS", "STREET", "PLACE"]);
const TYPE_PRIORITY = { ADDRESS: 0, STREET: 1, PLACE: 2 };

function normText(value) {
  return String(value || "")
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\s+/g, " ")
    .trim();
}

export function isIstanbulProvince(areas) {
  if (!Array.isArray(areas) || !areas.length) return true;
  const provinces = areas.filter((a) => a?.adminLevel === 4 && a?.name);
  if (!provinces.length) return true;
  return provinces.some((a) => normText(a.name) === "istanbul");
}

function formatArea(areas) {
  return (areas || [])
    .filter(({ adminLevel }) => [4, 6, 8].includes(adminLevel))
    .sort((a, b) => b.adminLevel - a.adminLevel)
    .map(({ name }) => name)
    .filter(Boolean)
    .join(", ");
}

export async function searchAddresses(query, geocode) {
  const text = query.trim().replace(/\s+/g, " ");
  const match = houseNumber.exec(text);
  const street = match ? text.replace(match[0], "").trim() : text;
  const streetNorm = normText(street);
  const number = match?.[1].replace(/\s/g, "");
  const candidates = (rows) =>
    (Array.isArray(rows) ? rows : []).filter(
      (row) =>
        ACCEPTED_TYPES.has(row?.type) &&
        row.name &&
        Number.isFinite(row.lat) &&
        Number.isFinite(row.lon) &&
        isIstanbulProvince(row.areas)
    );
  const exact = (row) => {
    const supplied = row.houseNumber ?? row.house_number ?? houseNumber.exec(row.name)?.[1];
    return Boolean(number && supplied && String(supplied).replace(/\s/g, "").toUpperCase() === number.toUpperCase());
  };
  const full = candidates(await geocode(text));
  const found = full.filter(exact);
  let fallback = [];
  if (number && !found.length) {
    try {
      fallback = candidates(await geocode(street));
    } catch (error) {
      if (!full.length) throw error;
    }
  }
  const merged = [...found, ...fallback, ...full].map((row, idx) => {
    const confirmed = exact(row);
    const titleNorm = normText(row.name);
    const exactTitle = Boolean(streetNorm && titleNorm === streetNorm);
    const typeRank = TYPE_PRIORITY[row.type] ?? 3;
    const tier = confirmed ? 0 : exactTitle ? 1 : typeRank <= 1 ? 2 : 3;
    // Aynı adlı yerler arasında, bulunduğu mahalle/ilçe de bu adı taşıyan öne gelir: "Levent" aranınca
    // Fatih'teki "Levent" adlı işyeri değil, Levent Mahallesi (Beşiktaş) çıkar.
    const areaMatch = Boolean(streetNorm) && (row.areas || []).some((a) => normText(a?.name).split(" ")[0] === streetNorm.split(" ")[0]);
    return { row, idx, confirmed, typeRank, tier, areaMatch };
  });
  merged.sort((a, b) => a.tier - b.tier || Number(b.areaMatch) - Number(a.areaMatch) || a.typeRank - b.typeRank || a.idx - b.idx);

  const keys = new Set();
  const results = [];
  for (const { row, confirmed } of merged) {
    const area = formatArea(row.areas);
    const title = row.name;
    const address = [title + (confirmed && !houseNumber.test(title) ? ` ${number}` : ""), area]
      .filter(Boolean)
      .join(", ");
    const key = `${normText(title)}|${normText(area)}`;
    if (keys.has(key)) continue;
    keys.add(key);
    results.push({
      title,
      area,
      address,
      lat: row.lat,
      lng: row.lon,
      approximate: Boolean((number && !confirmed) || row.type !== "ADDRESS"),
    });
    if (results.length >= 7) break;
  }
  return results;
}
