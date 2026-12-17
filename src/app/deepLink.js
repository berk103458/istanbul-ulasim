/**
 * Statik hat sayfalarından gelen derin bağlantı: /?hat=500T otobüs hattını, /?rhat=1 raylı hattı
 * açar. Değer yalnız hat kodu biçimindeyse kabul edilir; başka her şey yok sayılır.
 */
export function parseDeepLink(search) {
  let params;
  try {
    params = new URLSearchParams(search || "");
  } catch {
    return null;
  }
  const hat = (params.get("hat") || "").trim().toLocaleUpperCase("tr");
  if (/^[0-9A-ZÇĞİÖŞÜ-]{1,8}$/.test(hat)) return { tur: "hat", hat };
  const rhat = (params.get("rhat") || "").trim();
  if (/^\d{1,3}$/.test(rhat)) return { tur: "rhat", id: Number(rhat) };
  if (/^[A-Z0-9]{1,4}$/.test(rhat)) return { tur: "rhat", id: rhat };
  return null;
}

/** Adresin sorgu kısmı ya da # parçası (#hat=500T, #tab=rayli) aynı biçimde okunur. */
export function locationParams(loc = globalThis.location) {
  const hash = String(loc?.hash || "").replace(/^#/, "");
  return /=/.test(hash) ? hash : String(loc?.search || "");
}
