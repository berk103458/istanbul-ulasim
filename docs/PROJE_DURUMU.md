# İstanbul Ulaşım: proje durumu ve devir notu

> Son güncelleme: 13 Aralık 2026 · Sürüm 2.0.0 (Android appBuild 6)
> Repo: https://github.com/berk103458/istanbul-ulasim · Canlı: https://istanbululasim.org

Bu belge, projede bugüne kadar yapılan her şeyi tek yerde toplar. Asıl amacı
**mobil tasarımın yeniden yapılacağı** yeni bir çalışmaya (başka bir sohbete
ya da tasarımcıya) bağlam vermek. Ayrıntılı teknik belgeler ayrıca var:

| Belge | İçerik |
|---|---|
| `PRODUCT.md` | Ürün tanımı, kullanıcılar, ilkeler, erişilebilirlik hedefi |
| `docs/DESIGN_SYSTEM.md` | Tokenlar, CSS katmanları, bileşenler, kabuk, a11y kuralları |
| `docs/ARCHITECTURE.md` | Mimari, veri akışı, proxy, rota motoru, önbellek |
| `CHANGELOG.md` | 2.0.0 (Faz 0–10) değişiklik ayrıntıları |
| `README.md` | Kurulum, komutlar, dağıtım |
| `docs/ios-*.md` | iOS planı, TestFlight, ücretsiz dağıtım |

---

## 1. Ürün özeti

İstanbul'da toplu taşıma kullanan biri için tek uygulama: yakındaki duraklar
ve gerçek varış süreleri, rota planlama, canlı otobüs konumu, raylı sistem,
vapur, kesinti/duyurular, otopark (İSPARK, Park & Ride). Türkçe ve İngilizce.

- **Platformlar:** Web (PWA) + Android + iOS. Üçü de **aynı web kodunu**
  kullanır (Capacitor 8 ile sarılı).
- **Ton:** sakin, bilgi odaklı, şehir dokusu olan bir araç. "Yapay zekâ
  yapmış gibi" görünen, jenerik gradyanlı/kartlı tasarımı Berk sevmiyor.
- **Değişmez kural:** hat renkleri (M1 kırmızı, M2 yeşil vb. resmî renkler)
  hiçbir temada değişmez.

## 2. Adresler ve hesaplar

| Şey | Değer |
|---|---|
| GitHub | https://github.com/berk103458/istanbul-ulasim (varsayılan dal `main`) |
| Canlı web | https://istanbululasim.org (Cloudflare Pages + Functions) |
| Eski adres | `*.pages.dev` → istanbululasim.org'a yönlendirilir (#38) |
| Türkiye proxy (VDS) | `vite.config.js` içindeki `__TR_PROXY_BASE__` varsayılanı (sslip.io adresi; Caddy + Node `server/localServer.js`, systemd servisi `istanbul-ulasim-proxy`) |
| Android paket adı | `com.berk.istanbululasim` |
| Google Play | Geliştirici hesabı onaylandı (kişisel hesap, 2023 sonrası) |
| Stüdyo adı | **BeMu Studio** (logo: "Küp", bkz. §11) |

## 3. Teknoloji yığını

- **Ön yüz:** saf JavaScript (çerçeve yok), Vite 6, ES modülleri.
- **Harita:** MapLibre GL 6, OpenFreeMap vektör karoları, projeye özel
  basemap stili (`src/map/basemapStyle.js`, `mapTokens.js`).
- **Mobil:** Capacitor 8 (Android + iOS). Yerel Java eklentileri:
  `JourneyService` (Canlı Yolculuk, konum tipi ön plan servisi),
  `JourneyNotifications`, `FileExportPlugin`, ana ekran **widget'ı**
  (`widget/FavoriteWidget*`).
