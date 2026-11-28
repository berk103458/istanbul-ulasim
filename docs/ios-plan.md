# Faz 8C — iOS Demo ve Dağıtım Araştırma Raporu

> **Belge türü:** Araştırma ve karar raporu (uygulama kodunda değişiklik yapılmamıştır)  
> **Tarih:** 2026-11-28  
> **Kapsam:** `İstanbul Ulaşım` (`v5.0.0`, Vite 6 SPA + PWA, Capacitor 8 Android, Cloudflare Pages: `https://istanbul-ulasim.pages.dev`)  
> **Geliştirici ortamı:** Windows (Mac erişimi belirsiz), depoda `ios/` klasörü ve `@capacitor/ios` paketi mevcut değil.

---

## 1. Yönetici Özeti ve Önerilen Yol

İstanbul Ulaşım uygulamasını **Windows geliştirme ortamından**, ek donanım ve yıllık ücret yükü olmadan iPhone kullanıcılarına demo olarak sunmanın en hızlı ve maliyet-etkin yolu **iki aşamalı stratejidir**:

1. **Hemen (Demo Fazı — Önerilen İlk Adım): Yol 1 — iOS PWA (Safari → Ana Ekrana Ekle)**
   - **Neden:** Uygulama halihazırda `https://istanbul-ulasim.pages.dev` adresinde HTTPS + Cloudflare Pages `/api/proxy` ile canlıdır; `manifest.webmanifest`, `sw.js`, `180×180` opak `apple-touch-icon.png` ve `viewport-fit=cover` / `env(safe-area-inset-*)` altyapısı büyük ölçüde hazırdır.
   - **Maliyet & Süre:** **0 USD**, yalnızca birkaç küçük PWA/iOS uyumluluk iyileştirmesiyle **0,5–1 gün** içinde iPhone demosu paylaşılabilir.
   - **Kapsam:** Canlı İETT/Metrobüs/Metro/Marmaray/Vapur/TKM/İSPARK, rota planlayıcı, favoriler, konum (ön planda), çevrimdışı raylı şema ve durak panosu eksiksiz çalışır.
   - **Sınır:** Arka planda GPS ile canlı yolculuk/iniş alarmı ve iOS Ana Ekran widget'ı PWA'da çalışmaz; bu özellikler yalnızca yerel (native) iOS uygulaması gerektirir.

2. **İkinci Aşama (Native Özellikler / Geniş Dış Test Gerektiğinde): Yol 3 + Yol 2 — Mac Olmadan Bulut Derleme + TestFlight**
   - **Neden:** Geliştiricinin Mac'i yoksa yerel derleme yerine **GitHub Actions** (depo herkese açıksa ücretsiz `macos-15` / `macos-26` koşucuları) veya **Codemagic** (ayda 500 ücretsiz Mac mini M2 dakikası) ile bulutta `.ipa` üretilip doğrudan **TestFlight**'a yüklenebilir.
   - **Maliyet & Süre:** **99 USD/yıl** (Apple Developer Program) + bulut CI (**0 USD** ücretsiz kota içinde). İlk kurulum ve TestFlight dış incelemesiyle **3–5 gün** (sadece web kabuğu); Android'e özgü 4 yerel özelliğin Swift/iOS karşılıkları yazılırsa ek **2–4 hafta**.
   - **Not:** **Ionic Appflow** yeni satışlara kapatıldığı (Şubat 2025) ve 31 Aralık 2027'de sonlandırılacağı için değerlendirmeden çıkarılmalıdır; yönetilen alternatif gerekirse Ionic'in resmi geçiş ortağı **Capawesome Cloud** ($19/ay) değerlendirilebilir.

---

## 2. Yolların Karşılaştırmalı Özeti

| Kriter | Yol 1: iOS PWA (Safari → Ana Ekrana Ekle) | Yol 2: Capacitor 8 iOS + TestFlight (Yerel Mac) | Yol 3A: Bulut Derleme — Codemagic + TestFlight | Yol 3B: Bulut Derleme — GitHub Actions + TestFlight | Yol 3C: Bulut Derleme — Capawesome Cloud (Appflow yerine) |
| --- | --- | --- | --- | --- | --- |
| **Geliştirici Maliyeti** | **0 USD** (Cloudflare Pages ücretsiz katman) | **99 USD/yıl** (Apple Developer) + Mac donanımı | **99 USD/yıl** (Apple Developer) + **0 USD** (ayda 500 dk ücretsiz; aşım `$0,095/dk`) | **99 USD/yıl** (Apple Developer) + **0 USD** (public repo sınırsız) / private repo 10× dakika çarpanı (`$0,062/dk` aşım) | **99 USD/yıl** (Apple Developer) + **$19/ay**'dan başlayan plan (14 gün deneme; ücretsiz katman yok) |
| **İlk Demo Süresi** | **< 1 gün** (mevcut site hemen açılır; iOS cilası 2–4 saat) | **2–4 gün** (Apple üyelik onayı + Xcode 26 kurulumu + Beta App Review) | **3–5 gün** (Apple üyelik + `ios/` şablonu + `codemagic.yaml` + Beta Review) | **3–5 gün** (Apple üyelik + sertifika sırları + workflow + Beta Review) | **2–4 gün** (Apple üyelik + web panelinden sertifika/build) |
| **Gereksinimler** | HTTPS alan adı (hazır), Safari (iOS 15+, Web Push için 16.4+) | macOS + **Xcode 26.0+**, Node.js 22+, Apple Developer Program, `@capacitor/ios` | Apple Developer Program, App Store Connect API Key, `@capacitor/ios`, `codemagic.yaml` | Apple Developer Program, `.p12` sertifika + Provisioning Profile (GitHub Secrets) veya Fastlane, `@capacitor/ios` | Apple Developer Program, sertifika/API anahtarı, `@capacitor/ios` |
| **Mac Gereksinimi** | **Hayır** | **Evet (zorunlu)** | **Hayır** (yerel Swift hata ayıklama hariç) | **Hayır** (yerel Swift hata ayıklama hariç) | **Hayır** (yerel Swift hata ayıklama hariç) |
| **Test Kullanıcı Limiti** | **Sınırsız** (URL paylaşımı) | İç: 100 ekip üyesi (incelemesiz) / Dış: **10.000** (herkese açık link) | TestFlight ile aynı (100 iç / 10.000 dış) | TestFlight ile aynı (100 iç / 10.000 dış) | TestFlight ile aynı (100 iç / 10.000 dış) |
| **Sürüm Ömrü / Güncelleme** | Süresiz; yeni deploy anında SW ile güncellenir | TestFlight derlemesi **90 gün** sonra sona erer | TestFlight **90 gün**; her push'ta otomatik yeni build | TestFlight **90 gün**; tag/push ile otomatik build | TestFlight **90 gün** + OTA Live Updates desteği |
| **İnceleme Süresi** | **Yok (0 dk)** | Dış test ilk sürüm: Beta App Review (~%50'si <24 sa, ~%90'ı <48 sa) | TestFlight ile aynı | TestFlight ile aynı | TestFlight ile aynı |
| **Temel Kısıtlar** | Arka plan GPS/iniş alarmı yok; iOS widget yok; `beforeinstallprompt` yok; Web Push için sunucu + Ana Ekran şart | Mac + ücretli Apple hesabı şart; Android eklentilerinin Swift karşılıkları yazılmalı | Ücretsiz planda 1 eşzamanlı derleme; karmaşık Swift/WidgetKit geliştirme Mac'siz zordur | Özel depoda 2.000 dk/ay ücretsiz kota macOS 10× çarpanıyla 200 gerçek dk eder; manuel imzalama kurulumu daha zahmetli | Aylık sabit abonelik maliyeti; Ionic Appflow 2027 sonunda kapanıyor (yeni satış yok) |

