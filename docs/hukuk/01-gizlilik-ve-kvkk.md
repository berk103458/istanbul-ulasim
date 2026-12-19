# BeMu İstanbul Ulaşım Gizlilik Politikası ve KVKK Aydınlatma Metni

Bu dosya sitedeki hukuk sayfasının kaynağıdır; `npm run build:legal` ile HTML üretilir.

---

# TÜRKÇE METİN

## Gizlilik Politikası ve Kişisel Verilerin Korunması Aydınlatma Metni
Yürürlük: 19 Aralık 2026

### 1. Veri sorumlusu
Berk (“biz”), Çekmeköy/İstanbul. İletişim: info@bemustudio.com.
Bu metin istanbululasim.org sitesini, PWA'yı ve BeMu İstanbul Ulaşım mobil uygulamasını kapsar.

Uygulamayı kullanmak için hesap gerekmez. Şu anda reklam göstermiyoruz, reklam kimliği toplamıyoruz, analitik ya da izleme aracı kullanmıyoruz. İleride reklam eklenirse bu metin önceden güncellenir ve gereken izinler ayrıca istenir. Uygulama hatalarını gidermek için kendi sunucu ucumuza sınırlı teknik hata kaydı gönderilir (§2.9).

### 2. Hangi veriler, ne için

**2.1 Konum (izne bağlı).** İzin verirseniz hassas ya da yaklaşık konumunuz; yakındaki durakları göstermek, rota çıkarmak, adres aramasında yakın sonuçları öne almak ve yolculuk takibinde inişi haber vermek için kullanılır. Konum geçmişinizi sunucularımızda saklamayız. İzin vermezseniz uygulama çalışır; başlangıç noktasını elle seçersiniz. İzni cihaz ayarlarından istediğiniz zaman geri alabilirsiniz.

**2.2 Yolculuk takibi (Android).** Takibi siz başlattığınızda uygulama, bildirim görünür durumdayken ekran kapalıyken de konumunuzu kullanır. Takip hesabı cihazınızda yapılır. Yürüyüş tarifi için başlangıç (çoğu kez o anki konumunuz) ve varış koordinatı Transitous servisine gönderilir; yoldan saparsanız yeni konumunuzla tarif yeniden istenir. Takibi durdurduğunuzda konum kullanımı sona erer.

Yürürken konumu akıcı göstermek için cihazın ivme ölçerinden adım algılanır; ekran kapalıyken bu yalnız yolculuk takibinde yapılır. Sensör verisi cihazınızdan çıkmaz, saklanmaz ve sağlık amacıyla kullanılmaz.

Yolculuk bildirimi durak, hat ve kalan mesafeyi kilit ekranında gösterir; telefonunuzu gören kişiler okuyabilir. Son varış noktanızın ve ara durağınızın adı kilit ekranında yazılmaz. Bildirimi telefonun bildirim ayarlarından gizleyebilirsiniz.

**2.3 Arama ve rota sorguları.** Yazdığınız adres/yer metni ile başlangıç, varış ve yakınlık koordinatları, sonuç üretmek için Transitous servisine gönderilir (bkz. §3).

**2.4 Cihazınızda saklananlar.** Favoriler, kayıtlı yerler (ev, iş, özel: ad, adres, koordinat), son aramalar, son durak, tema, dil ve diğer tercihler ile çevrimdışı kullanım için önbellek (baktığınız harita parçaları ve sefer saatleri dahil); tarayıcınızın ya da uygulamanın yerel deposunda tutulur. Bunlar bize gönderilmez. Tarayıcı/uygulama verisini temizleyerek silebilirsiniz. Cihaz yedekleme açıksa (ör. Android yedekleme, iCloud) bu veriler yedeğe dahil olabilir. “Favorileri indir” ile oluşturduğunuz dosya sizin kontrolünüzdedir.

**2.5 Sunucu istekleri ve günlükler.** Sefer ve konum verileri kaynak servislerden aracı sunucularımız üzerinden alınabilir. Her internet isteğinde IP adresiniz, tarayıcı/cihaz bilgisi, istek zamanı ve istenen adres teknik olarak sunucuya ulaşır. Altyapı: Cloudflare (site ve proxy) ve DEHOST (Türkiye’de kiralık sunucu). Amaç: hizmeti sunmak, güvenlik ve kötüye kullanımı önlemek. Saklama: Cloudflare kayıtları Cloudflare'in saklama sürelerine tabidir; kendi sunucumuzda erişim günlüğü tutulmaz.

