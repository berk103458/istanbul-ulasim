/**
 * İstasyon giriş/çıkış kapıları: OpenStreetMap'ten (Overpass API) derleme zamanında çekilir,
 * `public/data/istasyon-girisleri.json` dosyasına yazılır. İstemci Overpass'e hiç istek atmaz.
 *
 * Veri: © OpenStreetMap katkıcıları, ODbL 1.0 (https://www.openstreetmap.org/copyright).
 * Çıktı bir "Produced Work" değil, türetilmiş veritabanıdır: dosya ODbL altında kalır ve
 * atıf alanları dosyanın içinde taşınır.
 *
 * Kullanım: node scripts/build-station-entrances.mjs [--out <dosya>] [--ham-kaydet <dosya>] [--ham <dosya>]
 *   --ham-kaydet: Overpass yanıtını diske de yazar; --ham: ağa çıkmadan kayıtlı yanıttan derler.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { girisVerisiniDerle } from "../src/core/stationEntrances.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outArg = process.argv.indexOf("--out");
const out = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(root, "public", "data", "istasyon-girisleri.json");
const arg = (ad) => {
  const i = process.argv.indexOf(ad);
  return i > 0 ? path.resolve(process.argv[i + 1]) : null;
};
const hamGirdi = arg("--ham");
const hamCikti = arg("--ham-kaydet");

// İstanbul il sınırını kaplayan kutu (güney, batı, kuzey, doğu).
const BBOX = "40.75,27.95,41.6,29.95";
const SORGU = `[out:json][timeout:180];
(node["railway"="subway_entrance"](${BBOX});node["railway"="train_station_entrance"](${BBOX});)->.e;
.e out body;
rel(bn.e)["public_transport"="stop_area"]->.r;
.r out body;
(node["railway"~"^(station|halt)$"](${BBOX});node["public_transport"="station"](${BBOX}););
out body;`;

const UCLAR = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

async function overpass() {
  let son;
  for (let tur = 0; tur < 3; tur++) {
    for (const url of UCLAR) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "istanbul-ulasim-build/1.0" },
          body: new URLSearchParams({ data: SORGU }),
          signal: AbortSignal.timeout(200_000),
        });
        const metin = await res.text();
        if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
        const json = JSON.parse(metin);
        if (!Array.isArray(json.elements) || json.elements.length === 0) throw new Error(`${url} boş yanıt`);
        return { json, url };
      } catch (e) {
        son = e;
        console.warn(`[girisler] ${e.message}`);
      }
    }
    await new Promise((r) => setTimeout(r, 15_000 * (tur + 1)));
  }
  throw son;
}

const { json, url } = hamGirdi ? JSON.parse(fs.readFileSync(hamGirdi, "utf8")) : await overpass();
if (hamCikti) fs.writeFileSync(hamCikti, JSON.stringify({ json, url }));
const veri = girisVerisiniDerle(json.elements, {
  olusturma: json.osm3s?.timestamp_osm_base || new Date().toISOString(),
  kaynakUrl: url,
});
fs.writeFileSync(out, JSON.stringify(veri) + "\n");
console.log(
  `[girisler] ${veri.istasyonlar.length} istasyon, ${veri.istasyonlar.reduce((n, s) => n + s.g.length, 0)} giriş ` +
    `(${veri.ozet.etiketli} etiketli) -> ${path.relative(root, out)}`,
);