---

## 3. Yol 1: iOS PWA (Safari'de Ana Ekrana Ekle) — Teknik Analiz ve Kod Denetimi

### 3.1 iOS / WebKit Yetenekleri ve Kısıtları

1. **Manifest ve Standalone Görünüm**
   - iOS Safari, Web App Manifest (`display: "standalone"`) ve `<meta name="apple-mobile-web-app-capable" content="yes">` desteğiyle uygulamayı adres çubuğu olmadan tam ekran bir Web Uygulaması olarak başlatır ([Apple Configuring Web Applications][apple-webapp], [MDN Web App Manifest][mdn-manifest]).
   - **Desteklenmeyen alanlar:** `manifest.webmanifest` içindeki `shortcuts` (4 adet tanımlı) ve `orientation: "portrait-primary"` iOS Ana Ekran web uygulamalarında desteklenmez. Ayrıca Chromium'a özgü `beforeinstallprompt` olayı WebKit/Safari'de **hiç tetiklenmez** ([MDN beforeinstallprompt][mdn-bip]).
2. **Service Worker ve Çevrimdışı Çalışma**
   - iOS Safari, Service Worker, Cache API ve IndexedDB'yi destekler. Projedeki `public/data/` statik dosyalarının toplam boyutu **~4,45 MB**, çevrimdışı raylı sistem verisi (`metro-ag.json`, `rail-schematic.json`, `rail-exits.json`) yalnızca **~187 KB**'tır; bu boyut WebKit depolama kotalarının çok altındadır.
   - **7 Günlük Depolama Politikası ve Kalıcılık:** WebKit'in Intelligent Tracking Prevention (ITP) kuralı, normal Safari sekmelerinde 7 gün etkileşim olmayan sitelerin script ile yazılan depolamasını (IndexedDB, Cache API, `localStorage`, SW) silebilir ([WebKit Cookie/Storage Policy][webkit-itp]). Ancak WebKit'in resmi depolama politikasına göre **Ana Ekrana Eklenmiş Web Uygulamaları** ayrı bir depolama alanında tutulur ve kullanıcı düzenli etkileşim kurduğu sürece bu 7 günlük silme kapsamından korunur; Safari 17+ ile gelen `navigator.storage.persist()` çağrısı Ana Ekran uygulamalarında otomatik kalıcı depolama heuristiğinden yararlanır ([WebKit Storage Policy 2023][webkit-storage]).
   - **Background Sync Yok:** WebKit, `Background Synchronization API`'yi desteklemez ([MDN Background Sync][mdn-bgsync]). Arka planda kuyruklu veri senkronizasyonu yapılamaz; tüm canlı sorgular uygulama ön plandayken yapılır.
3. **Web Push ve Bildirimler (iOS 16.4+)**
   - **iOS 16.4 ve üzeri**, Ana Ekrana Eklenmiş (`display: standalone`) web uygulamaları için standart **Push API + Notifications API + Service Worker** üzerinden **Web Push** desteği sunar ([WebKit Web Push iOS 16.4][webkit-push], [Apple Sending Web Push][apple-webpush]).
   - Bildirimler Kilit Ekranında, Bildirim Merkezinde ve Apple Watch'ta yerel uygulama gibi görünür; **Apple Developer Program üyeliği gerektirmez** (standart VAPID + tarayıcı push uç noktası kullanılır).
   - **Kritik Kısıtlar:**
     - Web Push **yalnızca Ana Ekrana Eklenmiş uygulamadan** açıldığında çalışır; normal Safari sekmesinde `Notification` / `PushManager` izni alınamaz.
     - İzin istemi (`Notification.requestPermission()`) doğrudan bir kullanıcı dokunuşu (user gesture) içinde çağrılmalıdır.
     - Mevcut projedeki `src/engines/notificationEngine.js`, tarayıcı sekmesi açıkken çalışan `new Notification(...)` kurucusunu kullanmaktadır ve `public/sw.js` içinde `push` veya `notificationclick` dinleyicisi **yoktur**. iOS PWA'da güvenilir bildirim için `ServiceWorkerRegistration.showNotification()` ve sunucu/Cloudflare Worker taraflı VAPID Push gönderimi gerekir ([MDN showNotification][mdn-shownotif]).
     - Uygulama arka plana atıldığında iOS, JavaScript `setInterval` (5 sn canlı araç döngüsü) çalıştırmasını hızla dondurur; dolayısıyla mevcut istemci taraflı 5 sn yoklamalı durak alarmı yalnızca uygulama ekranda açıkken (`#toastKutu` ile) çalışır.
4. **Konum İzni (`Geolocation API`)**
   - `https://istanbul-ulasim.pages.dev` HTTPS olduğu için `navigator.geolocation.getCurrentPosition` iOS Safari ve Ana Ekran PWA'sında doğrudan çalışır ([MDN Geolocation][mdn-geo]).
   - **Kısıtlar:** Yalnızca ön planda çalışır; ekran kilitlendiğinde veya uygulama arka plana alındığında konum akışı durur. Kullanıcı izni bir kez reddederse uygulama içinden tekrar sorulamaz; kullanıcı `Ayarlar → Gizlilik ve Güvenlik → Konum Servisleri → Safari Web Siteleri` yolundan izni elle açmalıdır.

### 3.2 Mevcut Dosyaların iOS PWA Denetimi

Aşağıdaki bulgular doğrudan çalışma kopyasındaki dosyalardan denetlenmiştir:

