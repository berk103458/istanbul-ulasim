# QA 1.4 — Düzeltme Özeti (Faz 14)

- **Taban:** `origin/main` (`9f8d906`, sürüm 1.4.0)
- **Dal:** `cez/9bde8587`
- **Kapsam:** `docs/qa/codex-1.4.md` (`X-01`–`X-08`) ve `docs/qa/claude-1.4.md` (`C-01`–`C-16`) bulguları.

## Madde bazlı durum

| ID | Durum | Özet / Neden |
|---|---|---|
| X-01 / C-03 / C-04 | Düzeltildi | `addressSearch.js`: `ADDRESS`, `STREET` ve `PLACE` adayları tutuluyor, yaklaşık olanlar işaretleniyor, birebir kapı numarası/ad üste alınıyor, ad+alan üzerinden tekilleştiriliyor. `api.js`: `geocode` çoklu tür (`ADDRESS`, `PLACE`) desteği + İstanbul il/bbox filtresi. `placesPanel.js`: yaklaşık seçimde seçilen adayın `hit.address` değeri forma yazılıyor; 0 sonuçta satır içi "Haritadan seç" düğmesi eklendi. |
| X-06 / C-05 | Düzeltildi | `placesPanel.js`: 3+ karakterde 320 ms debounce ile otomatik `lookup()`, `searchId` yarış koruması korunarak eklendi. |
| C-10 | Düzeltildi | `addressSearch.js` + `api.js`: `adminLevel === 4` İstanbul kontrolü ve sıkılaştırılmış İstanbul sınır kutusu ile il dışı (Tekirdağ/Kapaklı, Kocaeli, Ankara vb.) ve yinelenen adaylar elendi. |
| X-03 / X-07 / C-01 | Düzeltildi | `api.js`: `iett.konum` hataları yutmak yerine `status`/`retryAfter` ile fırlatıyor. `mapController.js` & `busView.js`: 503 kesinti ile ağ hatası ayrı metin ve bantla gösteriliyor, tarife bazlı sıradaki kalkış sunuluyor. `apiGateway.js`: yarı açıkta tek deneme izni + 20→40→60 sn kademeli bekleme. `proxyCore.js`: 503 yanıtında `Retry-After` başlığı + konum yanıtlarında 120 sn stale-TTL failover. |
| X-04 / C-07 | Düzeltildi | `mapController.js`: `dragstart` izlemeyi bıraktığında `[data-ak="takip"]` düğmesi (`aria-pressed="false"`) anında güncelleniyor, `trackingchange` olayı yayınlanıyor ve `callbacks.panelYenile()` çağrılıyor. |
| X-05 | Düzeltildi | `mapController.js`: `konumIsle` eksik turlarda aracı hemen silmiyor (3 tur tolerans, takip edilen araçta süresiz son görülme); `oluHesap` izlemeyi düşürmüyor; `busView.js` son görülme uyarısı gösteriyor. |
| X-02 / C-02 / X-08 | Düzeltildi | `transitMap.js`: `setStopClustersVisible(bool)` eklendi ve `syncStopClusterLayer` + tıklama sorgularında korundu. `mapController.js` & `navigation.js`: `setTakipArac` aktifken şehir geneli durak kümeleri ve keşif/filo/İSPARK/dolum/Wi-Fi katmanları gizleniyor, yalnız izlenen hattın durakları/hattı/aracı gösteriliyor; çıkışta katmanlar geri yükleniyor ve `zoomAyarla()` (zoom 13 kuralı) hemen çalışıyor. |
| C-06 | Düzeltildi | `functions/api/stream.js` (404 JSON) eklendi; `dataProvider.js` `hasBackendProxy()` `text/html` SPA fallback yanıtını reddederek Pages üzerinde `EventSource` açmadan yoklamaya düşüyor. |
| C-08 | Düzeltildi | `bridge.js`: `api.ibb.gov.tr/MetroIstanbul` doğrudan CORS listesinden çıkarılıp `./api/proxy` üzerinden yönlendirildi. |
| C-09 | Düzeltildi | `index.html`: DOM odak sırası görsel önceliğe (`homeHeader → panel → sekmeler → harita`) hizalandı. `a11y.js`: `#icerik` içindeki odaklanan öğeler görünür alana (`scrollIntoView` + alt menü üstü) kaydırılıyor. `spacious.css`: favori hat başlık satırları `min-height: 44px`. |
| C-11 | Düzeltildi | `stopDiscovery.js`: aynı adlı ve yakın/aynı ilçeli geocoder `PLACE` sonuçları tekilleştirildi. |
| C-12 | Düzeltildi | `layout.css`: `min-width: 640px` üstünde `.alt-modal` ortalanmış diyalog olarak hizalandı. `i18n/index.js` + `appearance.js`: EN yer tutucu `"Search area or stop"` olarak kısaltıldı, tam `aria-label` korundu. |
| C-13 | Yapılamadı (birincil kaynak erişilemiyor) | `tcddtasimacilik.gov.tr/marmaray-ucretlendirme` (404/bağlantı kesintisi) üzerinden 20.07.2026 tarihli doğrulanmış 6 kademeli TCDD Marmaray tarifesi alınamadı; doğrulanmamış üçüncü taraf sayılar uydurulmadı, mevcut dürüst `"Toplam eksik"` uyarısı ve doğrulandığında tam/iade hesaplayan `fareEngine.js` motoru korundu. |
| C-14 | Düzeltildi | `api.js` & `stopDiscovery.js`: yer türü kodu (`placeType`) taşınıp aktif dilde (`discovery.type*`) çevriliyor; EN aramasında `"Yer"` yerine `"Place"` gösteriliyor. |
| C-15 | Düzeltildi | `layout.css` & `spacious.css`: 340 px ve altı dar görünümlerde alt menü 3×2 kompakt ızgaraya geçiyor, etiketler taşma/çakışma yapmıyor ve arama girişi en az 84 px genişliğini koruyor. |
| C-16 | Düzeltildi | `i18n/index.js` & `routeView.js`: `route.transferOne` (`"1 transfer"`) / `route.transfers` (`"{n} transfers"`) ayrımı eklendi. |

## Doğrulama

- `npm run build` (`vite build`): geçti.
- `node --test tests/app/qa14-fixes.test.mjs`: 13/13 geçti.
- `npm test` (`tests/verify-all.mjs`): proxy 38/38, core, engines 172/172, smoke ve app 197/198 geçti. (Tek kalan hata: `tests/app/stop-discovery-ui.test.mjs:563`, 00:00–03:00 TSİ gece saatlerinde Marmaray seferi olmadığı için zamana duyarlı mevcut test.)
- Playwright (`390×844`, `1280×800`, `195×422`; Chromium ve WebKit): tüm QA 1.4 tekrar-üretme adımları iki motorda da geçti.
