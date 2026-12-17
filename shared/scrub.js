// Hata bildirimlerinden kişisel veri maskeleme. İstemci (src/core/errorReport.js) gönderirken,
// sunucu (server/errorReport.js) saklarken aynı kuralı uygular. En iyi çabadır: anahtar sözcük
// taşımayan serbest adres metni ve kişi adı yakalanamaz.
// Lookbehind kullanılmaz: eski iOS Safari'de (16.4 öncesi) paketin tamamı açılmaz.

const ORIGIN = /\b(?:https?|capacitor):\/\/[^/\s)]+/g;
// "/yol?..." , "/yol#..." ya da "?anahtar=...": değerde boşluk ya da ":" olabileceği için satır
// sonuna kadar atılır; yalnız yığın satırının ":satır:sütun" eki (ve sonrası) kalır.
const QUERY = /(?:(\/[^\s?#]*)[?#]|\?(?=[\w%.[\]-]+=)).*?(?=:\d+:\d+\)|(?:(?::\d+){1,2}\)?)?[ \t\r]{0,8}$)/gm;
const EMAIL = /[^\s@'"()<>:/=,;]{1,64}(?:@|%40)[\w.-]{1,128}\.[a-z]{2,24}/gi;
// Adres sözcüğü (Mahallesi, Caddesi, Sk. ...): öncesindeki en çok üç sözcük ve satırın kalanı.
const ADDRESS =
  /(?:[\p{L}\d.'’-]{1,30}[ \t]{1,4}){0,3}(?:mahalles[iİ]|mah\.|caddes[iİ]|cad\.|cd\.|sokağı|sokak|sok\.|sk\.|bulvarı|blv\.)[^\n]*/giu;
// En az iki ondalıklı sayı (≈1 km ve daha hassas koordinat). "8.7.1" gibi sürümlere dokunmaz.
const DECIMAL = /(^|[^\d.])-?\d{1,3}\.\d{2,}(?!\.?\d)/g;

/** Origin, sorgu dizesi, e-posta, adres ve koordinata benzeyen sayıları atar, sonra kırpar. */
export function scrub(text, max) {
  const clean = String(text ?? "")
    .replace(ORIGIN, "")
    .replace(QUERY, "$1")
    .replace(EMAIL, "<e-posta>")
    .replace(ADDRESS, "<adres>")
    .replace(DECIMAL, "$1#");
  return clean.length > max ? clean.slice(0, max) : clean;
}