| Dosya / Alan | Mevcut Durum | iOS Uyumu | Tespit Edilen Eksikler / Riskler |
| --- | --- | --- | --- |
| `index.html` | `viewport-fit=cover`, `apple-mobile-web-app-capable=yes`, `apple-mobile-web-app-status-bar-style=black-translucent`, `theme-color=#0f62fe`, `link rel="apple-touch-icon" href="./icons/apple-touch-icon.png"`, `link rel="manifest" href="./manifest.webmanifest"` | Kısmen hazır | 1. `<meta name="apple-mobile-web-app-title" content="İst. Ulaşım">` **eksik** (`<title>` kullanıldığı için ana ekranda "İstanbul Ulaşım" kırpılabilir).<br>2. `<link rel="apple-touch-startup-image" ...>` açılış (splash) görselleri **hiç yok** (iOS, manifest `background_color` + ikondan otomatik splash üretmez; beyaz/siyah boş ekran görünür).<br>3. `apple-touch-icon` etiketinde `sizes="180x180"` belirtilmemiş; iPad için `152x152` ve `167x167` yok.<br>4. `apple-mobile-web-app-status-bar-style="black-translucent"` açık temada (`--bg: #f3f5f8`) beyaz durum çubuğu metnini açık harita üzerine bindirerek okunabilirliği düşürür.<br>5. `theme-color` tek renk (`#0f62fe`); açık/koyu tema (`prefers-color-scheme`) ayrımı yok ve tema değişiminde dinamik güncellenmiyor. |
| `public/icons/*` & `scripts/generate-icons.mjs` | `assets-src/icon-master.png` (`1024×1024`, RGB, şeffaflık yok). Üretilenler: `apple-touch-icon.png` (`180×180`, RGB, opak), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (`512×512`), `favicon.png` (`64×64`). | İyi (temel iOS ikonu geçerli) | 1. `apple-touch-icon.png` opak RGB (`colorType=2`) olduğu için iOS'ta siyah kenarlık sorunu yaratmaz — olumlu.<br>2. iPad ikon boyutları (`152×152`, `167×167`) ve iOS splash ekran görselleri üretilmiyor.<br>3. `icon-maskable-512.png` dosya boyutu `icon-512.png` ile birebir aynı (`388.925` bayt); maskable safe-zone (en az %20 iç dolgu) ayrımı yapılmamış (Android adaptif simge uyumu için not). |
| `public/manifest.webmanifest` | `id`, `start_url`, `scope`: `"./"`, `display: "standalone"`, `background_color: "#0c1017"`, `theme_color: "#0f62fe"`, 3 ikon, 4 `shortcuts` | İyi | 1. Göreli `start_url`/`scope` (`"./"`) kök alan adında (`https://istanbul-ulasim.pages.dev/`) sorunsuz çalışır.<br>2. `shortcuts` iOS'ta göz ardı edilir (hata vermez). |
| `public/sw.js` & `src/app/pwa.js` | `sw.js` kabuk + `asset-manifest.json` + çevrimdışı raylı veri önbelleklemesi yapıyor; `pwa.js` `/sw.js` kaydı ve `beforeinstallprompt` bandı içeriyor. | Kısmen hazır | 1. **En büyük UX eksiği:** `src/app/pwa.js` yalnızca `beforeinstallprompt` dinlediği için **iOS Safari kullanıcılarına hiç kurulum yönlendirme bandı gösterilmez**.<br>2. `public/_headers` dosyası yok: `server/localServer.js` içinde `sw.js` için `Cache-Control: no-cache` verilmiş olsa da Cloudflare Pages dağıtımında açık `_headers` kuralı bulunmuyor ([Cloudflare Pages Headers][cf-headers]).<br>3. `navigator.storage.persist()` çağrısı yok (`src/core/storage.js` veya `src/app/pwa.js`).<br>4. `sw.js` içinde `push` ve `notificationclick` dinleyicileri yok (ileride iOS Web Push eklenirse gerekecek). |
| `src/styles/layout.css` & `src/styles/tokens.css` | `--safe-top/bottom/left/right: env(safe-area-inset-*, 0px)` tanımlı ve üst/alt çubuklarda kullanılıyor. | İyi, küçük iyileştirme gerekli | 1. `#harita` ve `#panel` sabit `vh` (`44vh`, `100vh`, `41vh`, `69vh`, `calc(100vh - ...)`) kullanıyor; `.alt-modal-kutu` dışında `dvh` yedeği yok. Safari tarayıcı sekmesinde adres çubuğu daralıp genişlerken `100vh` taşma yapabilir.<br>2. Form girdileri (`input`, `select`) `16px` altındaysa (`body` `15px`) iOS Safari odaklanınca sayfayı otomatik yakınlaştırır (auto-zoom). |
| `src/engines/notificationEngine.js` | `new Notification(...)` + `#toastKutu` | Ön planda çalışır (toast) | iOS Safari sekmesinde `Notification` desteklenmez; Ana Ekran PWA'sında da `new Notification()` yerine SW `showNotification()` ve kullanıcı etkileşimiyle izin istemi gerekir. |

---

## 4. Yol 2: Capacitor 8 iOS ve TestFlight

Proje halihazırda **Capacitor 8** (`@capacitor/core` `^8.6.3`, `Node >= 22`) kullanmaktadır (`package.json`). Aynı web derlemesini (`dist/`) bir iOS uygulamasına paketlemek için gereken resmi koşullar aşağıdadır:

### 4.1 Donanım, Yazılım ve Capacitor 8 Gereksinimleri
- **macOS ve Xcode:** Capacitor 8 resmi ortam gereksinimlerine göre yerel iOS derlemesi için **macOS** ve **Xcode 26.0 veya üzeri** zorunludur ([Capacitor 8 Upgrade Guide][cap-8], [Capacitor Environment Setup][cap-env]).
- **Minimum iOS Sürümü:** Capacitor 8, minimum dağıtım hedefini **iOS 15.0** olarak belirler ([Capacitor 8 Upgrade Guide][cap-8]).
- **Paket Yöneticisi:** Capacitor 8'de `npx cap add ios` varsayılan olarak **Swift Package Manager (SPM)** kullanır; istenirse `--packagemanager CocoaPods` seçilebilir ([Capacitor iOS Docs][cap-ios], [Capacitor Environment Setup][cap-env]).
- **Mevcut Proje Eklentileri:** `package.json`'da yer alan `@capacitor/app`, `@capacitor/geolocation` ve `@capacitor/status-bar` resmi eklentileri iOS 15+ ile uyumludur; ancak `ios/App/App/Info.plist` dosyasına `NSLocationWhenInUseUsageDescription` eklenmelidir ([Capacitor Geolocation][cap-geo]).

