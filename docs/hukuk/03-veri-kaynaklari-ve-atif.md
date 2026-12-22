# Veri Kaynakları, Atıf ve Açık Kaynak Lisansları

Bu dosya sitedeki hukuk sayfasının kaynağıdır; `npm run build:legal` ile HTML üretilir.

---

# TÜRKÇE METİN

## Veri Kaynakları ve Lisanslar
BeMu İstanbul Ulaşım bağımsız bir projedir; aşağıdaki kurumların resmî sitesi ya da uygulaması değildir, onlarca onaylanmamıştır ve onlarla bağlantılı değildir. Saatler bilgilendirme amaçlıdır, doğruluğu garanti edilmez; resmî kaynak esas alınmalıdır. Veriler uygulama için süzülmüş, birleştirilmiş, sadeleştirilmiş ve bazı durumlarda tahmin üretmek için işlenmiştir.

### Ulaşım ve şehir verileri
**İBB Açık Veri Portalı** (İETT hat, durak ve güzergâhları, canlı otobüs konumları, sefer saatleri ve duyurular; Metro İstanbul hat, istasyon, sefer saati ve duyuru servisleri; İSPARK otopark servisi; raylı sistem ve deniz hattı geometrileri; istasyon ve aktarma bilgileri; minibüs ve taksi-dolmuş verileri; İstanbulkart dolum noktaları (BELBİM A.Ş.); İBB Wi-Fi noktaları; metro ücret listesi)
“Atıf 4.0 Uluslararası (CC BY 4.0) kapsamında lisanslanan kamu sektörü bilgilerini içerir.”
Kaynak: https://data.ibb.gov.tr · Lisans: İstanbul Büyükşehir Belediyesi Açık Veri Lisansı, https://data.ibb.gov.tr/license
Veriyi üreten kurumlar: İETT (https://iett.istanbul), Metro İstanbul A.Ş. (https://www.metro.istanbul), İSPARK A.Ş. (https://ispark.istanbul)

**Diğer kaynaklar**
- Vapur tarifeleri ve iskeleler: Şehir Hatları A.Ş., https://sehirhatlari.istanbul
- Trafik bilgisi: İBB Ulaşım Yönetim Merkezi (TKM)
- Marmaray: TCDD Taşımacılık A.Ş., https://www.tcddtasimacilik.gov.tr

### Arama ve rota
**Transitous** topluluk servisi (MOTIS). Kullanılan veri kaynakları ve lisansları: https://transitous.org/sources/ · © OpenStreetMap katkıcıları (ODbL), https://www.openstreetmap.org/copyright

### İstasyon giriş ve çıkış kapıları
Rota adımlarındaki “Giriş 2'den gir / Giriş 3'ten çık” önerileri OpenStreetMap verisinden üretilir: © OpenStreetMap katkıcıları, Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright. Kapılar istasyonlarla eşleştirilip sadeleştirilmiştir; bu türetilmiş veritabanı da ODbL altındadır ve https://istanbululasim.org/data/istasyon-girisleri.json adresinden indirilebilir. Haritada olmayan ya da numarası girilmemiş kapılar için öneri gösterilmez; istasyondaki yönlendirme esas alınmalıdır.

### M12 hattı ve yürüyüş tarifi
M12 istasyon konumları ve hat çizgisi: © OpenStreetMap katkıcıları, Open Database License (ODbL) 1.0. Bu kayıtlar https://istanbululasim.org/data/metro-ag.json ve https://istanbululasim.org/data/rayli-ag.json dosyalarında ODbL altındadır. Yürüyüş tarifindeki sokak çizgileri Transitous üzerinden OpenStreetMap'ten gelir; dönüşler uygulamada hesaplanır.

### Harita
[OpenFreeMap](https://openfreemap.org) [© OpenMapTiles](https://www.openmaptiles.org/) Data from [OpenStreetMap](https://www.openstreetmap.org/copyright)
Harita verisi Open Database License (ODbL) altındadır.

### Hava
- [Weather data by Open-Meteo.com](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Veriler yuvarlanmış ve görsel tema için sınıflandırılmıştır.
- [Weather data by RainViewer](https://www.rainviewer.com/) *(özellik kaldırılırsa bu satırı sil)*
- Havalimanı gözlemleri (METAR): NOAA / NWS Aviation Weather Center, https://aviationweather.gov

### Yazı tipleri (SIL Open Font License 1.1)
Archivo Narrow, Atkinson Hyperlegible, Barlow Condensed, Bitter, Bricolage Grotesque, IBM Plex Mono, IBM Plex Sans, Josefin Sans, Outfit, Public Sans, Red Hat Display, Source Sans 3. (Bitter ve Outfit, Android uygulamasının BeMu Studio açılış animasyonunda da kullanılır.) Telif satırları ve lisans metni her yazı tipinin OFL dosyasındadır.

### Açık kaynak yazılımlar
| Bileşen | Lisans | Telif |
|---|---|---|
| MapLibre GL JS | BSD-3-Clause | © MapLibre contributors (içinde Mapbox kökenli kod bildirimleri de var) |
| @mapbox/tiny-sdf, unitbezier | BSD-2-Clause | © Mapbox ve yazarları |
| @mapbox/vector-tile, pbf | BSD-3-Clause | © Mapbox |
| @mapbox/point-geometry, @maplibre/geojson-vt, @maplibre/maplibre-gl-style-spec, earcut, kdbush, potpack, quickselect, tinyqueue | ISC | © ilgili yazarlar |
| gl-matrix | MIT | © Brandon Jones, Colin MacKenzie IV |
| @mapbox/jsonlint-lines-primitives, @maplibre/vt-pbf, bidi-js, json-stringify-pretty-compact, minimist, murmurhash-js, protocol-buffers-schema, require-from-string, zustand | MIT | © ilgili yazarlar |
| @maplibre/mlt | MIT veya Apache-2.0 | © MapLibre |
| @types/geojson | MIT | © ilgili yazarlar |
| tslib | 0BSD | © Microsoft |
| Capacitor (core, app, geolocation, status-bar) | MIT | © Drifty Co. / Ionic |
| @capacitor/synapse | ISC | © Ionic |

Lisansların tam metinleri: [Açık kaynak lisans metinleri](lisans-metinleri)

Bir atıfta eksik ya da hata görürseniz: info@bemustudio.com

> **Emre için:** BSD/MIT/ISC telif ve izin metninin dağıtımla birlikte verilmesini ister; yukarıdaki tablo tek başına yetmez. Derleme sırasında `node_modules/<paket>/LICENSE*` ve `src/assets/*-OFL.txt` birleştirilip `lisans-metinleri` sayfası üretilmeli ve APK/IPA içine de girmeli. Android tarafındaki AndroidX bağımlılıkları (Apache-2.0) Gradle'dan ayrıca listelenmeli; bu listede incelenmedi.

---

# ENGLISH VERSION

## Data Sources and Licences
BeMu İstanbul Ulaşım is an independent project; it is not the official site or app of, endorsed by or affiliated with the bodies below. Timetables are for guidance only and not guaranteed to be accurate; the official source prevails. Data is filtered, combined, simplified and in some cases processed into estimates.

**İBB Open Data Portal** (İETT lines, stops, routes, live bus positions, timetables and notices; Metro İstanbul lines, stations, timetables and notices; İSPARK parking; rail and sea route geometry; station and transfer data; minibus and shared-taxi data; İstanbulkart top-up points (BELBİM A.Ş.); İBB Wi-Fi points; metro fare list): “Contains public sector information licensed under Attribution 4.0 International (CC BY 4.0).” https://data.ibb.gov.tr · Licence: https://data.ibb.gov.tr/license

**Other sources:** ferries: Şehir Hatları A.Ş. · traffic: İBB Transportation Management Centre (TKM) · Marmaray: TCDD Taşımacılık A.Ş.

**Search and routing:** Transitous (MOTIS). Sources and licences: https://transitous.org/sources/ · © OpenStreetMap contributors (ODbL)

**Station entrances and exits:** the “Enter via Entrance 2 / Exit via Entrance 3” hints in route steps come from OpenStreetMap: © OpenStreetMap contributors, Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright. The derived entrance database is also available under the ODbL at https://istanbululasim.org/data/istasyon-girisleri.json. No hint is shown where an entrance is unmapped or unnumbered; on-site signage prevails.

**M12 line and walking directions:** M12 station positions and track: © OpenStreetMap contributors, ODbL 1.0, available at https://istanbululasim.org/data/metro-ag.json and https://istanbululasim.org/data/rayli-ag.json. Street paths in walking directions come from OpenStreetMap via Transitous; turns are computed in the app.

**Map:** [OpenFreeMap](https://openfreemap.org) [© OpenMapTiles](https://www.openmaptiles.org/) Data from [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL)

**Weather:** [Weather data by Open-Meteo.com](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), rounded and classified for the visual theme · [Weather data by RainViewer](https://www.rainviewer.com/) · airport observations: NOAA / NWS Aviation Weather Center

**Fonts (SIL OFL 1.1) and open-source software:** as listed in the Turkish section; full licence texts: [Open-source licences](lisans-metinleri).

Report a missing or wrong attribution: info@bemustudio.com
