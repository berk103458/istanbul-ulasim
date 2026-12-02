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

## Depo temizliği önerisi

Bu bölüm yalnızca öneridir; Faz 10'da hiçbir dosya silinmedi ve geçmiş yeniden yazılmadı.

| Yol | Boyut | Sorun | Öneri |
| --- | --- | --- | --- |
| `public/ios/IstanbulUlasim.ipa` | ≈4,2 MB | `public/` altında olduğu için her web yayınında herkese açık sunulur ve her yeni sürüm depoya bir ikili dosya daha ekler. | IPA'yı GitHub Releases varlığı olarak yayımla; `public/altstore-source.json` içindeki `downloadURL` alanını Release adresine çevir. |
| `docs/qa/kanit/` | ≈50 MB | QA kanıt ekran görüntüleri ve kayıtları; kod incelemesinde kullanılmıyor, klonu büyütüyor. | İlgili sürümün Release'ine zip olarak ekle; depoda yalnız özet belgeyi bırak. |
| `design/` | ≈38 MB | Faz önce/sonra ekran görüntüleri ve maketler (büyük PNG'ler). Görsel regresyonun temel görüntüleri artık `tests/e2e/__screenshots__/` altında. | Güncel maketleri sıkıştırıp tut, faz arşivlerini (`screens-*`) bir Release'e taşı. |

Uygulama sırası:
1. Dosyaları bir GitHub Release'e (ör. `v2.0.0-assets`) yükle ve bağlantıları doğrula.
2. `altstore-source.json`, `docs/ios-*.md` ve README içindeki yolları yeni adreslere çevir.
3. Dosyaları normal bir commit ile depodan kaldır; `.gitignore`'a `public/ios/*.ipa` ekle.
4. iOS iş akışında (`.github/workflows/ios-unsigned-ipa.yml`, `codemagic.yaml`) IPA'nın depoya değil Release'e yüklenmesini sağla.

Geçmişi yeniden yazma (`git filter-repo`, zorla push) önerilmez: açık dalları ve Cloudflare yayın geçmişindeki commit bağlantılarını bozar. Eski ikililer geçmişte kalır; kazanç yeni klonların çalışma kopyasında ve sonraki commit'lerde olur.