### 4.2 Apple Developer Program, İmzalama ve Ücret
- **Ücret:** **99 USD / yıl** (bireysel veya kurumsal Apple Developer Program üyeliği) ([Apple Developer Program Enroll][apple-enroll]).
- **Ücretsiz Apple ID (Personal Team) Sınırı:** Yalnızca USB ile bağlı geliştirici cihazında **7 gün geçerli** geçici geliştirme imzalaması yapılabilir; **TestFlight, Ad Hoc veya harici demo dağıtımı yapılamaz** ([Apple Account Basics][apple-account]).
- **Kod İmzalama (Code Signing):** TestFlight/App Store dağıtımı için Apple Developer Portal'da App ID (`com.berk.istanbululasim`), **Apple Distribution** sertifikası ve **App Store** Provisioning Profile oluşturulması gerekir ([Apple Certificates Overview][apple-certs], [Apple Beta Distribution][apple-dist]).

### 4.3 TestFlight Dağıtım Akışı ve İnceleme Süresi
- **İç Test (Internal Testing):** App Store Connect ekibine eklenen en fazla **100 test kullanıcısı**; **Beta App Review gerekmez**, derleme işlendikten dakikalar sonra kullanılabilir ([TestFlight Overview][apple-tf-overview]).
- **Dış Test (External Testing):** En fazla **10.000 dış kullanıcı** e-posta veya **herkese açık davet bağlantısı (Public Link)** ile davet edilebilir ([TestFlight External Testers][apple-tf-external]).
- **Beta App Review (İnceleme Süresi):** Yeni bir sürüm numarasının (`CFBundleShortVersionString`) dış test grubuna gönderilen **ilk derlemesi** Apple'ın Beta App Review incelemesinden geçer; aynı sürümdeki sonraki derlemeler çoğu zaman tam inceleme gerektirmez ([TestFlight][apple-tf]). Apple App Review verilerine göre başvuruların en az **%50'si 24 saat içinde**, yaklaşık **%90'ı 48 saat içinde** incelenir ([Apple App Review][apple-review]).
- **Derleme Süresi:** Yüklenen her TestFlight derlemesi **90 gün** boyunca aktiftir; süre dolunca yeni derleme yüklenmelidir ([TestFlight Overview][apple-tf-overview]).
- **Kritik Dikkat Noktası (App Store Guideline 4.2):** Yalnızca web sitesini saran ve yerel iOS değeri sunmayan basit WebView paketleri incelemede risk taşıyabilir; mevcut Capacitor Android mimarisi (çevrimdışı veri, yerel konum, sistem çubuğu) güçlü bir temel sunar, ancak tam iOS deneyimi için Bölüm 6'daki iOS karşılıklarının planlanması önemlidir.

---

## 5. Yol 3: Mac Olmadan Bulutta Derleme Seçenekleri

Geliştirici Windows kullandığı için, Mac satın almadan iOS `.ipa` üretip TestFlight'a yüklemek mümkündür. Ancak **sıfır Mac** senaryosunun iki teknik gerçeği vardır:
1. **Apple Developer Program ($99/yıl) yine zorunludur** (TestFlight ve Distribution imzalaması için).
2. **`ios/` klasörü ve imzalama:** `npm i -D @capacitor/ios && npx cap add ios` komutu Windows'ta temel `ios/` klasörünü oluşturabilir (SPM/pod adımları buluttaki macOS makinesinde çalışır). Sertifika CSR/özel anahtar çifti Windows'ta OpenSSL ile üretilip Apple Developer Portal'da imzalanabilir; Codemagic kullanılırsa **App Store Connect API Key** ile sertifika ve profil yönetimi Mac'e hiç dokunmadan otomatikleştirilebilir ([Codemagic iOS Signing][cm-signing]).
3. **Karmaşık Swift/Xcode geliştirmesi sınırı:** Sadece mevcut web + standart Capacitor eklentilerini paketlemek Mac'siz kolaydır; ancak WidgetKit, Live Activities veya özel Swift `JourneyPlugin` yazıp hata ayıklamak için Mac (veya saatlik bulut Mac — örn. MacStadium / AWS EC2 Mac) pratikte büyük kolaylık sağlar.

### 5.1 Codemagic (Mac'siz En Kolay Seçenek)
- **Maliyet:** Bireysel hesaplarda ayda **500 dakika ücretsiz** macOS (Apple Silicon **Mac mini M2**, 1 eşzamanlı derleme). Kota aşımında kullandıkça öde **`$0,095/dk`** ([Codemagic Pricing][cm-pricing]). Ortalama bir Capacitor iOS derlemesi 6–12 dk sürdüğünden aylık ~40–60 ücretsiz derleme sağlar.
- **Kurulum Adımları:**
  1. Projeye `@capacitor/ios` ekleyin (`npm i -D @capacitor/ios && npx cap add ios`) ve `ios/App/App/Info.plist` içine konum izin metnini ekleyin.
  2. App Store Connect'te **API Key** (`.p8`) ve yeni uygulama kaydı (`com.berk.istanbululasim`) oluşturun.
  3. Codemagic web arayüzünden GitHub deposunu ve App Store Connect API entegrasyonunu bağlayın.
  4. Depo köküne `codemagic.yaml` ekleyin (`instance_type: mac_mini_m2`, `xcode: latest`, `node: 22`, `npm ci && npm run build && npx cap sync ios`, `xcode-project use-profiles`, `xcode-project build-ipa`, `publishing.app_store_connect.submit_to_testflight: true`) ([Codemagic Ionic/Capacitor][cm-ionic], [Codemagic App Store Connect][cm-asc]).

### 5.2 GitHub Actions macOS Koşucuları
- **Maliyet:**
  - **Herkese açık (public) depolarda** standart GitHub-hosted macOS koşucuları (`macos-15`, `macos-26`) **tamamen ücretsiz ve sınırsızdır** ([GitHub-hosted Runners][gh-runners]).
  - **Özel (private) depolarda** macOS koşucuları **10× dakika çarpanı** ile ücretlendirilir (ör. Free plandaki 2.000 dk/ay = 200 gerçek macOS dk; aşım standart 3/4-çekirdekli macOS koşucuda **`$0,062/dk`**) ([GitHub Actions Billing][gh-billing]).