**2.6 Eski hesaplar.** Hesap özelliği kaldırılmıştır; yeni kayıt alınmaz. Daha önce hesap açtıysanız e-posta adresiniz, parolanızın geri döndürülemez özeti ve kaydettiğiniz yerler veritabanımızda (Cloudflare D1) kalmış olabilir. Silinmesini info@bemustudio.com adresinden isteyebilirsiniz.

**2.7 Bildirimler.** Bildirim izni verirseniz uyarılar (çıkış ve iniş hatırlatmaları dahil) cihazınızda üretilir; bildirim için sunucuya cihaz kimliği kaydetmeyiz. Android uygulamasında favori hatlarınız için arıza bildirimi açıksa, uygulama kapalıyken de yaklaşık yarım saatte bir İETT ve Metro İstanbul'un herkese açık duyuru listesi indirilir; hangi hatları izlediğiniz gönderilmez, süzme cihazınızda yapılır. Bunu Ayarlar > Bildirimler'den kapatabilirsiniz.

**2.8 Bize yazdığınızda** e-posta adresiniz ve mesajınız yalnız başvurunuzu yanıtlamak için işlenir.

**2.9 Teknik hata kayıtları.** Sitede ya da uygulamada beklenmeyen bir yazılım hatası olursa, hatayı bulup gidermek için şu bilgiler otomatik olarak sunucumuza gönderilir ve Cloudflare'deki veritabanımızda (D1) saklanır: hatanın türü, adı ve mesajı, hatanın oluştuğu dosya, satır ve çağrı yığını, uygulama sürümü, platform (web ya da mobil uygulama), gün ve tekrar sayısı. Bu kayıtlara IP adresinizi, tarayıcı/cihaz bilginizi ya da bir kullanıcı kimliğini yazmıyoruz. Gönderimden önce adreslerdeki sorgu parametreleri ve koordinata benzeyen sayılar mümkün olduğunca maskelenir; yine de hata metninde istemeden bir bilgi kalabilir. Kayıtlar 30 gün saklanır ve sonra silinir; veritabanı sağlayıcısının otomatik yedeklerinde en çok 30 gün daha kalabilir.

**2.10 Çerezler ve yerel depolama.** Şu anda reklam, analitik ya da izleme çerezi kullanmıyoruz. Tercihleriniz, favorileriniz ve çevrimdışı kullanım için önbellek çerezle değil, tarayıcınızın ya da uygulamanın yerel deposunda ve hizmet çalışanı (service worker) önbelleğinde tutulur (§2.4); bunlar bize gönderilmez ve tarayıcı/uygulama verisini temizleyerek silinebilir. Barındırma sağlayıcımız Cloudflare, güvenlik ve kötüye kullanımı önleme amacıyla kesinlikle gerekli teknik çerezler yerleştirebilir.

### 3. Üçüncü taraf servisler
Aşağıdaki servislere cihazınız doğrudan ya da aracı sunucumuz üzerinden bağlanır. Doğrudan bağlantıda servis IP adresinizi görür. Her biri kendi koşullarına göre veri işler.

| Servis | Ne gider | Ne için |
|---|---|---|
| Cloudflare | IP, istek bilgileri, teknik hata kayıtları (§2.9) | Site barındırma, proxy, güvenlik, hata kayıtlarının saklanması |
| Transitous (transitous.org) | Arama metni, koordinatlar, IP, tarayıcı bilgisi. Kendi politikasına göre günlükler en çok 2 gün tutulur | Adres arama, rota, durak saatleri |
| OpenFreeMap | IP, görüntülenen harita bölgesi | Harita karoları |
| Open-Meteo | Yaklaşık 1 km'ye yuvarlanmış koordinat, IP. Kendi koşullarına göre ücretsiz API günlükleri 90 gün sonra silinir | Hava durumu (yalnız hava temasını açarsanız) |
| RainViewer | IP, görüntülenen bölgenin radar karosu | Yağış radarı (yalnız hava temasını açarsanız) |
| İBB/İETT, Metro İstanbul, İSPARK, Şehir Hatları | Sorgulanan hat/durak bilgisi; mobil uygulamada doğrudan bağlantıda IP | Sefer, konum, otopark verisi |

Hava gözlemi (NOAA Aviation Weather Center) aracı sunucumuzdan alınır; konumunuz gönderilmez. Hava teması varsayılan olarak kapalıdır.

### 4. Toplama yöntemi ve hukuki sebep (KVKK m.5 · GDPR m.6)
Veriler, uygulamayı kullanmanızla elektronik ortamda otomatik yollarla toplanır.