- **Sunucu tarafı:** Cloudflare Pages Functions (`functions/api/proxy.js` →
  `server/proxyCore.js`), D1. Aynı çekirdek Node'da da çalışır
  (`server/localServer.js`, VDS'de bu çalışıyor).
- **PWA:** service worker, çevrimdışı raylı şema, statik yedek veri
  (`public/data`).
- **i18n:** tek çeviri sistemi, `t()` (TR/EN).
- **Test:** `npm test` (`tests/verify-all.mjs`: birim + proxy + uygulama
  testleri, önce build), Playwright e2e, **görsel regresyon (56 referans
  görüntü)**, a11y (`npm run test:a11y`), ESLint, Prettier.

### Klasörler (kısaca)

```
src/
  app/        bootstrap, navigasyon, alt sayfa (bottomSheet), ayarlar, PWA, hava teması
  core/       saf mantık: API, rota motoru, ücret, favoriler, hava, depolama, geo
  engines/    rota/ETA motorları  · workers/ Web Worker (A* rota)
  map/        MapLibre denetleyicisi, basemap, raylı çevrimdışı katman
  views/      ekranlar: nearbyView, routeView (+route/), busView, railView,
              ferryView, disruptionView, stopDetail/, settingsPanel, placesPanel …
  ui/         ortak bileşenler (components/), ikonlar, biçimlendirme, canlı durum
  styles/     tokens.css, layout.css, components.css, appearance.css, weather.css …
  i18n/       TR/EN metinler
server/       proxyCore (izinli host listesi, TTL, SSRF koruması), apiGateway, localServer
functions/    Cloudflare Pages Functions
android/ ios/ Capacitor projeleri
tests/        birim, proxy, app, browser (e2e, visual, a11y)
```

## 4. Özellikler (bugünkü hâli)

### Kabuk ve gezinme
- **4 sekme:** Ana · Duraklar · Hatlar · Kesinti. Rota, Ana'nın içinden açılır.
- **Hatlar** içinde alt sekmeler: Otobüs / Raylı / Vapur.
- Mobilde alt sekme çubuğu + harita üstünde **alt sayfa (bottom sheet)**.
  Masaüstünde (≥900 px) **sol menü (rail)**.
- Tam ekran harita her ekranın arka planı.

### Yakınımda
- Konuma göre yakın duraklar (otobüs, metro/tramvay/Marmaray, iskele,
  minibüs), gruplanmış durak kartları, gerçek varış süreleri (ETA güven
  göstergesiyle), yön bilgisi.
- **Durak detayı** (`views/stopDetail/`): otobüs/raylı/vapur/minibüs
  sekmeleri, duyurular, favoriye ekleme, klasörler.

### Rota
- Nereden/nereye arama (adres + durak), rota seçenekleri, ücret hesabı
  (`fareEngine`), erişilebilirlik bilgisi, rota detayında yalnız rota
  durakları + aktarma önizlemesi (#39).
- İBB servisleri erişilemezken de **Transitous** ile rota planlanır (#28).
- **Canlı Yolculuk:** adım adım takip; Android'de ön plan servisi + bildirim.
- **Park & Ride** paneli.

### Hatlar
- **Otobüs:** hat arama, hat sayfası (yalnız o hat çizilir, #29), **canlı
  otobüs konumları** (İETT, ~60 sn'de bir güncellenir), sefer saatleri,
  duraklar.
- **Raylı:** hat listesi, istasyonlar, çevrimdışı şema (internetsiz de
  açılır; ana haritada da var, #27).
- **Vapur:** Şehir Hatları + TKM iskeleleri ve seferler.

### Kesinti
- İETT duyuruları + TKM (trafik) olayları, biçimlendirilmiş liste.

### Diğer
- İSPARK otopark doluluk + detay.
- Kayıtlı yerler (Ev/İş vb.) ve favoriler **yalnız cihazda** saklanır;
  yedekleme/dışa aktarma var. Hesap/kayıt sistemi **kaldırıldı (#41)**.
- Android ana ekran widget'ı (favori durak).
- Görünüm seçici: Otomatik, İskele Tabelası, Harita Öncelikli, Koyu Peron (`docs/DESIGN_SYSTEM.md` §1).
- **Hava durumuna göre tema** (§6).

## 5. Veri kaynakları ve proxy durumu (önemli)

| Kaynak | Ne verir | Erişim |
|---|---|---|
| İETT SOAP (`api.ibb.gov.tr/iett/...`) | Canlı otobüs konumları, hatlar, duraklar, sefer saatleri, duyurular | **Yalnız Türkiye IP'sinden** |
| İBB Metro API | Raylı hatlar/istasyonlar | Türkiye IP |
| `tkmservices.ibb.gov.tr` | TKM duyuruları, iskeleler | Türkiye IP |
| İSPARK (api.ibb.gov.tr) | Otopark | Türkiye IP |
| `sehirhatlari.istanbul` | Vapur | Türkiye IP (Cloudflare'den 403) |
| `api.transitous.org` | Yedek rota planlama | Her yerden |
| Open-Meteo | Hava tahmini | Her yerden |
| `aviationweather.gov` (METAR) | Havalimanı gözlemi | Cloudflare proxy üzerinden |
| RainViewer | Yağış radarı karoları | Doğrudan |

**Durum:**
- İBB, yurt dışı IP'leri engelliyor. Cloudflare'in proxy'si İBB'ye
  ulaşamıyor (522/502, ~20 sn zaman aşımı).
- Bu yüzden **web, Türkiye'deki VDS proxy'sine bağımlı**. Web önce TR
  proxy'yi, sonra Cloudflare'i dener (#35).
- **Android/iOS uygulaması İBB'ye doğrudan** istek atar. Kullanıcının
  telefonu Türkiye'de olduğu için çalışır.

**Neden eski Android sürümünde çalışıp web'de çalışmıyordu?**
- İstek kodu aynı. Fark şu: telefon İETT'ye doğrudan gidiyor, web ise
  sunucu üzerinden gidiyor.
- İETT'nin Layer7 geçidi, VDS'in "hosting" IP aralığına bir dönem
  "Policy Falsified" döndürdü.

**13 Aralık 2026 itibarıyla VDS üzerinden her şey çalışıyor:**

| Servis | Sonuç |
|---|---|
| 500T canlı | 26 araç |
| Tüm filo | 6956 araç |
| Hat listesi | 781 |
| DurakDetay | ✓ |
| Sefer saatleri | 702 |
| Duyurular | 206 |
| Metro | 18 hat / 248 istasyon |
| İSPARK | 233 |
| TKM | 17 duyuru / 65 iskele |
| Şehir Hatları | ✓ |

12 Aralık'ta yapılan süreklilik testinde 9/9 sorgu ~1 sn'de döndü.

- **İzinli hostlar:** `server/proxyCore.js` → `ALLOWED_HOSTS`. Bu liste SSRF
  korumalıdır, rastgele adres proxy'lenmez.
- **Açık iş:** VDS'deki kopyada `aviationweather.gov` eksik olabilir. METAR
  şimdilik doğrudan Cloudflare proxy'sinden çekiliyor.
- **İBB veri talebi:** https://data.ibb.gov.tr/datarequest adresinden İETT
  web servisleri için erişim/kullanım koşulları talebi yapıldı. Başlık:
  "İstanbul Ulaşım uygulaması için İETT web servislerine erişim talebi".
  Talep bulunamazsa tekrar gönderilecek; yedek kanal CİMER.
- **Kural:** İETT tarifesi uydurulmaz. Veri yoksa "veri yok" denir.

## 6. Hava durumuna göre tema (#40, #42, #43)

- **Kod:**
  - `src/core/weather.js`: Open-Meteo, paletler, önbellek.
  - `src/core/weatherLive.js`: METAR + radar; ayrı chunk, tembel yüklenir.
  - `src/app/weatherTheme.js`: birleştirme ve temaya uygulama.
  - `src/styles/weather.css`.
- **Konum:** hava, kullanıcının konumundan alınır; konum ~1 km'ye
  yuvarlanır. İzin yoksa İstanbul merkezi kullanılır.
- **Güncelleme:** 10 dakikada bir, sekme görünür olunca, ~2 km yer
  değiştirince.
- **Yağışa karar verme sırası:**
  1. Open-Meteo modeli; ölçülen yağış, bulut kodunu ezer.
  2. **METAR** (LTBA / LTFM / LTFJ; 40 km ve 90 dakika içindeyse). TS →
     fırtına, SN → kar, RA/DZ/SH → yağmur, FG → sis. Sıcaklık METAR'dan
     alınır; rüzgâr hamlesi ≥62 km/sa ise fırtına.
  3. **RainViewer radarı:** kullanıcının noktasında, zoom 7, ±2 px pencere.
     ≥3 dolu piksel varsa yağmur, sıcaklık ≤0 ise kar. Radar "kuru" derse
     bulutlu/gece.
- **Görünümler:**

  | Hava | Görünüm |
  |---|---|
  | Açık | tramvay |
  | Bulutlu | afiş |
  | Sis | bilet |
  | Yağmur/kar | standart |
  | Fırtına/gece | konsol |

  Her görünümün kendi yazı tipi var: Bitter, Josefin Sans, Archivo Narrow,
  Red Hat, Public Sans, Source Serif 4.
- **Sınır:** bootstrap chunk'ı **500 kB altında** kalmalı (şu an ~496 kB).
  Yeni ağır kod tembel chunk'a konmalı.

## 7. Tasarım sistemi (yeniden tasarımda bilinmesi gerekenler)

Ayrıntı: `docs/DESIGN_SYSTEM.md`.

- **Tokenlar:** `src/styles/tokens.css` tek kaynak.
  - Bileşen CSS'i sabit hex veya sayısal z-index yazmaz.
  - Yazı ölçeği 12/13/15/17/20/24/30; 12 px altı yazı yok.
  - Form alanları ≥16 px (iOS yakınlaştırma).
  - Boşluk 4/8 tabanlı.
- **Kaskat katmanları** (`src/styles/index.css`): `reset, vendor, tokens,
  base, layout, components, theme, views, shell, utilities`.
- **Ortak bileşenler:** `src/ui/components/` (badges, controls, layout,
  states: boş/hata/yükleniyor durumları).
- **HTML:** tek kaçış fonksiyonu + `html` şablonu (XSS koruması). Inline
  stil yok.
- **Tema yönleri (geçmiş):**
  - Tema A: mavi, sans-serif.
  - Tema B: krem `#faf5e8` zemin, kiremit `#87362f` vurgu, Source Serif 4
    başlıklar. Bugünkü temel görünüm B'ye dayanıyor; hava teması bunun
    üstüne biner.
- **Erişilebilirlik:** WCAG AA kontrast, klavye ile tam kullanım, odak
  görünürlüğü, `prefers-reduced-motion`, ekran okuyucu canlı bölgeleri
  (`ui/liveRegions.js`), dokunma hedefi ≥44 px.
- **Görsel testler:** tasarım değişirse `npm run test:visual:update` ile 56
  referans görüntü yenilenmeli. Değişiklik bilinçli olmalı.
- **Tasarım yönetimi:** repoda `.claude/skills/impeccable` var (tasarım
  direktörü skill'i). `PRODUCT.md` onun ürün bağlamı.

### Yeniden tasarım için korunması gerekenler
1. Hat renkleri ve resmî hat kodları.
2. 4 ana görev: Yakınımda / Rota / Hatlar / Kesinti (düzen değişebilir,
   işlev kalmalı).
3. Harita merkezli yapı (alt sayfa + harita) ya da eşdeğeri.
4. Canlı veri güven göstergeleri: ETA'nın canlı mı, tarifeden mi geldiği
   açık olmalı.
5. TR/EN, açık/koyu, erişilebilirlik kuralları.
6. Çevrimdışı raylı şema.
7. Android widget ve Canlı Yolculuk bildirimi (yerel taraf).

### Berk'in zevki (geri bildirimlerden)
- "Yapay zekâ yapmış gibi" görünen jenerik tasarım istemiyor: mor gradyan,
  her şey kart, emoji ikon, aşırı yuvarlak köşe olmasın.
- Şehrin kendi dokusunu seviyor: vapur bileti, tramvay tabelası, afiş, eski
  İETT grafikleri.
- Hızlı, az tıklamayla bilgi.

## 8. Geliştirme ve yayın akışı

- **Dallar:** her iş `claude/...` dalında yapılır.
  1. PR açılır → main.
  2. CI (`.github/workflows/ci.yml`) yeşil olur.
  3. Squash-merge yapılır.
  4. `deploy-web.yml` Cloudflare Pages'e otomatik yayınlar.
  5. Canlıda kontrol edilir.
- **Doğrudan main'e push yok. Force push yok.** Geçmiş yeniden yazılmaz.
- **Commit öncesi** `npm run build` ve `npm test`. Kırılan test düzeltilir,
  silinmez.
- **Sırlar:** token, anahtar, `.env`, keystore şifresi koda, teste, commit'e
  veya log'a girmez. `REDIS_URL`, `GOOGLE_MAPS_SERVER_KEY` yalnız ortam
  değişkeni olarak tutulur.
- **iOS:** `ios-unsigned-ipa.yml` imzasız IPA üretir (ücretsiz dağıtım
  notları `docs/ios-*.md`).
- **Sıra:** Android/iOS güncellemesi en sona bırakılır; önce web.

### Komutlar
```bash
npm install
npm run dev          # geliştirme sunucusu
npm run build        # üretim build'i
npm test             # build + tüm testler
npm run test:e2e     # Playwright e2e
npm run test:visual  # görsel regresyon
npm run test:a11y    # erişilebilirlik
npx cap sync android # web build'ini Android'e kopyala
```

## 9. Mobil ve Google Play durumu

- **Android:** targetSdk 36, minSdk 24, versionName 2.0.0, appBuild 6.
- **Yapılacaklar (henüz başlanmadı, Berk "başla" diyecek):**
  1. **Release imzası:** imza ayarı ve imzalı AAB iş akışı hazır; upload
     keystore üretilecek ve GitHub Secrets'a girilecek (şifreler sohbete
     yazılmayacak). Adımlar: `docs/android-ve-veri-ci.md`.
  2. **Gizlilik politikası sayfası:** `/gizlilik`, konum kullanımı
     açıklanacak.
  3. **Ön plan servisi beyanı:** Canlı Yolculuk konum tipi ön plan servisi
     kullanıyor; Play Console'da beyan + kısa video gerekiyor.
  4. **Kapalı test:** kişisel hesap 2023 sonrası açıldığı için **en az 12
     test kullanıcısı × 14 gün kesintisiz** kapalı test gerekiyor. Sonra
     üretim erişimi başvurusu yapılır.
  5. **Mağaza metni + ayırt edici başlık:** benzer isimli rakip var, bkz.
     §12.
- **iOS:** Capacitor projesi hazır; imzasız IPA workflow'u var. App Store
  hesabı yok.

## 10. Sürüm geçmişi (PR'lar)

**v1.x (Faz 0–15, #1–#11)**
- Build/test onarımı, Cloudflare proxy birleştirme, SSRF düzeltmeleri (#1).
- Motor testleri (#2) ve store yapısı (#3).
- Capacitor 8 ve PWA (#4); ETA güveni (#5).
- Cloudflare Pages (#6); temalar + MapLibre + iOS 1.1 (#7).
- Hesap ve kayıtlı yerler (#8); ana ekran profili (#9).
- Ferah düzen (#10); 1.5 / build 6 (#11).

**2.0.0 yeniden yapılanması (Faz 0–10, #12–#25)**
- Tasarım tokenları ve kaskat katmanları (#12); otomatik web yayını (#13).
- Ortak HTML/format/çeviri/bileşenler (#15–#17).
- Uygulama kabuğu: 4 sekme ve masaüstü sol menü (#18).
- Yakınımda + Durak detayı (#19).
- Rota, Canlı Yolculuk, Park & Ride (#20).
- Harita görsel dili (#21); performans/PWA (#22).
- Otobüs/Raylı/Vapur/Kesinti/Ayarlar (#23).
- Erişilebilirlik ve tasarım sistemi belgesi (#24).
- Testler, CI, lint, 2.0.0 (#25).

**2.0.0 sonrası (#26–#43)**
- **Harita ve ekranlar:**
  - Otobüs hat odaklı harita ve canlı konum güvenilirliği (#26).
  - 9 ekran geri bildirimi; çevrimdışı raylı sistem ana haritada (#27).
  - İBB kapalıyken de rota (#28).
  - Hat sayfasında yalnız o hat (#29).
- **Canlı veri ve proxy:**
  - Web'de İBB'ye önce kullanıcının bağlantısından deneme (#30).
  - Kapsamlı test turu (#31).
  - Yavaş proxy'nin uygulamayı/kuyruğu tıkamaması (#32, #33).
  - Türkiye VDS proxy kurulum betiği (#34); canlı veri VDS üzerinden (#35).
  - Servis bazında sağlık takibi (#36).
- **Alan adı:** istanbululasim.org (#37); pages.dev yönlendirmesi (#38).
- **Rota detayı:** yalnız rota durakları ve bağlantı önizlemesi (#39).
- **Hava ve sadeleştirme:**
  - Hava durumuna göre tema (#40).
  - Hesap/kayıt ve tema seçici kaldırıldı (#41).
  - Hava konuma göre ve sık güncellenir (#42).
  - METAR + radar (#43).

## 11. BeMu Studio logosu

- Dal: `claude/bemu-logo-*` (push'landı, **main'e merge edilmedi**). Klasör:
  `design/bemu-studio/`.
- Seçilen konsept: **K · Küp**. 12 konsept arasından seçildi: Hat, Piksel,
  Kumanda, Vapur, Bilet, Jeton, Martı, Rozet, Kartuş, Köprü, Küp, Oynat.
  Stüdyo hem ulaşım uygulaması hem oyun yaptığı için seçildi.
- **Dosyalar:**
  - `bemu-kup-{krem,kiremit,koyu,seffaf}.svg` ve `-1024.png`.
  - Yatay logo (açık/koyu, SVG + PNG).
  - Play geliştirici simgesi 512×512.
  - Play kapak görseli 4096×2304.
- Yazılar path'e çevrildi, yani font gerekmez.

## 12. Rakip notu: istanbulasim.com

- 16 Mayıs 2026'da kaydedilmiş, bizimle ilgisi yok. Bizim
  istanbululasim.com alan adımız 2005'ten beri kayıtlı (ayrı sahip).
- İçerik: 3B "Canlı Ulaşım Simülasyonu". Araçların çoğu tarifeden simüle
  ediliyor, ADS-B uçak gösteriyor, yüklenmesi 16–19 sn sürüyor.
- **Karar önerisi:** ağırlık uygulamada olsun, web de kalsın. Play'de ayırt
  edici bir başlık seçilsin.

## 13. Açık işler / sıradakiler

1. **Mobil tasarımın yeniden yapılması:** yeni plan; bu belge onun için
   hazırlandı.
2. Google Play hazırlığı (§9): keystore, imzalı AAB workflow, gizlilik
   sayfası, ön plan servisi beyanı, 12 test kullanıcısı × 14 gün.
3. VDS izinli host listesine `aviationweather.gov` eklemek.
4. BeMu logo dalını main'e almak (isteğe bağlı).
5. İBB veri talebini takip etmek ya da yeniden göndermek.

## 14. Yeni sohbete başlarken

```bash
git clone https://github.com/berk103458/istanbul-ulasim.git
cd istanbul-ulasim
npm install
npm run dev
```

İlk okunacaklar, sırasıyla:
1. Bu dosya.
2. `PRODUCT.md`.
3. `docs/DESIGN_SYSTEM.md`.
4. `src/styles/tokens.css`.
5. `src/app/bootstrap.js`.
6. `src/views/`.

Tasarım değişikliğinde görsel referanslar güncellenmeli, testler yeşil
kalmalı.
