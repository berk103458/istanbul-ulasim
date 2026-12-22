# Değişiklik günlüğü

Bu dosya web uygulamasının (`package.json` → `version`) sürümlerini özetler. Android ve iOS
uygulamalarının sürüm ve derleme numaraları (`appBuild`, `android/`, `ios/`) ayrı ilerler.

## Yayımlanmamış

- **Ana sekmesi kısaldı:** hat dizini, açıklama ve sık sorulanlar listenin altında tek kapalı satırda; dokununca açılır.
- **Açılış animasyonu takılmıyor:** BeMu introsu ayrı iş parçacığında çizilir; harita ve veriler yüklenirken kareler akmaya devam eder.
- **M12 Göztepe-Ataşehir-Ümraniye:** 19 Aralık 2026'da açılan hat ve açık 9 istasyonu listede, haritada
  ve rotada. Metro İstanbul API'si istasyonları yayımlayınca canlı kayıt kullanılır; o zamana kadar
  istasyon panosunda sefer saati gösterilmez. Konumlar ve ray çizgisi OpenStreetMap'ten (ODbL).
- **Yatay telefon:** sol menü kamera çentiği kadar genişler; sekme adları kesilmez.
- **Rota sonuçları sadeleşti:** ilk kartı tekrar eden büyük özet kalktı, zaman ve süzgeç tek satırda,
  tercihler listenin altında. Kartta binilecek durak ve İETT hatlarında sonraki iki tarifeli kalkış yazar.
- **Yakınımda dakikaları:** canlı varışı bilinmeyen durakta en yakın seferler durağın yayınlanmış saatlerinden gösterilir (durak panosuyla aynı kaynak; yoksa hat başına yakın durakta gömülü tarifeden "~" ile)
  ("tarifeye göre" etiketli); yeni İETT isteği atılmaz.
- **Durak panosu:** aynı hattın aynı yöne kalkışları tek satırda (sonraki saatler altında), harita
  kalkışların altında, güvenilir canlı satırda yalnız "CANLI".
- **Hatlar:** son bakılan hatlar (yalnız cihazda), düz satırlı liste, boş favori bölümü yok; hat
  sayfasında birden çok duyuru tek satıra toplanır.
- **Rota adımları:** biniş ve iniş ayrı satırda. Kesinti sekmesinde sayı yerine nokta.
- **İnternetsiz kullanım:** bağlantı yokken ne çalıştığı yazılır; bakılan yerlerin haritası ve görülen metro saatleri
  cihazda saklanır. Duraklar, tarifeler, vapur ve rota zaten paketle gelir.
- **Favori hatta arıza bildirimi (Android):** iptal, arıza ve gecikme duyuruları uygulama kapalıyken de haber verilir
  (yarım saatte bir, gece hariç); Ayarlar > Bildirimler'den kapatılır. Favoriler cihazdan çıkmaz.
- **Hukuk metinleri:** gizlilik metni yürüyüş tarifi, adım algılama, kilit ekranı ve arıza bildirimini anlatır; İETT, Metro
  İstanbul ve İSPARK verisi İBB Açık Veri lisansı altında, M12 için OpenStreetMap atfı eklendi.
- **Vapur tarifesi:** "g&uuml;n" gibi bozuk yazılar düzeltildi.
- **Canlı konum:** mavi nokta uygulama açıkken sürekli güncellenir (eskiden yalnız düğmeye basınca), baktığın yönü
  gösterir; konum düğmesine basınca harita seni takip eder.
- **Akıcı konum:** nokta iki ölçüm arasında adımların (ivme ölçer) ve pusulayla ilerler, kayarak hareket eder (ölçüm saniyede bir istenir, eskiden 7-30 sn), GPS oynaması süzülür;
  yolculuk takibi birleşik konum varken ham GPS ve baz istasyonunu karıştırmaz. Haritada ham iz yerine yürünen sokak boyanır.
