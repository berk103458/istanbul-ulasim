# QA 1.4 — Claude simülasyon raporu

- Sürüm: 1.4.0 (appBuild 5), origin/main `9f8d906` (PR #10)
- Tarih: 2026-11-29 (TSİ), ilk tur ve Cezar devam oturumu.
- Ortam: canlı https://istanbul-ulasim.pages.dev, Playwright 1.65.1, 390x844 (mobil), 820x1180, 1280x800; Chromium (sistem Chrome) + WebKit 2388. Android: Xiaomi JRDUA6Y5HQHUON6X, `com.berk.istanbululasim` 1.4 (versionCode 5), screencap ve salt okunur WebView hiyerarşisi.
- Yerel ortam: aynı uygulama kodu, Vite 6.4.6 ile `npm run build`, Wrangler 4.168.0 `pages dev` ve `0001_accounts.sql` ile ayrı bir yerel D1. Android sürümü ve WebView hiyerarşisi adb ile tekrar okundu.
- Kanıtlar: `docs/qa/kanit/`
- Test hesabı: `qa-claude-14-14868@example.com` canlıda açıldı, `DELETE /api/account` ile silindi (204), silindikten sonra giriş 401 döndü.

## Özet tablo

| ID | Başlık | Önem |
|---|---|---|
| C-01 | Canlı otobüs izleme verisi gelmiyor, arayüz hatayı "Canlı araç yok" diye gizliyor (kullanıcı hatası 3) | kritik |
| C-02 | İzleme modunda tüm İstanbul durak kümeleri haritada kalıyor (kullanıcı hatası 4) | yüksek |
| C-03 | Adres aramasında tek, kullanıcının yazdığıyla aynı sonuç dönüyor (kullanıcı hatası 2) | yüksek |
| C-04 | Bilinen cadde ve semtler ("Bağdat Caddesi", "Kadıköy") adres aramasında 0 sonuç veriyor; Türkçe arama bozuk algılanıyor (kullanıcı hatası 1) | yüksek |
| C-05 | Adres alanında yazarken öneri yok; arama yalnızca "Adres ara" ile çalışıyor | orta |
| C-06 | `/api/stream` (SSE) Pages'te yok, index.html dönüyor | orta |
| C-07 | Harita sürüklenince takip duruyor ama düğme "✓ Takip ediliyor" olarak kalıyor | orta |
| C-09 | Klavyeyle gezinmede odak arama kutusu ve profil düğmesini atlıyor, ekran dışındaki öğelere gidiyor | orta |
| C-13 | Marmaray rotasında toplam ücret ve çıkış iadesi hesaplanamıyor | orta |
| C-15 | Dar görünümde alt menü etiketleri kesiliyor ve üst üste geliyor | orta |
| C-08 | Metro API'sine önce doğrudan gidiliyor, CORS hatası oluşuyor | düşük |
| C-10 | Adres sonuçlarında Tekirdağ (Kapaklı) adresi ve yinelenen satırlar çıkıyor | düşük |
| C-11 | Harita aramasında yinelenen "Üsküdar · Bölge" satırları | düşük |
| C-12 | Masaüstünde (1280x800) yer modalı ekranın altına yapışıyor; EN yer tutucu metni kesiliyor | düşük |
| C-14 | İngilizce harita aramasında yer türü Türkçe kalıyor | düşük |
| C-16 | İngilizce rota kartında “1 transfers” yazıyor | düşük |

---

## Kullanıcının bildirdiği hatalar ve kök nedenleri

### C-01 — Canlı otobüs izleme çalışmıyor (kullanıcı hatası 3) · kritik
- **Adımlar:** Otobüs sekmesi → "34" yaz → 34'ü aç.
- **Beklenen:** Araçlar ve izleme düğmesi görünsün. Veri alınamıyorsa "canlı veri alınamıyor" uyarısı çıksın.
- **Gerçekleşen:** "0 araç seferde · Canlı araç yok". Hiç araç olmadığı için "Haritada takip et" düğmesine ulaşılamıyor. Kullanıcıya özellik kaybolmuş gibi görünüyor.
- **Ortam:** web, Chromium ve WebKit, tema A, TR. Android'de de aynı proxy kullanılıyor.
- **Kanıt:** `kanit/s-bus-hat-34-chromium.png`. Ağ: `POST /api/proxy` (GetHatOtoKonum_json) → `503 {"error":"Provider iett circuit open"}`. IETT'ye doğrudan istek de `503 Http/1.1 Service Unavailable` döndü (curl, 00:30 TSİ).
- **Kök neden:**
  1. `src/core/api.js:167-184`: `iett.konum` her hatayı `catch { return []; }` ile yutuyor. Kesinti ile "araç yok" durumu ayırt edilemiyor; `busView.js:243` de `eta.noLiveVehicle` gösteriyor.
  2. `server/apiGateway.js:76-83`: 4 hatadan sonra devre 20 sn açılıyor. Yarı açık durumda `failures` sıfırlanmadığı için tek bir hata devreyi yeniden açıyor. Sağlayıcı dalgalı çalıştığında devre neredeyse hep açık kalıyor.
  3. Önbellekte eski konum bulunmuyor (`proxyCore.js:89-102`, `hit` yok), bu yüzden STALE-FAILOVER devreye girmiyor.
- **Önerilen düzeltme:** `konum` hata durumunda boş dizi yerine `{error}` ya da istisna döndürsün. Hat sayfasında "Canlı konum servisi şu an yanıt vermiyor" bandı ve tarife bazlı tahmin gösterilsin. Yarı açık durumda tek deneme izni ve kademeli bekleme (backoff) uygulansın. Konum yanıtları kısa bir stale-TTL (ör. 2 dk) ile saklansın.
- Not: Mock veriyle (Playwright route) araçlar beslendiğinde izleme ekranı açılıyor ve "✓ Takip ediliyor" görünüyor (`kanit/c4-hat34-mock-chromium.png`). Yani özellik kodda duruyor; asıl sorun veri ve hata gösterimi.

### C-02 — İzleme modunda diğer duraklar ve kümeler gizlenmiyor (kullanıcı hatası 4) · yüksek
- **Adımlar:** (Araç konumları mock'lanarak) 34 → araca dokun → takip açık → paneli küçült → uzaklaş.
- **Beklenen:** Yalnızca 34 güzergahı, araç ve 34 durakları görünsün.
- **Gerçekleşen:** Tüm İstanbul durak kümeleri (mavi sayılı daireler) kalıyor. Bir küme ("19") araç işaretinin üstüne biniyor.
- **Ortam:** web, Chromium, tema A açık, TR.
- **Kanıt:** `kanit/c4-izleme-modu-zoomout-chromium.png`, `kanit/c4-izleme-modu-chromium.png`
- **Kök neden:** `src/map/mapController.js:304-319` `setIstanbulStops` küme kaynağını bir kez kuruyor. `src/map/transitMap.js:437-520` (`setStopClusterData`/`syncStopClusterLayer`) katmanları gizlemek için hiçbir API sunmuyor (`visibility` yok). `haritaTemizle` (`mapController.js:281-292`) yalnızca Leaflet benzeri katmanları temizliyor, küme katmanlarına dokunmuyor. `viewEvents.js:92-98` ve `navigation.js:51` takibi açarken harita modunu değiştirmiyor.
- **Önerilen düzeltme:** `transitMap`'e `setStopClustersVisible(bool)` ekleyin. Cluster, count ve point katmanlarının `layout.visibility` değerini değiştirsin. `p.tur === "arac"` (ve `hat`) sayfasına girerken gizleyin, çıkarken geri açın. Aynı modda `filoKatmani`, İSPARK ve keşif katmanlarını da kapatın.

### C-03 — Adres aramasında yalnızca tek, yazılanla aynı sonuç (kullanıcı hatası 2) · yüksek
- **Adımlar:** Yakınımda → "Ev · Adres ekle" → "Merkez Mahallesi Yunus Emre Caddesi 9/1" → "Adres ara".
- **Beklenen:** Birden fazla aday listelensin, seçilen adayın adresi forma yazılsın.
- **Gerçekleşen:** 1 sonuç geliyor ("Yunus Emre Caddesi · Merkez Mahallesi, Çekmeköy"). Seçince alan yine kullanıcının yazdığı metin oluyor ("…9/1"). "Şişli Halaskargazi Caddesi 120"de de 7 sonucun hepsi `approximate`; hangisi seçilirse seçilsin alan "Şişli Halaskargazi Caddesi 120" olarak kalıyor.
- **Ortam:** web, Chromium, TR. Klavye ve yapıştırmada aynı.
- **Kanıt:** `kanit/c-adres-1-klavye-chromium-tr.png`, `kanit/c-adres-3-klavye-chromium-tr.png`. Geocode sorguları: `"…9/1"`, ardından `"Merkez Mahallesi Yunus Emre Caddesi"`.
- **Kök neden:**
  - `src/core/addressSearch.js:9`: yalnız `type === "ADDRESS"` satırları alınıyor. Transitous ilk 10 sonucun çoğunu STOP/PLACE olarak döndürüyor (bu sorguda 10'un 2'si ADDRESS, biri Ankara'da).
  - `addressSearch.js:36`: dedup ve `slice(0,7)` sonrasında tek satır kalıyor.
  - `src/views/placesPanel.js:205`: `address.value = hit.approximate ? query.trim() : hit.address` yaklaşık sonuçta kullanıcının metnini geri yazıyor. Bu yüzden "sonuç yazdığımın aynısı" algısı oluşuyor.
  - `src/core/api.js:680-689`: `geocode` sonuç türü veya sayı sınırı istemiyor (`type`/`limit` parametresi yok).
- **Önerilen düzeltme:** STREET/PLACE (mahalle) satırlarını da aday olarak gösterin. Sokak düzeyindeki adaylar için kullanıcının kapı numarasını aday adına ekleyin ("Yunus Emre Caddesi 9/1, Merkez Mah., Çekmeköy") ve yaklaşık olduğunu etiketle belirtin. Geocoder'a İstanbul bbox/limit verin ya da birden çok sorgu (mahalle+cadde, yalnız cadde) yapıp sonuçları birleştirin.

### C-04 — Türkçe karakterli aramalar "çalışmıyor" (kullanıcı hatası 1) · yüksek
- **Adımlar:** Ev adresi formunda "Bağdat Caddesi" ya da "Kadıköy" yazıp "Adres ara"ya basın.
- **Beklenen:** İstanbul'daki Bağdat Caddesi ve Kadıköy önerilsin.
- **Gerçekleşen:** 0 sonuç ("Adres bulunamadı").
- **Yeniden üretme sonucu:** Türkçe karakterler web'de girilebiliyor. Chromium'da `keyboard.type` ve yapıştırma (`insertText`) ile "Şişli…", "Üsküdar İcadiye Bağlarbaşı…" ve "çğıİöşü ÇĞIÖŞÜ" alana birebir yazıldı (`typedOk: true`). Geocode isteği doğru UTF-8 ile gidiyor; "Sisli" ile "Şişli" aynı sonucu veriyor. Android'de Gboard ile gerçek yazım adb ile test edilemedi (`input text` ASCII dışını desteklemiyor). Uygulamada karakter engelleyen bir `pattern`/keydown yok (`placesPanel.js:120`, `a11y.js:86-106` incelendi). CapacitorHttp çift URL kodlama hipotezi de elendi: parametresiz URL'de `HttpRequestHandler.setUrlParams` erken dönüyor.
- **Kök neden (algılanan hata):** Türkçe yer adlarıyla yapılan sorgularda geocoder çoğunlukla STOP/PLACE döndürüyor ("BAĞDAT CADDESİ 3" durağı vb., çoğu Kocaeli/Sakarya'da). `addressSearch.js:9` bunları atıyor ve sonuç 0 kalıyor. Kullanıcı bunu "Türkçe karakterle arama çalışmıyor" diye yorumluyor. `api.js:688` bbox'ı (27.9–29.95 boylam) ayrıca Tekirdağ'ı da içeriyor.
- **Önerilen düzeltme:** C-03 ile aynı (STOP/PLACE/STREET adaylarını dahil edin, İstanbul'a sınırlayın). Ek olarak 0 sonuçta "Haritadan seç"e yönlendiren belirgin bir düğme gösterin. Android'de Gboard ile elle doğrulama yapın (bkz. "Test edilemeyenler").

---

## Diğer bulgular

### C-05 — Adres alanında yazarken öneri yok · orta
- **Adımlar:** Adres alanına 3+ karakter yazın ve bekleyin.
- **Beklenen:** Yazarken öneri listesi çıksın.
- **Gerçekleşen:** 1,5 sn sonra 0 öneri. `placesPanel.js:179-182` her `input`'ta sonuçları siliyor. Arama yalnız Enter veya "Adres ara" ile tetikleniyor (`placesPanel.js:213-218`).
- **Ortam ve kanıt:** Canlı Chromium TR, canlı WebKit A/karanlık/EN ve yerel Chromium B/açık/EN. `kanit/c-live-webkit-a-address-1.png` elle çalıştırılan arama sonucunu gösteriyor. Tuşla yazım ve yapıştırma benzetiminde, arama düğmesine basana dek altı denemenin her birinde 0 öneri ve geocoder isteği yok.
- **Önerilen düzeltme:** 350 ms debounce ile `lookup()` çağrısı yapın ve `searchId` ile yarış durumlarını koruyun.

### C-06 — `/api/stream` SSE Pages'te yok · orta
- **Gerçekleşen:** `GET /api/stream?` → 200 `text/html` (SPA fallback). Konsolda "EventSource's response has a MIME type ("text/html")…" hatası çıkıyor ve canlı akış hiç kurulmuyor.
- **Kök neden:** `functions/api/` altında yalnız `proxy.js` ve `[[accountPath]].js` var. SSE `server/sseHub.js` (yerel Node) için yazılmış.
- **Ortam ve kanıt:** Canlı ve yerel Pages, Chromium/WebKit. WebKit konsolu aynı MIME hatasını iki ortamda da kaydetti. Kullanıcı ekranında SSE bağlantı durumu gösterilmiyor.
- **Önerilen düzeltme:** Pages ortamında SSE'yi devre dışı bırakıp yoklamaya (polling) düşün ya da bir `functions/api/stream.js` ekleyin. En azından 404 JSON döndürün ki istemci tekrar denemesin.

### C-07 — Takip durduğu halde düğme "Takip ediliyor" gösteriyor · orta
- **Adımlar:** Araç sayfası (takip açık) → haritayı sürükleyin.
- **Beklenen:** Haritayı manuel gezdikten sonra takip düğmesi geçerli durumu göstermeli.
- **Ortam ve kanıt:** Chromium A/açık/TR, taklit edilen araç yanıtı. `kanit/c4-izleme-modu-chromium.png` takip düğmesini gösteriyor. Ağ hatası gerekmiyor.
- **Gerçekleşen:** `mapController.js:266-268` `dragstart` olayında `takipArac = null` yapıyor ama panel yeniden çizilmiyor. Düğme `aria-pressed="true"` ve "✓ Takip ediliyor" olarak kalıyor (betik çıktısı: "after drag aria-pressed: true"). Aynı şekilde `mapController.js:727-731` işaret yoksa takibi sessizce kapatıyor.
- **Önerilen düzeltme:** Takip durumu değişince bir olay yayınlayın ve düğmeyi güncelleyin; ya da sürüklemeyle takibi kapatmak yerine "Takibe dön" düğmesi gösterin.

### C-08 — Metro API'sine doğrudan CORS isteği · düşük
- **Adımlar ve beklenen:** Canlı uygulamayı temiz bir tarayıcı bağlamında açın. Hat ve istasyon istekleri tarayıcının izin verdiği yoldan yüklenmeli.
- **Ortam ve kanıt:** Canlı Chromium/WebKit. `api.ibb.gov.tr/MetroIstanbul/.../GetLines|GetStations` doğrudan çağrısı CORS ile bloklanıyor. Sonraki proxy isteği deneniyor.
- **Olası kök neden:** `src/core/bridge.js:50–56,140–144` Metro sağlayıcısını doğrudan erişim listesine alıyor.
- **Önerilen düzeltme:** Bu hostu doğrudan CORS listesinden çıkarıp proxy'ye yönlendirin.

### C-09 — Klavye odak sırası · orta
- **Adımlar:** 390x844, sayfaya tıklayıp art arda Tab'a basın.
- **Gerçekleşen:** Odak sırası harita atıf `summary` → OSM bağlantıları → harita düğmeleri → panel. `#homeSearchInput` ve `#homeProfile` 25 Tab içinde hiç odaklanmadı. "Çarşı", "Kadıköy Çarşı" ve "Filoyu Göster" odak aldığında ekran dışında kalıyor (y > 844, `vis=false`), görünür alana kaydırılmıyor. Ayrıca favori hat satırları 22 px yüksekliğinde; 24 px'lik minimum dokunma hedefinin altında.
- **Kanıt:** `kanit/c-a11y-odak-chromium.png`, multi.mjs çıktısı.
- **Önerilen düzeltme:** DOM sırasını görsel sırayla eşleyin (başlık → panel → sekmeler → harita). Odaklanan öğede `scrollIntoView({block:"nearest"})` çağırın. Satır yüksekliğini en az 44 px yapın.

### C-10 — Adres sonuçlarında il dışı ve yinelenen adaylar · düşük
- "İstiklal Caddesi 10" → "Atatürk Mahallesi, Kapaklı, Tekirdağ" listeleniyor. "Halaskargazi Caddesi · Selimpaşa, Silivri" iki kez çıkıyor (dedup yalnız koordinata göre yapılıyor: `addressSearch.js:25-28`).
- **Önerilen düzeltme:** İl adı (adminLevel 4 = İstanbul) filtresi uygulayın; dedup'ı ad+alan üzerinden yapın.

### C-11 — Harita aramasında yinelenen bölge satırları · düşük
- "Üsküdar", "Kadıköy", "Mecidiyeköy" ve "Beşiktaş" aramalarında "· Bölge · Yer" satırı 2–3 kez çıkıyor (`stopDiscovery.js:798-` geocoder PLACE sonuçları birleştirilmiyor). Bunun dışında Uskudar/uskudar/Üsküdar, Kadikoy, "Üsküdr" (yanlış yazım) ve boş sonuç ("qwxzv" → "Eşleşen semt veya durak bulunamadı.") doğru davranıyor.
- **Kanıt:** `kanit/c-arama-Uskudar-chromium.png`, `kanit/c-arama-Üsküdr-chromium.png`, `kanit/c-arama-qwxzv-chromium.png`

### C-12 — Masaüstü ve EN düzen kusurları · düşük
- 1280x800'de Ayarlar → Kayıtlı yerler → Ev adımlarında modal ekranın altına yapışık bir alt sayfa olarak açılıyor, alt kenar ve köşeler kesik görünüyor (`kanit/c-masaustu-1280-ev-modal.png`). Masaüstünde ortalanmış bir diyalog beklenir.
- EN + karanlık modda arama yer tutucusu "Search district, neighborhood o" olarak kesiliyor (`kanit/c-mobil-en-dark-ana.png`).
- **Ortam ve kök neden:** Canlı Chromium. `src/styles/layout.css:454–471` modalı aşağı hizalıyor. `src/styles/appearance.css:795–814` masaüstü için durak ve ayar modalına ayrı düzen veriyor; kayıtlı yer modalı genel düzeni kullanıyor. Arama alanı profil ve ikonlarla aynı satırda küçülüyor (`src/styles/appearance.css:80–121`). Ağ hatası gözlenmedi.
- **Önerilen düzeltme:** Yer modalına masaüstü hizalaması ekleyin. İngilizce yer tutucusunu dar ekrana uygun kısaltın ve tam erişilebilir adı koruyun.

### C-13 — Marmaray rotasında toplam ücret ve çıkış iadesi hesaplanamıyor · orta

- **Adımlar:** Rota Planlayıcı'da Bakırköy Marmaray ve Bostancı Marmaray'ı başlangıç ve varış olarak seçin. 30 Kasım 2026, 12.00 için rota bulun ve doğrudan Marmaray sonucunu açın.
- **Beklenen:** Kart türüne ve durak sayısına göre toplam ücret, ilk çekim ve çıkışta alınacak iade görülebilsin.
- **Gerçekleşen:** Yerelde iki motorda 12.00–12.48, aktarmasız Marmaray rotası bulundu. Kartta “Toplam eksik · Toplam ücret doğrulanmadı” veya İngilizce karşılığı gösterildi. Kesin tutar ve iade hesaplanmadı.
- **Ortam:** 390×844, yerel Chromium A/açık/TR ve WebKit B/karanlık/EN. Canlı WebKit A/karanlık/EN de kontrol edildi.
- **Kanıt:** `kanit/c-live-webkit-a-marmaray.png`. Yerel Chromium kart metni “48 dk · 12:00 → 12:48 · aktarmasız · Toplam eksik”. Bu bulgu için rota isteğinde bir ağ hatası gözlenmedi.
- **Kök neden:** `src/core/fareData.js:222–239` Marmaray tarifesini doğrulanmamış ve ücret kademelerini boş tanımlıyor. Dosyadaki kaynak notu, TCDD doğrulamasının 302/oturum çerezi ve zaman aşımı nedeniyle tamamlanmadığını kaydediyor. `src/core/fareEngine.js:185–205` bu durumda TL tutarı üretmiyor. `src/views/routeView.js:160–165` eksik toplamı kullanıcıya bildiriyor.
- **Önerilen düzeltme:** Birincil kaynaktan doğrulanmış, geçerlilik tarihli Marmaray kademelerini tarife verisine ekleyin. Net ücret ve çıkış iadesini kart türü ve durak sayısıyla doğrulayın. Belirsiz tarife için mevcut uyarıyı koruyun.

### C-14 — İngilizce harita aramasında yer türü Türkçe kalıyor · düşük

- **Adımlar:** Ayarlar'dan English seçin. Yakınımda ekranındaki arama kutusuna “İcadiye” yazın. Bölge sonuçlarını okuyun.
- **Beklenen:** Yer türü İngilizce gösterilsin.
- **Gerçekleşen:** Beş satır “İcadiye · Area” başlığının altında “Yer” gösteriyor. Durak satırları “Stop” olarak çevrilmiş.
- **Ortam:** 390×844, canlı WebKit A/karanlık/EN ve yerel WebKit B/karanlık/EN.
- **Kanıt:** `kanit/c-live-webkit-a-search-icadiye.png`. İstek başarısızlığı gerekmiyor; sonuçlar yüklenip görüntüleniyor.
- **Kök neden:** `src/core/api.js:669–675` geocoder satırına sabit “Durak”, “Adres” veya “Yer” metni atıyor. `src/core/stopDiscovery.js:814` dolu `place.alt` değerini doğrudan kullanıyor.
- **Önerilen düzeltme:** API eşlemesinden yer türü kodunu taşıyın ve görüntüleme sırasında aktif dildeki çeviri anahtarını kullanın.

### C-15 — Dar görünümde alt menü etiketleri kesiliyor ve üst üste geliyor · orta

- **Adımlar:** Chromium'da 390×844 görünümden %200 yeniden akışı temsil eden 195×422 CSS görünümüne geçin. Türkçe Yakınımda ekranındaki alt menüyü ve arama kutusunu inceleyin. Daha büyük metin için kök yazı boyutunu ayrıca 32 px yapıp tekrarlayın.
- **Beklenen:** Menü etiketleri okunabilsin ve arama için kullanılabilir genişlik kalsın.
- **Gerçekleşen:** Standart yazıyla “Yakınımda” etiketi x = −10 px'de başlıyor ve “Rota” etiketiyle yaklaşık 5 px çakışıyor. Arama alanı 49 px'ye iniyor. 32 px ile sorgu ve arama geri bildirimi daha da zor okunuyor.
- **Ortam:** 195×422, yerel Chromium A/açık/TR. Küçültülmüş CSS görünümü kullanıldı. Mobil Chromium görsel yakınlaştırması CDP ile ayrı olarak %200 doğrulandı. İşletim sistemi metin ölçeklendirmesi kullanılmadı.
- **Kanıt:** `kanit/c-local-chromium-a-reflow-only.png`, `kanit/c-local-chromium-a-reflow.png`. Ölçümler DOM sınırlarından alındı. Ağ hatası gerekmiyor.
- **Kök neden:** `src/styles/layout.css:389–421` sabit alt menüde daima altı eşit sütun ve satıra sığacak şekilde değişmeyen düğme yerleşimi kullanıyor. `src/styles/appearance.css:80–121` arama satırındaki ikonlar arasında metin alanının sıfıra kadar küçülmesine izin veriyor.
- **Önerilen düzeltme:** Dar ekranlarda menüyü iki satıra veya etiketleri erişilebilir adlarla desteklenen bir kompakt düzene alın. Arama alanına kullanılabilir bir minimum genişlik tanıyın.

### C-16 — İngilizce rota kartında “1 transfers” yazıyor · düşük

- **Adımlar:** Dili English yapın. Beylikdüzü–Kartal rotasını gündüz için hesaplayın ve tek aktarmalı öneriye bakın.
- **Beklenen:** “1 transfer”.
- **Gerçekleşen:** “1 transfers”.
- **Ortam:** 390×844, canlı WebKit A/karanlık/EN.
- **Kanıt:** `kanit/c-live-webkit-a-cross.png`. Rota görüntüleniyor; bu metin için ağ hatası yok.
- **Kök neden:** `src/i18n/index.js:1082` sayıdan bağımsız çoğul metin kullanıyor. `src/views/routeView.js:1131` aynı anahtara tüm pozitif aktarma sayılarını gönderiyor.
- **Önerilen düzeltme:** İngilizce için tekil ve çoğul çeviri kalıpları kullanın.

## Senaryo kapsamı

| # | Doğrulanan kullanıcı akışı | Sonuç ve kanıt |
|---|---|---|
| 1 | İlk açılış, A/B seçimi, konum izni verme ve reddetme, iPhone UA ile iOS kurulum ipucu | İki motor, konum için `kanit/c-s1-izin-*-chromium.png` ve `kanit/c-s1-izin-*-webkit.png`, ipucu için `kanit/s1-ilk-acilis-webkit.png` |
| 2 | Kayıt, aynı e-posta, kısa ve yanlış şifre, giriş, çıkış, hız sınırı, süre dolumu | Kayıt ve ikinci kayıt 202, yanlış şifre 401, çıkıştan sonra oturum 401. Yerel D1'de 9. e-posta ve 31. IP denemesi 429, `Retry-After` mevcut. Yeni oturum yaklaşık 2.592.000 saniye. D1'de bitiş tarihi geçmişe alındığında `GET /api/account` 401 |
| 3 | Ev adresi alanında üç verilen adres, klavye ve yapıştırma benzetimi | Canlı WebKit A/karanlık/EN ve yerel Chromium B/açık/EN'de kendiliğinden öneri 0/0/0, elle aramada 1/7/6. Girilen Türkçe karakterler korundu. İlk iki sorguda ilk yaklaşık aday seçilince özgün metin geri geldi. `kanit/c-live-webkit-a-address-0.png`–`address-2.png`, C-03–C-05 |
| 4 | İş, Okul, iki “Annem” kaydı, sıralama, adres düzenleme, pin sürükleme, silme | Yerel Chromium ve WebKit. Aynı adlı farklı adresler ayrı kaldı. Okul yukarı taşındı, pinin enlemi 40.9914900'dan 40.9912956'ya değişti, ikinci “Annem” silindi. `kanit/c-local-chromium-a-pin.png`, `kanit/c-local-webkit-b-pin.png` |
| 5 | Hesapta ve cihazda farklı Ev kaydıyla giriş, çakışma seçimi, misafir yerlerinin birleştirilmesi | Canlı Chromium ve yerelde iki motor. Cihazdaki Ev seçildi, diğer kayıtlar hesap listesine geçti. `kanit/c-s5-cakisma-chromium.png`, `kanit/c-local-webkit-b-merge.png` |
| 6 | Kayıtlı yerden rota, başlangıç ve varış takası, Beylikdüzü–Kartal, Kadıköy–Karaköy vapuru ve Bakırköy–Bostancı Marmaray, ücret kontrolü | Canlı WebKit ve yerel Chromium. Vapur 46 dk, uygulamanın hesapladığı tam ücret 65,21 ₺. Beylikdüzü–Kartal 133 dk, bir aktarma, 58,00 ₺ doğrulanmış kısım ve eksik Marmaray ücreti. `kanit/c-live-webkit-a-cross.png`, `kanit/c-live-webkit-a-ferry.png`, `kanit/c-live-webkit-a-marmaray.png` |
| 7 | İlçe, mahalle, semt ve durak araması, Üsküdar/Uskudar, yanlış yazım ve boş sonuç | Chromium ve WebKit, canlı ve yerel. “İcadiye” ve diğer bilinen adlar bulundu. “Üsküdr” yaklaşık adaylara, “qwxzv” boş sonuç durumuna gitti. C-11, C-14 |
| 8 | A/B, açık/karanlık, TR/EN, sürüm, JSON dışa aktarma, silme | Ekranda 1.4. Yerel WebKit JSON indirmesi `istanbul-ulasim-account.json`, silme 204, sonrasında giriş 401. Canlı ilk oturumda da silme 204 ve sonrasında giriş 401. `kanit/c-local-webkit-b-settings.png`, `kanit/c-s8-hesap-sil-onay-chromium.png` |
| 9 | Tab ve odak, arama/profil/diyalog erişilebilir adları, temel kontrast, dar görünüm ve büyük yazı | C-09, C-15. Diyalog `aria-labelledby="modalBaslik"`, arama `role="combobox"`. Opak kart üzerinde birincil/ikincil metin kontrastı A açık 16,21/6,10, A karanlık 13,89/7,87, B açık 12,74/6,17, B karanlık 11,39/8,14 |
| 10 | Masaüstü 1280×800 ve tablet 820×1180, panel, harita ve yer modalı | Canlı Chromium/WebKit ve yerel Chromium. Yerel masaüstü panel genişliği 400 px. İki ölçüde de Ev formu açıldı. C-12. `kanit/c-local-chromium-a-layout-1280.png`, `kanit/c-local-chromium-a-layout-820.png` |

## Kapsam sınırları

- A/açık/TR, A/karanlık/EN, B/açık/EN ve B/karanlık/EN çalıştırıldı. Tablodaki koşullar senaryolar arasında dağıtıldı. Her senaryo için tüm motor × ortam × dil × görünüm kombinasyonları doğrulanmadı.
- Gerçek araç konumuyla uçtan uca takip, ilk turdaki canlı servis hatası nedeniyle doğrulanamadı. C-02 ve C-07, tarayıcıda taklit edilen araç yanıtıyla yeniden üretildi. C-01'in servis durumu gözlem anına aittir.
- Android 1.4 (versionCode 5) açık uygulama paketinden ve WebView hiyerarşisinden doğrulandı. Gboard ile gerçek Türkçe yazım doğrulanmadı. Cihazda kurulum, veri silme veya scrcpy etkileşimi yapılmadı.
- Erişilebilirlikte ekran okuyucu etiketleri DOM üzerinden incelendi. Chromium erişilebilirlik ağacı aramayı “Semt, mahalle veya durak ara” adlı combobox ve profili “Giriş / Kayıt” adlı düğme olarak gösterdi. Mobil Chromium görsel yakınlaştırmasında `visualViewport.scale=2`, 195×422 ölçüldü (`kanit/c-local-chromium-a-zoom-200.png`). VoiceOver/TalkBack sesli akışı ve masaüstü tarayıcısının yerleşim yakınlaştırması doğrulanmadı.
- Önceki canlı hesap için silme ve sonrasında 401 gözlendi. Üretim D1'i sorgulanmadığından IP tabanlı sayaç satırı hakkında doğrulama yapılamadı. Hız sınırı ve süre dolumu denemeleri yalnız ayrı yerel D1'de yapıldı. Temizlikten sonra `users`, `sessions`, `places` ve `auth_limits` tablolarının her birinde 0 satır doğrulandı.
