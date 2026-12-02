# Değişiklik günlüğü

Bu dosya web uygulamasının (`package.json` → `version`) sürümlerini özetler. Android ve iOS
uygulamalarının sürüm ve derleme numaraları (`appBuild`, `android/`, `ios/`) ayrı ilerler.

## 2.0.0 — 2026-12-02

Yeniden tasarım sürümü. Uygulamanın özellikleri aynı kaldı; görsel dil, gezinme, kod yapısı,
erişilebilirlik ve test altyapısı on bir fazda (Faz 0–10) yenilendi. Ayrıntılar:
[docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) ve [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

> Yerel uygulamalar bu sürümde güncellenmedi: `appBuild` 6'da, Android ve iOS projeleri 1.5'te
> duruyor. Mağaza/TestFlight sürümleri ayrıca çıkarılacak.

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
- **Faz 5 | Yakınımda ve Durak detayı.** Bulunduğun durak başlığı, aynı adlı durakların
  gruplanması, kayıtlı yer kısayolları ve yeniden düzenlenen durak panosu.
- **Faz 6 | Rota, Canlı Yolculuk ve Park & Ride.** Rota formu, sonuç kartları, rota detayı,
  yolculuk paneli ve Park Et Devam Et ekranı yeni bileşenlerle yazıldı.
- **Faz 7 | Otobüs, Raylı, Vapur, Kesinti, Ayarlar ve Hesap.** Hat listeleri, kesinti ekranı,
  ayarlar ve hesap pencereleri tasarım sistemine taşındı.
- **Faz 8 | Harita görsel dili.** Harita renkleri tokenlardan gelir; durak, araç ve hat
  işaretleri iki temada ve iki modda tutarlıdır.
- **Faz 9 | Performans, PWA ve erişilebilirlik.** MapLibre ayrı parçada ve ilk boyamadan
  sonra yüklenir, service worker çevrimdışı açılış için gerekenleri önbelleğe alır. Her ekranda
  tek `h1`, klavye ve odak düzeni, kontrast ve küçük ekran (reflow) düzeltmeleri yapıldı;
  `npm run test:a11y` axe taraması ve tasarım sistemi belgesi eklendi.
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