| İşleme | Hukuki sebep |
|---|---|
| Konum, arama ve rota sorguları | İstediğiniz hizmetin sunulması (KVKK m.5/2-c; GDPR m.6/1-b) |
| Teknik günlükler, güvenlik | Meşru menfaat (KVKK m.5/2-f; GDPR m.6/1-f) |
| Teknik hata kayıtları (§2.9) | Meşru menfaat: hataları gidermek ve hizmeti çalışır tutmak (KVKK m.5/2-f; GDPR m.6/1-f). Bu işlemeye itiraz edebilirsiniz |
| Eski hesap verileri | Sözleşme (m.5/2-c) ve silme/taşıma taleplerinin yerine getirilmesi |
| Başvurular | Hukuki yükümlülük (m.5/2-ç; GDPR m.6/1-c) |

Cihazdaki konum ve bildirim izni, işletim sisteminin teknik iznidir.

### 5. Aktarım ve yurt dışı
§3'teki bazı sağlayıcıların sunucuları Türkiye dışındadır; bu nedenle IP adresiniz, sorgularınız ve koordinatlarınız yurt dışında işlenebilir. Dayanak (KVKK m.9; GDPR V. bölüm): aktarım yalnızca istediğiniz hizmetin (harita, rota, hava durumu ve sefer verisi) size sunulabilmesi için zorunlu olduğu ölçüde ve sizin isteğinizle başlayan sorgularla sınırlı olarak yapılır (KVKK m.9/6; GDPR m.49/1-b). Verileriniz bu sağlayıcılara pazarlama ya da profilleme amacıyla aktarılmaz. Yetkili makamların hukuka uygun talepleri dışında verilerinizi başkasına satmaz ya da pazarlama amacıyla paylaşmayız.

### 6. Haklarınız
KVKK m.11 uyarınca; verinizin işlenip işlenmediğini öğrenme, bilgi isteme, amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme, yurt içinde/dışında aktarıldığı üçüncü kişileri bilme, düzeltme, silme/yok etme, bu işlemlerin aktarılan kişilere bildirilmesini isteme, münhasıran otomatik analiz sonucu aleyhinize çıkan sonuca itiraz etme ve kanuna aykırı işleme nedeniyle zararınızın giderilmesini isteme haklarına sahipsiniz. AB/BK'deyseniz ayrıca erişim, taşınabilirlik, kısıtlama, itiraz ve denetim makamına şikâyet haklarınız vardır.

Başvuru: info@bemustudio.com ya da yukarıdaki adres. En geç 30 gün içinde yanıtlarız. Yanıttan memnun kalmazsanız Kişisel Verileri Koruma Kurulu'na şikâyet edebilirsiniz. Cihazınızdaki veriler bizde bulunmadığı için onları uygulamadan/cihazdan siz silersiniz. Hata kayıtlarında kimlik bilgisi tutmadığımız için hangi kaydın size ait olduğunu çoğu durumda belirleyemeyiz; ek bilgi verirseniz yeniden değerlendiririz.

### 7. Çocuklar
Uygulama genel kullanıcıya yöneliktir, çocuklara özel değildir ve çocuklardan bilerek kişisel veri toplamayız.

### 8. Güvenlik ve değişiklikler
Bağlantılar HTTPS ile şifrelenir; hiçbir sistem tamamen güvenli değildir. Metin değişirse yeni sürümü bu adreste tarihiyle yayınlarız.

---

# ENGLISH VERSION

## Privacy Policy and Data Protection Notice
Effective: 19 December 2026. If the Turkish and English texts differ, the Turkish text prevails.

### 1. Controller
Berk, Çekmeköy/İstanbul. Contact: info@bemustudio.com. This policy covers istanbululasim.org, the PWA and the BeMu İstanbul Ulaşım mobile app. No account is required. We currently show no ads, collect no advertising ID and use no analytics or tracking tools. If ads are added later, this policy will be updated beforehand and any required consent will be requested separately. To fix software errors, limited technical error reports are sent to our own server endpoint (see "Error reports").