- **Durağa yürüyüş tarifi:** sokak çizgisi (Transitous / OpenStreetMap), dönen yön oku, sıradaki dönüş, yürünen ve
  kalan mesafe; yoldan sapınca yeni tarif. Android'de "Başla" canlı yolculuğu doğrudan başlatır.
- **Kilit ekranında canlı yolculuk (Android):** yön oku, beklenen araç, inilecek durak ve bacak renklerinde ilerleme
  çubuğu; "Bindim" ve "İptal et" düğmeleri. Ekran kapalıyken de adım sayılır, mesafe saniyede bir yenilenir. Son yürüyüşün hedefi kilit ekranında adıyla yazılmaz.
- **Ara durak:** rotaya uğranacak bir yer eklenebilir. **Çıkış hatırlatması:** çıkma zamanı gelince bildirim (Android).
- **Yakınımda metro:** en yakın iki istasyonun sıradaki seferi. Uzaktan bakışta araçlar haritada noktadır.
- **Widget:** ilk favori durağın bir haftalık tarifesini taşır; uygulama kapalıyken ve internetsiz de
  sıradaki kalkışları gösterir, kalkış geçtikçe kendini ilerletir (cihazı uyandırmaz).
- **Ev/İş:** kartlarda yolculuk süresi ve çıkış saati (kendi rota ağımız ve tarife; dış istek yok).
- **Son sefer:** günün son seferine 90 dakika kala durak panosunda uyarı, Yakınımda'da "son sefer".
- **Renk ve düzen:** otobüsler tek renk, metrobüs kırmızı; renk yalnız raylı hatlarda hat anlamı taşır.
  Durak listeleri hat renginde, rota adımları tek yolculuk çizgisinde, hat sayfasında duraklar saatlerden önce.
- **Yer araması:** birbirinden uzak aynı adlı istasyonlar (Kazım Karabekir M7 ve M12) ayrı gösterilir.
- **Kapalı hat uyarısı (T3):** `shared/lineClosures.js` kaynaklı kapanış kaydı; durak panoları
  (İETT ve metro istasyonu), Hatlar → Raylı, Yakınımda, rota planlayıcı ve statik SEO sayfaları
  (`/metro/t3/`, `/otobus/t3/`, `/metro/`) aynı kaydı kullanır. Kapalı hat için tarife kalkışı
  gösterilmez, rota önerilmez.
- **Kesinti sekmesi:** uzun süreli kapanışlar listelenir; kapanış kaydı duman testinde denetlenir.
- **Hukuk sayfaları (TR + EN):** gizlilik/KVKK aydınlatma metni, kullanım şartları, veri kaynakları
  ve atıf, açık kaynak lisans metinleri (`/en/sources/licenses/` yeni). Ayarlar, `/hakkinda/`, ana
  sayfa dizini ve SEO sayfalarından bağlantılı.
- **Resmî olmama beyanı:** Kullanım Şartları §2'de uzun, Ayarlar'da, hukuk/Hakkında alt bilgisinde
  ve ana sayfa dizininde kısa hâli (`shared/disclaimer.js`); SEO sayfalarında H1 altında not.
- **Yayın koruması:** `[DOLDURULACAK]` alanı kalan hukuk sayfası `noindex` yazılır ve sitemap'e
  girmez; derleme uyarır, `npm run check:yayin` (web yayını, Android AAB, Codemagic iOS) hata verir.
- **Zorunlu atıflar:** hava rozetinde Open-Meteo (radar okunduysa RainViewer), Ayarlar'da
  Transitous kaynakları; lisans sayfasında Android/iOS yerel bileşenleri.
- **Hata kayıtları:** sahadaki JS hataları maskelenip D1'de 30 gün tutulur (ayrı cron Worker siler).
- **SEO sayfaları:** üst menüde bulunulan bölüm vurgulanır, `/hakkinda/` aynı menüyü alır; sayı,
  saat ve ücret sütunları sağa hizalı.