- **Kurulum Adımları:**
  1. `@capacitor/ios` ile `ios/` projesini ekleyin ve commit'leyin.
  2. Apple Distribution sertifikasını (`.p12`), şifresini, App Store Provisioning Profile'ı (`.mobileprovision`) ve App Store Connect API anahtarını base64 olarak GitHub Secrets'a yükleyin.
  3. `.github/workflows/ios-testflight.yml` içinde `runs-on: macos-26` (Capacitor 8'in Xcode 26 gereksinimi için) seçin; geçici macOS Keychain kurup sertifikayı içeri aktarın ([GitHub Sign Xcode Apps][gh-sign]), `npm ci && npm run build && npx cap sync ios`, `xcodebuild archive` + `xcodebuild -exportArchive` çalıştırın ve `xcrun altool` / App Store Connect API ile TestFlight'a yükleyin.

### 5.3 Ionic Appflow (Sonlandırılıyor) ve Capawesome Cloud
- **Ionic Appflow Durumu (Kritik Güncelleme):** Ionic, **Appflow yeni satışlarını 11 Şubat 2025'te durdurmuştur** ve platformu **31 Aralık 2027'de tamamen kapatacağını (EOL)** duyurmuştur ([Ionic Appflow][ionic-appflow], [Capawesome Appflow Migration][capawesome-mig]). Açık kaynak **Capacitor** geliştirilmeye devam etmektedir; ancak **yeni bir proje için Ionic Appflow seçilmemelidir**.
- **Capawesome Cloud (Resmi Geçiş Ortağı):** Ionic'in resmi geçiş ortağıdır; Capacitor odaklı bulut iOS/Android derleme (Apple Silicon M4 Pro), OTA Live Updates ve TestFlight yayını sunar. Kalıcı ücretsiz katmanı yoktur (**14 gün ücretsiz deneme**); native bulut derleme içeren planlar **$19/ay**'dan başlar ([Capawesome Cloud][capawesome-cloud]).

### 5.4 Ek Seçenek: Xcode Cloud
- **Maliyet:** Apple Developer Program ($99/yıl) üyeliğine **ayda 25 hesaplama saati (1.500 dk) ücretsiz** dahildir ([Apple Xcode Cloud][apple-xc]).
- **Kısıt:** İlk Xcode Cloud iş akışının tanımlanması Xcode IDE gerektirdiğinden ([Configuring Xcode Cloud][apple-xc-setup]) tamamen Mac'siz başlangıç için doğrudan uygun değildir; ancak bir kez Mac/Xcode erişimi sağlanırsa sonraki tüm derlemeler tamamen Apple bulutunda yapılabilir.

---

## 6. Projedeki Android'e Özgü Özelliklerin iOS Karşılıkları

Kod tabanı incelendiğinde Android'e özgü **3 özel Capacitor eklentisi** (`MainActivity.java`) ve platform kontrolleri (`src/core/bridge.js`, `src/core/favoriteWidget.js`, `src/app/platformEvents.js`) tespit edilmiştir:

| Özellik ve Mevcut Android Uygulaması | iOS PWA (Safari / Ana Ekran) Durumu | Capacitor iOS (Native Swift) Karşılığı | Temel iOS Farkları ve Kısıtları |
| --- | --- | --- | --- |
| **1. Favori Ana Ekran Widget'ı**<br>`FavoriteWidgetPlugin.java`, `FavoriteWidgetProvider.java`, `FavoriteWidgetStore.java`, `src/core/favoriteWidget.js` (`getPlatform() === "android"`), `favoriteWidgetSync.js`<br>*(Uygulama açıkken ≤256 KiB yerel snapshot yazar; widget kendi başına ağ yoklaması yapmaz.)* | **Desteklenmez.** iOS'ta web uygulamaları Ana Ekran veya Kilit Ekranı widget'ı sunamaz. | **WidgetKit (SwiftUI Widget Extension)** + **App Groups** (`group.com.berk.istanbululasim`). Özel Swift Capacitor eklentisi JSON snapshot'ı paylaşılan App Group konteynerine yazar ve `WidgetCenter.shared.reloadAllTimelines()` çağırır ([Apple WidgetKit][apple-widgetkit], [Apple App Groups][apple-appgroups]). | WidgetKit ayrı bir eklenti hedefidir (SwiftUI zorunlu, Xcode'da ikinci target + App Group entitlement gerekir). Sistem, widget yenilemesini günde yaklaşık **40–70 kez** bütçeler; mevcut "yalnızca son snapshot'ı göster" mimarisi bu bütçeyle çok uyumludur. |
| **2. Bildirimler (Durak Yaklaşma, Duyuru, İniş Alarmı)**<br>`JourneyNotifications.java` (2 `NotificationChannel`: düşük öncelikli takip + yüksek öncelikli ses/titreşimli iniş alarmı, `POST_NOTIFICATIONS`) + `src/engines/notificationEngine.js` (`new Notification` + `#toastKutu`) | **Kısmi destek:**<br>• Ön planda `#toastKutu` çalışır.<br>• Arka plan bildirimi için **iOS 16.4+ Ana Ekran PWA** + **Web Push (VAPID + Push API + SW)** gerekir ([WebKit Web Push][webkit-push]). Mevcut kodda sunucu push gönderimi yoktur; `new Notification()` tarayıcıda çalışmaz. | **`UNUserNotificationCenter`** (veya `@capacitor/local-notifications` ([Capacitor Local Notifications][cap-localnotif])). İniş alarmı için iOS 15+ **`interruptionLevel = .timeSensitive`** kullanılır ([Apple Time Sensitive][apple-timesensitive]). | `.timeSensitive` bildirimleri Odak (Focus) modlarını aşabilir ve özel Apple entitlement gerektirmez (kullanıcı Ayarlar'dan kapatabilir). Sessiz anahtarı aşan `.critical` düzeyi ise Apple'dan özel onay ister ve toplu taşıma alarmı için genellikle verilmez. |
| **3. Canlı Yolculuk & İniş Alarmı**<br>`JourneyService.java` (`ForegroundService`), `JourneyTracker.java`, `JourneyPlugin.java`, `src/engines/journeyEngine.js`, `src/ui/journeyPanel.js`, `src/core/bridge.js` (`getPlatform() !== "android"` → `unsupported`)<br>*(Kalan durak/mesafe takibi, 1–2 durak veya 300 m kala alarm, `AlarmManager.setAndAllowWhileIdle` ile tünelde/uykuda tahmini alarm.)* | **Desteklenmez.** iOS Safari arka planda GPS veya zamanlayıcı çalıştırmaz; `Bridge.startJourney()` zaten `android-journey-unavailable` döndürür. | **ActivityKit (Live Activities + Dynamic Island)** (Kilit Ekranında canlı kalan durak/mesafe + iptal butonu, SwiftUI) ([Apple Live Activities][apple-liveact]) + **CoreLocation** arka plan oturumu + **`UNUserNotificationCenter`** yerel alarmı. | iOS'ta Android'deki `ForegroundService` + `AlarmManager` 5 sn CPU uyandırması yoktur. Bunun yerine:<br>• Aktif yolculukta `CLBackgroundActivitySession` ile konum akışı sürdürülür.<br>• Metro tünelinde GPS koparsa, tahmini iniş anı için önceden `UNTimeIntervalNotificationTrigger` yerel bildirimi kurulup GPS geldikçe güncellenir/iptal edilir. |
| **4. Arka Plan Konumu**<br>`JourneyService.java` (`LocationManager.GPS_PROVIDER`, 2 sn aralık, `ACCESS_FINE_LOCATION`, `FOREGROUND_SERVICE_LOCATION`) | **Desteklenmez.** Yalnızca uygulama ön plandayken `navigator.geolocation` çalışır. | **CoreLocation:** `UIBackgroundModes: location` + `NSLocationWhenInUseUsageDescription` + iOS 17+ **`CLBackgroundActivitySession`** ve `CLLocationUpdate.liveUpdates(.otherNavigation)` (iOS 15–16 için `CLLocationManager.allowsBackgroundLocationUpdates = true`, `showsBackgroundLocationIndicator = true`) ([Apple Background Location][apple-bgloc], [Apple CLBackgroundActivitySession][apple-bgact]). | iOS 17+ `CLBackgroundActivitySession`, tam "Her Zaman" (Always) izni istemeden yalnızca "Uygulamayı Kullanırken" izni ve mavi konum göstergesiyle aktif yolculuk takibi yapılmasını sağlar. App Store incelemesinde pil etkisi ve konum kullanım amacı açıkça belgelenmelidir. |
| **5. Ek Bulgular: Dosya Yedekleme, HTTP & Geri Tuşu**<br>• `FileExportPlugin.java` (`ACTION_CREATE_DOCUMENT`)<br>• `Bridge.http` (`CapacitorHttp` sabit Android UA)<br>• `platformEvents.js` (`App.backButton`, `App.exitApp`) | • `Blob` + `<a download>` iOS Safari 13+ üzerinde Dosyalar'a indirir (standalone modda paylaşım/indirme testi yapılmalı).<br>• Web proxy normal çalışır.<br>• Tarayıcı/uygulama içi geri butonu kullanılır. | • `FileExport` için Swift `UIDocumentPickerViewController` ([Apple Document Picker][apple-docpicker]) veya `@capacitor/filesystem` + `@capacitor/share`.<br>• `Bridge.http`'de platforma uygun User-Agent.<br>• iOS'ta `backButton`/`exitApp` devre dışı (Apple HIG programatik kapanmayı yasaklar). | `Bridge.saveFile()` mevcut haliyle `rt === "capacitor"` iken yalnızca `Plugins.FileExport` aradığı için iOS Capacitor derlemesinde doğrudan `export-unavailable` hatası verir; iOS'ta mutlaka yerel eklenti veya web fallback bağlanmalıdır. |

---

## 7. iPhone Kullanıcısı İçin Adım Adım Kurulum ve Kullanım Kılavuzu (PWA)

Aşağıdaki kılavuz, doğrudan son kullanıcıya (demo testçilerine) gönderilecek şekilde hazırlanmıştır.

### Adım 1: Uygulamayı Safari ile Açın
1. iPhone'unuzda **Safari** tarayıcısını açın *(Chrome veya Instagram/WhatsApp içi tarayıcı yerine Safari kullanın; Ana Ekrana Ekle özelliği en kararlı şekilde Safari'de çalışır)*.
2. Adres çubuğuna **`https://istanbul-ulasim.pages.dev`** yazıp açın.

### Adım 2: Ana Ekrana Ekleyin (Uygulama Gibi Kurun)
1. Safari'nin alt çubuğundaki **Paylaş** simgesine (yukarı ok çıkan kare simgesi) dokunun ([Apple iPhone Kullanma Kılavuzu][apple-a2hs]).
2. Açılan menüde aşağı kaydırın ve **"Ana Ekrana Ekle"** *(Add to Home Screen)* seçeneğine dokunun.
3. Uygulama adı (**İstanbul Ulaşım**) ve simgesini kontrol edip sağ üstten **"Ekle"** *(Add)* düğmesine dokunun.
4. Ana ekranınızda **İstanbul Ulaşım** simgesi oluşacaktır. Bundan sonra uygulamayı tarayıcı yerine **bu simgeden** açın.

### Adım 3: İlk Açılış ve Konum İzni
1. Ana ekrandaki **İstanbul Ulaşım** simgesine dokunun; uygulama adres çubuğu olmadan tam ekran açılır.
2. Haritanın sağ üstündeki **Konumum** (ok) simgesine dokunun.
3. Ekrana gelen pencerede **"Uygulamayı Kullanırken İzin Ver"** (veya **"İzin Ver"**) seçeneğini seçin.
   - *Eğer yanlışlıkla "İzin Verme" dediyseniz:* iPhone **Ayarlar → Gizlilik ve Güvenlik → Konum Servisleri → Safari Web Siteleri** bölümüne girip **"Uygulamayı Kullanırken"** seçeneğini açın.

### Adım 4: Temel Özellikleri Kullanma
- **Yakınımda:** Konumunuza en yakın otobüs duraklarını, metro/Marmaray istasyonlarını, vapur iskelelerini ve favori hatlarınızı görün.
- **Rota:** Başlangıç ve varış seçerek otobüs, metrobüs, metro, Marmaray ve vapuru birleştiren aktarmalı rota ve tahmini İstanbulkart ücretini hesaplayın.
- **Otobüs / Raylı / Vapur / Kesinti:** Canlı araç konumlarını, durak yaklaşma sürelerini, sefer saatlerini ve hat duyurularını inceleyin.
- **Çevrimdışı Metro/Raylı Kullanımı:** Uygulamayı internet varken bir kez açtıktan sonra metro tünelinde internet kopsa bile **Raylı** sekmesi, şematik harita ve istasyon çıkış bilgileri çevrimdışı çalışmaya devam eder.
- **Tema ve Dil:** Ayarlar penceresinden açık/koyu tema ve Türkçe/İngilizce dil seçimi yapabilirsiniz; tercihleriniz ve favorileriniz telefonunuzda saklanır.

### iPhone (PWA) Sürümünde Bilinmesi Gereken Sınırlar
- **Arka planda iniş alarmı (Canlı Yolculuk):** Yalnızca yerel uygulamada desteklenir; iPhone web sürümünde çalışmaz.
- **Ana Ekran Widget'ı:** iPhone web sürümünde desteklenmez.
- **Durak yaklaşma uyarısı:** Uygulama ekranda açıkken uyarı çubuğu olarak görünür; uygulama kapatılırsa veya ekran kilitlenirse arka planda bildirim göndermez.

> *(Not: İleride TestFlight sürümü yayımlanırsa, kullanıcılar App Store'dan ücretsiz **TestFlight** uygulamasını indirip paylaşılacak davet bağlantısına dokunarak tek tıkla yerel iOS beta sürümünü kurabilecektir.)*

---

## 8. PWA iOS Uyumu İçin Yapılacak Kod Değişiklikleri Listesi (Sadece Plan)

> Bu araştırma görevinde aşağıdaki değişiklikler **uygulanmamıştır**; bir sonraki uygulama fazı (ör. Faz 8D) için doğrudan iş kalemi listesi olarak hazırlanmıştır.

### Öncelik P0 — Demo Öncesi Kritik İyileştirmeler
1. **`src/app/pwa.js` ve `src/i18n/index.js` — iOS Safari Kurulum Yönlendirme Bandı:**
   - Mevcut `beforeinstallprompt` dinleyicisi iOS'ta çalışmadığından, iOS Safari'de olup standalone modda çalışmayan (`!window.matchMedia("(display-mode: standalone)").matches && !window.navigator.standalone`) kullanıcılar için kapatılabilir bir **"Paylaş → Ana Ekrana Ekle"** ipucu bandı (TR/EN i18n metinleriyle) eklenmeli; kapatma tercihi `localStorage`/`KV` içinde saklanmalı.
2. **`index.html` ve `src/app/settings.js` — Durum Çubuğu ve `theme-color` Uyumu:**
   - `<meta name="apple-mobile-web-app-title" content="İst. Ulaşım">` etiketi eklenmeli.
   - `<link rel="apple-touch-icon" sizes="180x180" href="./icons/apple-touch-icon.png">` şeklinde boyut belirtilmeli (ve iPad için `152x152`, `167x167` eklenmeli).
   - `theme-color` için `media="(prefers-color-scheme: light)"` (`#f3f5f8`) ve `media="(prefers-color-scheme: dark)"` (`#0c1017`) tanımlanmalı ve `applyTheme()` çağrıldığında `theme-color` / `apple-mobile-web-app-status-bar-style` (`default` açık temada, `black-translucent` koyu temada veya harita üstü kontrast bandıyla) senkronize edilmeli.
3. **`public/_headers` (Yeni Dosya) — Cloudflare Pages SW ve Manifest Başlıkları:**
   - `/sw.js` için `Cache-Control: no-cache, no-store, must-revalidate` ve `/manifest.webmanifest` için `Content-Type: application/manifest+json; charset=utf-8` başlıkları tanımlanmalı ([Cloudflare Pages Headers][cf-headers]).
4. **`src/styles/layout.css` — Dinamik Görünüm Alanı Yüksekliği (`dvh`) ve iOS Form Zoom Koruması:**
   - `#harita` (`44vh`, `14vh`, `72vh`, `100vh`) ve `#panel` (`41vh`, `12vh`, `69vh`, `calc(100vh - ...)`) kurallarına `vh` yedeğinin hemen altına `dvh` karşılıkları eklenmeli (Safari alt/üst araç çubuğu hareketlerinde zıplamayı ve kırpılmayı önler).
   - `input`, `select`, `textarea` için iOS Safari odaklanınca otomatik yakınlaştırmayı önlemek adına `font-size: max(16px, 1rem)` kontrolü yapılmalı.

### Öncelik P1 — Kalite, Kalıcılık ve Açılış Deneyimi
5. **`scripts/generate-icons.mjs` ve `index.html` — iOS Açılış (Splash) Görselleri ve iPad İkonları:**
   - `sharp` kullanarak güncel iPhone ekran boyutları (ör. 390×844, 393×852, 402×874, 430×932, 440×956 @3x; açık/koyu arka plan + ortalanmış logo) için `public/icons/splash-*.png` üretilmeli ve `index.html`'e `media="(device-width: ...) and (device-height: ...) and (-webkit-device-pixel-ratio: ...)"` ile `<link rel="apple-touch-startup-image">` etiketleri eklenmeli.
   - `public/sw.js` içindeki `SHELL_ASSETS` listesi yalnızca temel ikonları tutmalı (tüm splash görsellerini ön-önbelleğe alıp ağı şişirmemeli).
   - `icon-maskable-512.png` üretilirken en az %20 güvenli alan (padding) bırakılacak şekilde güncellenmeli (şu an `icon-512.png` ile özdeş).
6. **`src/app/pwa.js` (veya `src/core/storage.js`) — Kalıcı Depolama Talebi:**
   - Uygulama açılışında `navigator.storage?.persist?.()` çağrılarak Safari 17+ Ana Ekran web uygulamasında önbellek ve favorilerin kalıcı işaretlenmesi sağlanmalı ([WebKit Storage Policy 2023][webkit-storage]).
7. **`src/app/pwa.js` — Service Worker Güncelleme Akışı:**
   - Yeni SW aktif olduğunda (`controllerchange`) veya `waiting` durumunda kullanıcıya "Yeni sürüm hazır — Yenile" bildirimi gösterilerek standalone iOS PWA'da (yenile düğmesi olmadığı için) sürüm geçişi kolaylaştırılmalı.

### Öncelik P2 — Opsiyonel (İleride iOS Web Push veya Capacitor iOS İçin)
8. **`src/engines/notificationEngine.js` ve `public/sw.js` — SW Tabanlı Bildirim ve Web Push Hazırlığı:**
   - `fireWebNotification()` içinde mümkünse `navigator.serviceWorker.ready.then(reg => reg.showNotification(...))` kullanılmalı; iOS'ta tarayıcı sekmesindeyken sessizce toast fallback'e düşülmeli ve `Notification.requestPermission()` yalnızca kullanıcı buton tıklaması içinde çağrılmalı.
   - Gerçek arka plan durak/duyuru push bildirimi istenirse: Cloudflare Worker üzerinde VAPID anahtarları + abonelik saklama (KV/D1) + `public/sw.js` içine `push` ve `notificationclick` olayları eklenmeli.
9. **`src/core/bridge.js` — İleride `@capacitor/ios` Eklenirse Yapılacak Köprü Düzeltmeleri:**
   - `Bridge.http` içindeki sabit Android `User-Agent` platforma göre ayrılmalı.
   - `Bridge.saveFile()` iOS Capacitor'da `Plugins.FileExport` yoksa hata vermek yerine iOS eklentisine veya web/share yoluna düşmeli.

---

## 9. Kaynakça (Doğrulanmış Resmi Dokümantasyonlar)

1. **WebKit — iOS/iPadOS 16.4 Web Push:** [Web Push for Web Apps on iOS and iPadOS][webkit-push]
2. **WebKit — Depolama Politikası ve `navigator.storage.persist()` (Safari 17+):** [Updates to Storage Policy][webkit-storage]
3. **WebKit — ITP ve 7 Günlük Script Depolama Sınırı:** [Full Third-Party Cookie Blocking and More][webkit-itp]
4. **Apple Developer — Web Uygulaması Meta Etiketleri, `apple-touch-icon` ve Splash:** [Configuring Web Applications][apple-webapp]
5. **Apple Developer — Web Push Bildirimleri:** [Sending Web Push Notifications in Web Apps and Browsers][apple-webpush]
6. **Apple Support — iPhone Safari'de Ana Ekrana Ekleme:** [Bookmark a website in Safari on iPhone][apple-a2hs]
7. **Apple Developer — Apple Developer Program Üyeliği ($99/yıl):** [Apple Developer Program Enrollment][apple-enroll]
8. **Apple Developer — Ücretsiz / Ücretli Hesap Farkları:** [About Your Developer Account][apple-account]
9. **Apple Developer — Sertifikalar ve Kod İmzalama:** [Certificates Overview][apple-certs] · [Distributing your app for beta testing and releases][apple-dist]
10. **Apple Developer — TestFlight Genel Bakış ve Dış Test (100 iç / 10.000 dış / 90 gün):** [TestFlight][apple-tf] · [TestFlight Overview][apple-tf-overview] · [Invite External Testers][apple-tf-external]
11. **Apple Developer — App Review Süreleri (%50 <24s, %90 <48s):** [App Review Support][apple-review]
12. **Apple Developer — Xcode Cloud (25 saat/ay dahil):** [Xcode Cloud][apple-xc] · [Configuring Your First Xcode Cloud Workflow][apple-xc-setup]
13. **Apple Developer — WidgetKit ve App Groups:** [Keeping a Widget Up To Date][apple-widgetkit] · [Configuring App Groups][apple-appgroups]
14. **Apple Developer — Live Activities (ActivityKit):** [Displaying Live Data with Live Activities][apple-liveact]
15. **Apple Developer — Arka Plan Konumu (CoreLocation & `CLBackgroundActivitySession`):** [Handling Location Updates in the Background][apple-bgloc] · [CLBackgroundActivitySession][apple-bgact]
16. **Apple Developer — Zaman Hassasiyetli Bildirimler (`UNUserNotificationCenter`):** [UNNotificationInterruptionLevel.timeSensitive][apple-timesensitive]
17. **Apple Developer — Belge Seçici (`UIDocumentPickerViewController`):** [UIDocumentPickerViewController][apple-docpicker]
18. **Capacitor 8 — Kurulum, iOS ve Sürüm Yükseltme (Xcode 26, iOS 15, SPM, Node 22):** [Updating to 8.0][cap-8] · [Environment Setup][cap-env] · [Capacitor iOS][cap-ios] · [Geolocation API][cap-geo] · [Local Notifications API][cap-localnotif]
19. **Codemagic — Fiyatlandırma (500 ücretsiz dk/ay) ve Ionic/Capacitor iOS Derleme:** [Codemagic Pricing][cm-pricing] · [Building an Ionic App][cm-ionic] · [iOS Code Signing][cm-signing] · [App Store Connect Publishing][cm-asc]
20. **GitHub Docs — GitHub Actions macOS Koşucuları, Faturalandırma (10× Çarpan) ve Xcode İmzalama:** [GitHub Actions Billing][gh-billing] · [GitHub-hosted Runners][gh-runners] · [Sign Xcode Applications][gh-sign]
21. **Ionic Appflow & Capawesome Cloud (EOL ve Geçiş Ortağı):** [Ionic Appflow][ionic-appflow] · [Capawesome Cloud][capawesome-cloud] · [Migrating from Ionic Appflow to Capawesome Cloud][capawesome-mig]
22. **MDN Web Docs — Web Standartları ve Tarayıcı Uyumu:** [Web App Manifest][mdn-manifest] · [beforeinstallprompt][mdn-bip] · [Background Synchronization API][mdn-bgsync] · [ServiceWorkerRegistration.showNotification()][mdn-shownotif] · [Geolocation API][mdn-geo]
23. **Cloudflare Pages — Özel HTTP Başlıkları (`_headers`):** [Cloudflare Pages Headers][cf-headers]

[webkit-push]: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
[webkit-storage]: https://webkit.org/blog/14403/updates-to-storage-policy/
[webkit-itp]: https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/
[apple-webapp]: https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/ConfiguringWebApplications/ConfiguringWebApplications.html
[apple-webpush]: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
[apple-a2hs]: https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios
[apple-enroll]: https://developer.apple.com/programs/enroll/
[apple-account]: https://developer.apple.com/help/account/basics/about-your-developer-account
[apple-certs]: https://developer.apple.com/help/account/manage-certificates/certificates-overview/
[apple-dist]: https://developer.apple.com/documentation/xcode/distributing-your-app-for-beta-testing-and-releases
[apple-tf]: https://developer.apple.com/testflight/
[apple-tf-overview]: https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/
[apple-tf-external]: https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/
[apple-review]: https://developer.apple.com/support/app-review/
[apple-xc]: https://developer.apple.com/xcode-cloud/
[apple-xc-setup]: https://developer.apple.com/documentation/xcode/configuring-your-first-xcode-cloud-workflow
[apple-widgetkit]: https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date
[apple-appgroups]: https://developer.apple.com/documentation/xcode/configuring-app-groups
[apple-liveact]: https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities
[apple-bgloc]: https://developer.apple.com/documentation/corelocation/handling-location-updates-in-the-background
[apple-bgact]: https://developer.apple.com/documentation/corelocation/clbackgroundactivitysession-3mzv3
[apple-timesensitive]: https://developer.apple.com/documentation/usernotifications/unnotificationinterruptionlevel/timesensitive
[apple-docpicker]: https://developer.apple.com/documentation/uikit/uidocumentpickerviewcontroller
[cap-8]: https://capacitorjs.com/docs/updating/8-0
[cap-env]: https://capacitorjs.com/docs/getting-started/environment-setup
[cap-ios]: https://capacitorjs.com/docs/ios
[cap-geo]: https://capacitorjs.com/docs/apis/geolocation
[cap-localnotif]: https://capacitorjs.com/docs/apis/local-notifications
[cm-pricing]: https://codemagic.io/pricing/
[cm-ionic]: https://docs.codemagic.io/yaml-quick-start/building-an-ionic-app/
[cm-signing]: https://docs.codemagic.io/yaml-code-signing/signing-ios/
[cm-asc]: https://docs.codemagic.io/yaml-publishing/app-store-connect/
[gh-billing]: https://docs.github.com/en/billing/concepts/product-billing/github-actions
[gh-runners]: https://docs.github.com/en/actions/reference/runners/github-hosted-runners
[gh-sign]: https://docs.github.com/en/actions/how-tos/deploy/deploy-to-third-party-platforms/sign-xcode-applications
[ionic-appflow]: https://ionic.io/appflow
[capawesome-cloud]: https://capawesome.io/cloud/
[capawesome-mig]: https://capawesome.io/blog/migrating-from-ionic-appflow-to-capawesome-cloud/
[mdn-manifest]: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
[mdn-bip]: https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event
[mdn-bgsync]: https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API
[mdn-shownotif]: https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration/showNotification
[mdn-geo]: https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API
[cf-headers]: https://developers.cloudflare.com/pages/configuration/headers/
