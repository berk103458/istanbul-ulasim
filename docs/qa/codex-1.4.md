# QA 1.4 — Codex raporu (önek X-)

Sürüm: 1.4.0, `origin/main` = `9f8d906` (PR #10). Canlı (`istanbul-ulasim.pages.dev`) ve yerel build'in JS/CSS hash'leri aynı.
Ortam: Playwright 390x844, Chromium + WebKit; yerel `wrangler pages dev` + izole yerel D1; Android Xiaomi (yalnızca okuma ve gezinme).
Kanıtlar: `docs/qa/kanit/` (93 PNG). Dosya adı biçimi: `<canlı|yerel>-<motor>-<tema>-<dil>-<mod>-<adım>.png`.

> Not: Test oturumu kota sınırı yüzünden yarıda kesildi. Ekran görüntüleri korundu, ama ölçüm günlükleri (DOM düğümü, layer ve source sayıları, bellek) diske yazılmamıştı. Bu yüzden bulgular ekran görüntüsüne ve kaynak kodu incelemesine dayanıyor. Sayısal performans değerleri bu raporda **yok**. X-08 ölçümle doğrulanmayı bekliyor.
> Hesap açılmadı; canlıda ve D1'de test kaydı kalmadı.

## Özet tablo

| ID | Başlık | Önem |
|---|---|---|
| X-01 | Adres aramasında cadde, sokak ve mahalle sonuçları atılıyor; yalnızca birebir "ADDRESS" kalıyor (kullanıcı hatası 2, ayrıca 1'in asıl nedeni) | Yüksek |
| X-02 | Canlı izleme sırasında şehir geneli durak kümeleri gizlenmiyor (kullanıcı hatası 4) | Yüksek |
| X-03 | İETT konum servisi 503 verince canlı izleme sessizce boş kalıyor (kullanıcı hatası 3) | Yüksek |
| X-04 | Haritayı elle kaydırınca izleme sessizce kapanıyor, buton "İzleniyor" olarak kalıyor | Orta |
| X-05 | Araç bir turda listeden düşerse izleme kalıcı olarak bırakılıyor | Orta |
| X-06 | Adres önerisi yazarken gelmiyor; arama yalnızca Enter veya butonla başlıyor, her tuşta liste siliniyor | Orta |
| X-07 | Proxy circuit açıkken dönen 503 mesajı kullanıcıya anlamlı biçimde gösterilmiyor | Orta |
| X-08 | İzlemeden çıkınca durak katmanının geri gelmesi ve zoom 13 eşiği tutarsız (doğrulanmalı) | Düşük |

## Kullanıcının bildirdiği hataların kök nedenleri

1. **Türkçe karakter:** Klavye ve kodlama tarafında hata yok. `ç ğ ı İ ö ş ü` Chromium ve WebKit'te girişe eksiksiz yazılıyor ve geocoder'a doğru URL kodlamasıyla gidiyor (`src/core/api.js:682`, `encodeURIComponent`). Kanıt: `live-chromium-a-tr-light-unicode.png`, `live-webkit-b-tr-dark-unicode.png`. Kullanıcının gördüğü "çalışmıyor" belirtisi X-01'den geliyor: "Bağdat Caddesi", "Şişli" gibi sorgulara servis STREET/PLACE türünde sonuç döndürüyor, `src/core/addressSearch.js:9` bunları atıyor ve liste boş kalıyor.
2. **Tek sonuç:** `src/core/addressSearch.js:9` yalnızca `type === "ADDRESS"` satırları bırakıyor. `:16` ve `:26` birebir kapı numarası eşleşmesini öne alıyor. Sonuçta liste ya boş kalıyor ya da yazılan adresin aynısı olan tek satır çıkıyor. Ek olarak öneriler yazarken gelmiyor (X-06).
3. **Canlı izleme yok gibi:** Özellik kodda duruyor (`src/views/busView.js:577-580`, `src/app/navigation.js:51`). Ama `src/map/mapController.js:744` → `:750` İETT konum hatalarını sessizce yutuyor. Canlıda proxy 503 döndüğünde araç çizilmiyor ve kullanıcıya bir şey söylenmiyor. İzleme ayrıca `:266-268` (drag) ve `:730` (araç düşerse) noktalarında sessizce kapanıyor.
4. **Duraklar gizlenmiyor:** `src/map/mapController.js:1420-1422` `setTakipArac` yalnızca anahtarı saklıyor. Ne `setStopClusterData` (`:308`, `src/map/transitMap.js:437`) kaynağının görünürlüğünü ne de `durakKatmani` / `kesifKatmani` katmanlarını değiştiriyor. İzleme modunda şehir geneli kümeler görünür kalıyor.

---

## X-01 — Adres aramasında cadde ve semt sonuçları atılıyor
- **Önem:** Yüksek
- **Adımlar:** Hesap → Kayıtlı yerler → Yer ekle → adres alanına `Bağdat Caddesi` (veya `İstiklal Caddesi`, `Şişli`) yaz → Ara.
- **Beklenen:** Birden fazla cadde, semt veya adres önerisi listelenir.
- **Gerçekleşen:** "Sonuç yok" çıkıyor. Kapı numarası yazılınca (`… No 5`) yazılanla aynı tek satır çıkıyor.
- **Ortam:** Web; Chromium ve WebKit; A/B, TR/EN; canlı ve yerel.
- **Kanıt:** `live-chromium-a-tr-light-addr0.png` … `addr5.png`, `local-chromium-b-en-light-addr*.png`, `*-one-address.png`, `*-chosen-address.png`. Ağ: `/geocode?text=…` 200 dönüyor ve yanıtta STREET/PLACE satırları var; UI bunları göstermiyor.
- **Kök neden:** `src/core/addressSearch.js:9`: `row.type === "ADDRESS"` filtresi. `:15-24` bloğu yalnızca numara bulunamazsa sokak sorgusuna düşüyor, ama o fallback de aynı filtreden geçiyor.
- **Öneri:** STREET ve PLACE sonuçlarını da listede tut, "yaklaşık" olarak işaretle (`approximate: true`). Birebir eşleşmeyi en üste koy, diğerlerini mesafe veya geocoder skoruna göre sırala.

## X-02 — İzleme modunda diğer duraklar ve kümeler gizlenmiyor
- **Önem:** Yüksek
- **Adımlar:** 15F (ya da 500T, 34AS) → bir araç → "Haritada izle".
- **Beklenen:** Yalnızca izlenen hattın çizgisi, durakları ve araç görünür.
- **Gerçekleşen:** Şehir geneli durak kümeleri ve tekil duraklar görünür kalıyor.
- **Ortam:** Web; Chromium ve WebKit; A/B; yerelde fixture ile.
- **Kanıt:** `local-chromium-a-tr-light-fixture-tracking.png`, `…-fixture-tracking-clusters.png`, `…-fixture-tracking-off.png`; `live-*-bus-15F/500T/34AS.png`.
- **Kök neden:** `src/map/mapController.js:1420-1422` yalnızca durum yazıyor. Kümeyi `transitMap.syncStopClusterLayer()` (`src/map/transitMap.js:437-449`) yönetiyor ve onu gizleyecek bir yol yok.
- **Öneri:** `setTakipArac(key)` içinde, key doluysa küme ve durak katmanlarını `visibility: none` yap (`kesifKatmani` ve `durakKatmani` dahil) ve yalnızca izlenen hattın duraklarını çiz. `null` olunca eski görünürlüğü `zoomAyarla()` kuralıyla geri yükle.

## X-03 — 503 durumunda canlı izleme sessizce boş
- **Önem:** Yüksek
- **Adımlar:** Canlı sitede 15F aç (İETT proxy'si 503 dönerken).
- **Beklenen:** "Canlı konum şu an alınamıyor" uyarısı ve tarifeli tahmin.
- **Gerçekleşen:** Hat sayfası açılıyor ama araç yok; izleme butonuna ulaşılamıyor ve bir uyarı da çıkmıyor.
- **Ortam:** Web canlı; Chromium A TR karanlık; WebKit A EN karanlık.
- **Kanıt:** `live-chromium-a-tr-dark-real-15F.png`, `live-webkit-a-en-dark-bus-*.png`. Ağ: İETT konum isteği 503 dönüyor.
- **Kök neden:** `src/map/mapController.js:744-751`: `catch { /* ignore transient network errors */ }`. Hatanın durumu da sayısı da tutulmuyor.
- **Öneri:** Art arda gelen hataları hat başına say. Eşik aşılınca store'a `canliHata[hat]` yaz, hat ve araç panelinde bir bant göster. 503 ile ağ hatasını ayrı metinlerle bildir.

## X-04 — Kaydırınca izleme sessizce kapanıyor
- **Önem:** Orta
- **Adımlar:** Araç izlerken haritayı parmakla az biraz kaydır.
- **Beklenen:** İzleme kapanır ve buton "Haritada izle" metnine döner, ya da izleme sürer.
- **Gerçekleşen:** `takipArac` boşalıyor ama panel yeniden çizilmediği için buton `aria-pressed="true"` ve "İzleniyor" olarak kalıyor.
- **Kök neden:** `src/map/mapController.js:266-268` panel yenilemesi tetiklemiyor; `src/views/busView.js:577` yalnızca bir sonraki çizimde okuyor.
- **Öneri:** Drag'de `callbacks.panelYenile()` çağır, ya da izlemeyi kapatmak yerine "Yeniden ortala" butonu göster.

## X-05 — Araç bir turda listede yoksa izleme düşüyor
- **Önem:** Orta
- **Kök neden:** `src/map/mapController.js:727-731`: `t?.isaret` yoksa `takipArac = null`. Tek bir eksik konum turu (geçici 503 veya boş liste) izlemeyi kalıcı olarak bitiriyor.
- **Öneri:** Birkaç tur tolerans tanı. Aracı "son görülme" durumunda tut, izlemeyi yalnızca kullanıcı kapatınca bitir.

## X-06 — Adres önerisi yazarken gelmiyor
- **Önem:** Orta
- **Kök neden:** `src/views/placesPanel.js:180-183`: her `input` olayında `results.replaceChildren()` çalışıyor. Arama yalnızca Enter (`:216-220`) ya da Ara butonuyla başlıyor. Kullanıcı yazarken öneri görmüyor ve "başka öneri yok" sanıyor.
- **Öneri:** 300 ms debounce ile otomatik `lookup()` çalıştır. `searchId` yarış korumasını koru.

## X-07 — Proxy 503 mesajı belirsiz
- **Önem:** Orta
- **Kanıt:** `live-chromium-a-tr-light-offline-error.png`, `local-webkit-b-en-dark-offline-error.png`.
- **Kök neden:** `server/proxyCore.js:97-101`, önbellek yoksa `{"error":"Provider … circuit open"}` dönüyor. İstemcide bu durum X-03'teki gibi yutuluyor ya da genel bir hata metnine dönüşüyor.
- **Öneri:** `Retry-After` başlığı ekle. İstemcide 503'ü "servis geçici olarak kapalı" metnine eşle.

## X-08 — İzlemeden çıkınca katman geri dönüşü (doğrulanmalı)
- **Önem:** Düşük
- **Gözlem:** `…-fixture-tracking-off.png` görüntüsünde kümeler geri geliyor, ama `durakKatmani` yalnızca `zoomend` olayında (`src/map/mapController.js:270-279`) yeniden ekleniyor. X-02 düzeltilirken aynı zoom eşiği kuralı izleme çıkışında da çalıştırılmalı.

## Kapsanan diğer senaryolar (hata bulunmadı veya ölçüm eksik)
- **Durak detayı** (otobüs, Marmaray, vapur, minibüs, raylı): ETA, sefer ve favori ekranları açıldı (`*-stop-*.png`, `*-rail.png`).
- **"Şu an X durağındasın", uzaklaşma ve düşük doğruluk:** `*-gps-carsi/away/poor.png`, `*-current-stop.png`, `*-stale-stop.png`, `*-recenter-stop.png`.
- **Kesinti, gece seferleri, alarm, klasörler:** `*-alerts.png`, `*-night.png`, `*-alarm.png`, `*-folders.png`.
- **Alt panel ve yatay ekran:** `*-landscape.png`.
- **PWA:** güncelleme bandı ve çevrimdışı açılış: `local-*-pwa-update.png`, `*-pwa-offline.png`, `*-ios-install.png`.
- **Android:** açılış, geri tuşu, otobüs sekmesi, tema ve ayarlar: `android-*.png`.
- **Harita performansı:** yalnızca `s05-before.png` ve `s05-after.png` var. Sayısal ölçüm kayboldu, yeniden ölçülmeli.