### 2. What we process and why
- **Location (with permission):** precise or approximate location, to show nearby stops, plan routes, rank address results and alert you during journey tracking. We keep no location history on our servers. The app works without it. You can withdraw permission in device settings.
- **Journey tracking (Android):** once you start it, location is used while a notification is visible, including with the screen off. Tracking is computed on your device. For walking directions, the start point (often your current position) and the destination coordinates are sent to Transitous; if you leave the path, directions are requested again from your new position. Location use stops when you stop tracking. To move your position smoothly while walking, steps are detected from the accelerometer (with the screen off only during journey tracking); sensor data never leaves the device, is not stored and is not used for health purposes. The journey notification shows the stop, line and remaining distance on the lock screen, where anyone who sees your phone can read it; the names of your final destination and of a place on the way are not shown. You can hide it in the phone's notification settings.
- **Searches and route requests:** the text you type and origin, destination and proximity coordinates are sent to Transitous.
- **On-device storage:** favourites, saved places (name, address, coordinates), recent searches, last stop, theme, language and other settings, and offline caches (including map areas and timetables you viewed). They are not sent to us. Clear browser/app data to delete them. Device backups (Android backup, iCloud) may include them. Favourite export files are under your control.
- **Server requests and logs:** schedule and vehicle data may be fetched through our relay servers. Each request technically exposes your IP address, browser/device information, time and requested URL. Infrastructure: Cloudflare and DEHOST (rented server located in Türkiye). Purpose: providing the service, security, abuse prevention. Retention: Cloudflare's own periods; no access logs are kept on our own server.
- **Former accounts:** accounts have been discontinued. If you had one, your email, a one-way password hash and saved places may remain in our database (Cloudflare D1). Ask us to delete them at info@bemustudio.com.
- **Notifications:** generated on your device (including leave and get-off reminders); we store no push identifier. If disruption alerts for favourite lines are on in the Android app, the public announcement lists of İETT and Metro İstanbul are downloaded about every half hour, also when the app is closed; the lines you follow are not sent, filtering happens on your device. You can turn this off in Settings > Notifications.
- **Emails to us:** used only to answer you.
- **Error reports:** if an unexpected software error occurs on the site or in the app, the following is sent to our server automatically and stored in our database at Cloudflare (D1) so we can find and fix it: error type, name and message, the file, line and stack trace, app version, platform (web or mobile app), day and number of occurrences. We do not write your IP address, browser/device information or any user identifier into these records. Before sending, query parameters in addresses and coordinate-like numbers are masked as far as possible; some information may still remain in an error message by accident. Records are kept for 30 days and then deleted; they may remain in the database provider's automatic backups for up to 30 more days.
- **Cookies and local storage:** we currently use no advertising, analytics or tracking cookies. Your settings, favourites and offline caches are kept in the browser's or app's local storage and service worker cache, not in cookies; they are not sent to us and are deleted when you clear browser/app data. Our hosting provider Cloudflare may set strictly necessary technical cookies for security and abuse prevention.

### 3. Third-party services
| Service | What it receives | Purpose |
|---|---|---|
| Cloudflare | IP, request data, error reports | Hosting, proxy, security, storage of error reports |
| Transitous | Search text, coordinates, IP, user agent; logs kept up to 2 days per its policy | Address search, routing, stop times |
| OpenFreeMap | IP, map area viewed | Map tiles |
| Open-Meteo | Coordinates rounded to about 1 km, IP; free-API logs deleted after 90 days per its terms | Weather (only if you turn on the weather theme) |
| RainViewer | IP, radar tile of the area | Rain radar (only with the weather theme) |
| İBB/İETT, Metro İstanbul, İSPARK, Şehir Hatları | Line/stop queried; IP when the mobile app connects directly | Transit and parking data |

Airport weather observations (NOAA Aviation Weather Center) are fetched by our relay without your location. The weather theme is off by default.

### 4. Legal bases (Turkish Law No. 6698 Art. 5; GDPR Art. 6)
Data is collected automatically by electronic means. Location and queries: performance of the service you request (Art. 6(1)(b)). Logs and security: legitimate interests (Art. 6(1)(f)). Error reports: legitimate interests in fixing errors and keeping the service working (Law Art. 5(2)(f); GDPR Art. 6(1)(f)); you may object to this processing. Former accounts: contract and handling deletion requests. Requests to us: legal obligation (Art. 6(1)(c)).

### 5. International transfers
Some providers above are outside Türkiye. Transfer basis: transfers take place only to the extent necessary to provide the service you request (maps, routing, weather and schedule data) and are limited to queries you initiate (KVKK Art. 9/6; GDPR Art. 49(1)(b)). Your data is not transferred to these providers for marketing or profiling. We do not sell your data or share it for marketing; we disclose it only to lawful requests of competent authorities or as described here.

### 6. Your rights
You may ask whether we process your data, obtain information and access, learn the purpose and recipients (in Türkiye or abroad), have it corrected, erased or destroyed and have recipients notified, object to adverse results of solely automated analysis, and claim compensation for unlawful processing. In the EU/UK you also have rights to portability, restriction, objection and to complain to a supervisory authority. Contact info@bemustudio.com; we reply within 30 days. You may complain to the Turkish Personal Data Protection Authority. Data stored only on your device is deleted by you. Because error reports carry no identifier, we usually cannot tell which record is yours; if you give us additional information we will look again.

### 7. Children
The app is for a general audience, is not directed to children and we do not knowingly collect their data.

### 8. Security and changes
Connections use HTTPS; no system is completely secure. Changes are published here with a new date.
