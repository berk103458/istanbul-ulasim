# Büyük sürüm yükseltme notları

2.0 yeniden tasarımında büyük sürüm yükseltmesi **yapılmadı**. Bu belge sonraki çalışma için riskleri ve adımları özetler.

## Vite 6 → 8
- **Risk:** Rollup/Rolldown geçişi `manualChunks` davranışını ve `build.rollupOptions` adlarını etkileyebilir. Etkilenebilecek yerler:
  - MapLibre ayrı parçası (Faz 9)
  - `scripts/sw-build.mjs` eklentisi
  - `package.json` sanal modülü
- **Adımlar:**
  1. Ayrı dalda `npm i -D vite@8`.
  2. `npm run build` ve `npm test` (smoke testleri parça sınırlarını ve precache'i denetler).
  3. `dist/sw.js` içindeki `BUILD` enjeksiyonunu kontrol et.
  4. `npm run test:e2e`, `npm run test:visual` ve `npm run test:a11y` ile doğrula.

## Capacitor 8 → 9
- **Risk:** Android Gradle/AGP ve iOS deployment target değişiklikleri; `@capacitor/geolocation` izin API'si; Android widget ve Canlı Yolculuk eklentisi (`Bridge`) imzaları.
- **Adımlar:**
  1. `npm i @capacitor/core@9 @capacitor/cli@9 @capacitor/android@9 @capacitor/ios@9` ve eklentiler.
  2. `npx cap sync`.
  3. Android'de iniş alarmı ve widget, iOS'ta konum izni akışını cihazda test et.
  4. Codemagic iş akışını güncelle.

## Yama güncellemeleri
- Faz 10'da uygulandı: `@capacitor/geolocation` 8.2.6, `sharp` 0.35.6.
- Sonrakiler için `npm outdated` ile kontrol et; `npm test`, `npm run test:e2e` ve `npm run test:visual` ile doğrula.
- `@playwright/test` sürümü sabittir (caret yok): temel görüntüler o sürümün Chromium'uyla üretilir. Yükseltirken `npm run test:visual:update` ile görüntüleri yenile ve farkları gözden geçir.

## Depo temizliği (2026-12-14)

`design/` (faz ekran görüntüleri, maketler), `docs/qa/` (1.4 dönemi QA kanıtları), `public/ios/IstanbulUlasim.ipa`, `public/altstore-source.json` ve `docs/ios-ucretsiz-*.md` depodan kaldırıldı. Eski "b" teması (CSS, harita paletleri, tema seçici metinleri) koddan çıkarıldı; uygulama tek tasarımla çalışır. iOS iş akışı IPA'yı yalnızca Actions çıktısı olarak üretir. Geçmiş yeniden yazılmadı.