- **Veri çekici:** İETT HTTP hatası (429/502) "sefer yok" sayılmaz, hat hatalı listesine girer.

## 2.0.0 — 2026-12-02

Yeniden tasarım sürümü: görsel dil, gezinme, kod yapısı, erişilebilirlik ve test altyapısı on
bir fazda (Faz 0–10) yenilendi. Ayrıntılar:
[docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) ve [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

> Yerel uygulamalar bu sürümde yayımlanmadı: `appBuild` 6'da kaldı, `android/` ve `ios/`
> dizinlerine dokunulmadı. Android `versionName` ve iOS `MARKETING_VERSION` derleme sırasında
> `package.json`'dan türetildiği için bir sonraki yerel derleme "2.0" adını alır; mağaza/TestFlight
> sürümü çıkarılmadan önce `appBuild` artırılmalıdır.

### Öne çıkanlar

- **İki tema, dört görünüm:** A "Harita öncelikli" (mavi, sans-serif) ve B "İskele tabelası"
  (krem/bordo, serif başlıklar); her biri açık ve koyu modda.
- **Dört sekme:** Yakınımda, Rota, Hatlar (Otobüs / Raylı / Vapur alt sekmeleri) ve Kesinti.
  900 px ve üstünde sekmeler sol dikey menüye, içerik haritanın yanındaki panele taşınır.
- **Tek tasarım sistemi:** tokenlar, kaskat katmanları ve ortak bileşenler; `!important` ve
  satır içi stil yok.
- **Erişilebilirlik:** WCAG 2.2 AA hedefi; `npm run test:a11y` axe taraması critical/serious
  ihlalde başarısız olur.
- **Otomatik kalite kapıları:** lint, birim/duman testleri, Playwright e2e ve görsel regresyon
  her pull request'te çalışır.

### Fazlar

- **Faz 0–1 | Hazırlık.** Test koşucusu onarıldı (`node --test` dosya listesiyle çalışır) ve
  tasarım kararları alındı: iki tema, dört sekme, masaüstünde sol menü.
- **Faz 2 | Tasarım tokenları ve kaskat katmanları.** `src/styles/tokens.css` renk, tipografi
  (12–30 px skala), boşluk, köşe, gölge, hareket ve z-index için tek kaynak oldu. `@layer`
  sırası tanımlandı, bütün `!important` bildirimleri kaldırıldı, sabit hex renkler tokenlara
  bağlandı. Ardından yazı yuvarlama, alt menü sığması ve harita atfı düzeltildi; `main`'e
  push'ta Cloudflare Pages'e otomatik web yayını eklendi.
- **Faz 3 | Kod temeli.** Tek HTML kaçış fonksiyonu ve otomatik kaçışlı `html` şablonu
  (`src/ui/html.js`), biçimlendirme yardımcıları (`src/ui/format.js`), tek çeviri sözlüğü
  (`src/i18n/`, TR/EN anahtar eşitliği testli). 171 satır içi stil yardımcı sınıflara ve CSS
  değişkenlerine çevrildi; `src/ui/components/` ortak bileşenleri (düğme, hat rozeti, durum
  hapı, kart, boş/hata durumu, iskelet) eklendi.
- **Faz 4 | Uygulama kabuğu.** Altı sekme dörde indi, Hatlar alt sekmeleri ve masaüstü sol
  menüsü geldi. Alt panel tutamağı durumunu duyurur ve klavyeyle yönetilir.
- **Faz 5 | Yakınımda ve Durak detayı.** Aynı adlı yakın duraklar tek satırda gruplanır,
  satırlar gerçek düğmedir, konum izni yoksa uyarı gösterilir. Durak detayında canlı veri
  yokken tarife yedeği, son güncelleme/yenile satırı ve okunaklı duyurular var. `stopModal.js`
  modüllere bölündü (`src/views/stopDetail/`, ayarlar, hesap, favori klasörleri, İSPARK).
- **Faz 6 | Rota, Canlı Yolculuk ve Park & Ride.** Rota sonuç kartında bacak şeridi ve
  "En uygun" rozeti, detayda canlı/tarife durumu. Canlı Yolculuk ve Park Et Devam Et panelleri
  ortak bileşenlere ve tokenlara taşındı.
- **Faz 7 | Otobüs, Raylı, Vapur, Kesinti, Ayarlar ve Hesap.** Listeler ortak bileşenleri ve
  gerçek düğmeleri kullanır. Kesinti ekranı önem sırası, hat rozetleri ve kaynak süzgeci
  kazandı; Ayarlar bölümlere ayrıldı ve bildirim durumunu gösterir; Hesap ekranında şifre
  kuralı görünür, yerel silme onaylıdır. Marmaray istasyon listesi tek kaynakta toplandı.
- **Faz 8 | Harita görsel dili.** Harita renkleri tokenlardan MapLibre'ye aktarılır; durak
  kümeleri, mod iğneleri, seçim vurgusu, zoom eşikleri, pilot katmanlar ve harita lejantı iki
  temada ve iki modda tutarlıdır.
- **Faz 9 | Performans, PWA ve erişilebilirlik.** Paket bölündü, uygulama ilk boyamadan sonra
  yüklenir, service worker sürümü derlemeden gelir; canlı güncellemede üstel geri çekilme var.
  `role="button"` kaplar gerçek düğme oldu; başlık ve bölge düzeni, odak halkası, hareket
  azaltma, canlı bölgeler ve küçük görünüm düzeltildi. `npm run test:a11y` axe taraması ve
  tasarım sistemi belgesi eklendi.
- **Faz 10 | Test, CI ve sürüm.**
  - `@playwright/test` ile e2e testleri (`npm run test:e2e`): kabuk ve sekmeler, gruplanmış
    duraktan durak detayı, rota planlayıcı, misafir kayıtlı yerler, çevrimdışı raylı şema.
    Hiçbir test canlı İBB servisine bağlanmaz.
  - Görsel regresyon (`npm run test:visual`): 7 ekran × 2 tema × 2 mod × 2 ekran boyutu = 56
    temel görüntü (`tests/e2e/__screenshots__/`).
  - `.github/workflows/ci.yml`: pull request ve `main` push'unda lint, `npm test`, e2e ve
    görsel regresyon.
  - ESLint (flat config) ve Prettier yapılandırması: `npm run lint`, `npm run format`.
  - Yama güncellemeleri: `@capacitor/geolocation` 8.2.6, `sharp` 0.35.6. Capacitor 9 ve Vite 8
    yükseltmeleri yapılmadı ([docs/UPGRADE_NOTES.md](docs/UPGRADE_NOTES.md)).
  - Sürüm 2.0.0; ayarlar penceresi "Sürüm 2.0" gösterir, service worker önbellek sürümü ve
    `/health` yanıtı `package.json`'dan türetilir.

### Bilinen eksikler ve sonraki adımlar

- Android ve iOS uygulamalarının 2.0'a taşınması (`appBuild`, `npx cap sync`, mağaza notları).
- Depo temizliği önerisi: [docs/UPGRADE_NOTES.md](docs/UPGRADE_NOTES.md#depo-temizliği-önerisi).
- Vekil sunucunun ve Node çalışma zamanının `User-Agent` değeri (`IstanbulUlasim/5.0`) sabit
  bir ürün belirtecidir, uygulama sürümünü izlemez; üst servislerle uyumu bozmamak için
  değiştirilmedi.

## Önceki sürümler

1.5 ve öncesi için `git log` içindeki "Faz N | …" birleştirme commit'lerine bakın
(ör. `Faz 13–15 | İstanbul Ulaşım 1.5 (build 6)`).
