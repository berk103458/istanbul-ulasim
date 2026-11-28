# Faz 8C-3 — iOS Ücretsiz Dağıtım (99 USD Ödemeden Başka iPhone'lara Kurulum) Araştırma Raporu

> **Belge türü:** Araştırma ve karar raporu (uygulama kodunda değişiklik yapılmamıştır)  
> **Tarih:** 2026-11-28  
> **Kapsam:** `İstanbul Ulaşım` (`v5.0.0`, Vite 6 SPA + PWA, Capacitor 8, Bundle ID: `com.berk.istanbululasim`, canlı URL: `https://istanbul-ulasim.pages.dev`, depo: `github.com/berk103458/istanbul-ulasim`)  
> **İlişkili Belge:** `cez/87baea53:docs/ios-plan.md` *(Faz 8C genel iOS demo ve TestFlight raporu)*  
> **Temel Soru:** Apple Developer Program üyelik ücreti (**99 USD/yıl**) ödemeden, İstanbul Ulaşım'ın yerel iOS (`.ipa`) sürümü **başka kişilerin iPhone'larına** nasıl kurdurulabilir?

---

## 1. Yönetici Özeti ve Önerilen Ücretsiz Yol

`docs/ios-plan.md` raporunda **0 USD genel demo** için en zahmetsiz yöntemin **iOS PWA (Safari → Ana Ekrana Ekle)** olduğu ortaya konulmuştu. Ancak **yerel (native) Capacitor iOS sürümünün** (ör. arka plan konum denemeleri, yerel bildirimler veya yerel köprü testleri için `.ipa` paketinin) **99 USD/yıl ödemeden** başka kişilerin iPhone'larına kurulması hedefleniyorsa, 2025–2026 itibarıyla teknik olarak geçerli ve güvenli **tek yol**, bulutta **imzasız `.ipa`** üretip her test kullanıcısının **kendi ücretsiz Apple Hesabı (Apple ID)** ile cihazına yan yüklemesidir (sideloading).

### Önerilen Ücretsiz Native Dağıtım Mimarisi (0 USD)

1. **Bizim Taraf (Derleme ve Yayın — 0 USD):**
   - **GitHub Actions** üzerinde ücretsiz standart macOS koşucusunda (`macos-26` veya `macos-15`, depo **public** olduğu sürece sınırsız ve **0 USD**) Capacitor 8 projesinden `CODE_SIGNING_ALLOWED=NO` ile **imzasız `.ipa`** üretmek ([GitHub-hosted Runners][gh-runners], [GitHub Actions Billing][gh-billing]).
   - Üretilen `.ipa` dosyasını **GitHub Releases**'a yüklemek ve otomatik güncellenen bir **AltStore / SideStore `source.json`** kataloğu yayımlamak ([AltStore Make a Source][altstore-source]).
2. **Test Kullanıcısı Tarafı (İki Kullanım Profili):**
   - **Sürekli kullanan / bilgisayarsız haftalık yenileme isteyen testçi (Birincil Öneri):** **SideStore + LocalDevVPN** + bizim `source.json` kaynağımız. İlk kurulumda yalnızca **1 kez** Windows/Mac bilgisayar (`iloader`) gerekir; sonrasında kullanıcı haftalık 7 günlük yenilemeyi ve yeni sürüm güncellemelerini **bilgisayar olmadan** doğrudan iPhone'dan tek dokunuşla yapar ([SideStore][sidestore-home], [SideStore Install Docs][sidestore-install], [nab138/iloader][gh-iloader]).
   - **Tek seferlik veya PC/Mac'i yanında olan testçi (En Kısa İlk Kurulum):** **Sideloadly** (Windows/macOS). Telefonda ek mağaza uygulaması yer kaplamadığı için Apple'ın **3 uygulama kotasının tamamı** kullanıcıya kalır; Sideloadly Daemon aynı Wi-Fi ağında 7 günde bir arka planda otomatik yeniler ([Sideloadly][sideloadly-home]).
3. **Teknik Bilgisi Olmayan Geniş Kitle İçin Gerçekçi Hatırlatma:**
   - Apple'ın ücretsiz Apple ID politikası gereği tüm yan yükleme yöntemleri **ilk kurulumda bilgisayar bağlantısı**, iOS 16–26'da **Geliştirici Modu (Developer Mode)** açılması ve **7 günde bir yeniden imzalama** zorunluluğu getirir ([Apple Developer Mode][apple-devmode], [AltStore FAQ][altstore-faq]). Bu nedenle teknik bilgisi olmayan son kullanıcıya **ilk öneri hâlâ iOS PWA** olmalı; imzasız `.ipa` + SideStore/Sideloadly yolu ise özellikle native test isteyen gönüllü/çekirdek test grubu için kullanılmalıdır.
4. **Kesinlikle Elenen / Önerilmeyen Yollar:**
   - **AB (DMA) Alternatif Pazarları / AltStore PAL:** Türkiye'deki iPhone kullanıcılarına **kapalıdır** ve yine **99 USD/yıl Apple Developer Program** + Apple Notarization gerektirir ([Apple Alternative Distribution][apple-alt-support], [AltStore PAL Docs][altstore-faq]).
   - **TrollStore:** Yalnızca **iOS 14.0 beta 2 – 16.6.1, 16.7 RC (20H18) ve 17.0** sürümlerinde çalışır; **iOS 17.0.1+, iOS 18 ve iOS 26'da kalıcı olarak yamanmıştır** ([opa334/TrollStore][gh-trollstore]).
   - **Paylaşılan / Sızdırılmış Kurumsal (Enterprise) Sertifikalı Servisler (Scarlet, ESign + paylaşılan sertifika, çevrimiçi IPA signer siteleri):** Apple sözleşmesine aykırıdır, saatler/günler içinde iptal (revoke) edilir ve kullanıcıyı **zararlı yazılım, sahte profil/DNS yönlendirmesi ve veri kaybı** riskine atar. **Kesinlikle önerilmez** ([Apple Enterprise Program][apple-enterprise], [Unit 42 YiSpecter][unit42-yispecter]).

---

## 2. Ücretsiz Dağıtım Yöntemlerinin Karşılaştırma Tablosu

| Yöntem | Geliştirici Maliyeti | Kullanıcı Maliyeti | Kullanıcı Başına Zahmet | Süre / Sınırlar | iOS 17–18–26 Uyumu | Türkiye Geçerliliği | Güvenlik & Politika Riski | Öneri Durumu |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **iOS PWA (Referans — `docs/ios-plan.md`)** | **0 USD** (Cloudflare Pages) | **0 USD** | **Çok Düşük** (Safari → Ana Ekrana Ekle, ~30 sn) | Süresiz; uygulama/App ID sınırı yok. *Kısıt: arka plan GPS & widget yok.* | **Tam** (iOS 15–26) | **Evet** | **Çok Düşük** (Resmi WebKit) | **Genel kullanıcı için 1. tercih** |
| **GitHub Actions İmzasız IPA + SideStore (+ LocalDevVPN) + `source.json`** | **0 USD** (Public repo sınırsız `macos-26`) | **0 USD** | **Orta (ilk kurulum ~10 dk PC/Mac ile)**; sonrası **Düşük** (telefondan tek tık yenileme ve güncelleme) | **7 gün** ömür; maks. **3 uygulama** (SideStore 1 slot yer → **2 uygulama** kalır); 7 günde **10 App ID** | **Tam** (iOS 17, 18, 26; Geliştirici Modu şart) | **Evet** | **Düşük** *(Kullanıcı kendi ücretsiz Apple ID'sini kullanır; yedek Apple ID önerilir)* | **Ücretsiz native IPA için ÖNERİLEN 1. YOL** |
| **GitHub Actions İmzasız IPA + Sideloadly (+ Daemon)** | **0 USD** (Public repo) | **0 USD** | **Düşük–Orta** (Windows/Mac'te uygulama kur + `.ipa` sürükle-bırak; Windows'ta Apple web iTunes/iCloud şart) | **7 gün** ömür; maks. **3 uygulama** (3 slotun tamamı kalır); 7 günde **10 App ID** | **Tam** (iOS 17, 18, 26; Geliştirici Modu şart) | **Evet** | **Düşük** *(Kullanıcı kendi Apple ID'sini kullanır; kapalı kaynak masaüstü aracı)* | **PC/Mac'i yanında olan testçiler için ÖNERİLEN 2. YOL** |
| **GitHub Actions İmzasız IPA + AltStore Klasik (+ AltServer) + `source.json`** | **0 USD** (Public repo) | **0 USD** | **Orta** (AltServer PC/Mac'te hep açık/aynı Wi-Fi'da olmalı) | **7 gün** ömür; maks. **3 uygulama** (AltStore 1 slot yer → **2 uygulama**); 7 günde **10 App ID** | **Tam** (iOS 17, 18, 26; Geliştirici Modu şart) | **Evet** | **Düşük** *(Açık kaynak, kullanıcı kendi Apple ID'sini kullanır)* | **Alternatif** *(SideStore bilgisayarsız yenilemeyle öne geçer)* |
| **Feather (Cihaz üstü imzalayıcı)** | **0 USD** (Açık kaynak) | **Ücretli sertifika** *(saf ücretsiz Apple ID ile tek başına çalışmaz)* | **Yüksek** (`.p12` + `.mobileprovision` temini gerekir) | Kullanılan `.p12` sertifikasına bağlı (ücretli dev: 1 yıl; sızdırılmış enterprise: günler içinde revoke) | **Evet** (geçerli sertifikayla) | **Evet** | **Orta–Yüksek** *(Ücretsizde kullanıcıyı riskli paylaşılan sertifikalara iter)* | **Saf 0 USD ücretsiz Apple ID için uygun değil** |
| **AB (DMA) Alternatif Pazarları & AltStore PAL** | **99 USD/yıl** (Apple Developer Program + Notarization + AB koşulları) | **0 USD** (AltStore PAL ücretsiz) | Düşük (yalnızca AB sakinleri için) | Apple Notarization + AB yerleşikliği şart (AB dışına çıkışta 30 gün güncelleme sınırı) | iOS 17.4+ (AB) | **HAYIR** (Türkiye AB üyesi değil) | **Çok Düşük** (Resmi Apple akışı) | **ELENDİ** *(Türkiye'de çalışmaz ve ücretsiz değil)* |
| **TrollStore (CoreTrust açığı)** | **0 USD** | **0 USD** | Orta (yalnızca eski iOS'ta kurulum) | **Kalıcı** (7 gün ve 3 uygulama sınırı yok) | **HAYIR** (Yalnızca iOS 14.0b2–16.6.1, 16.7 RC, 17.0; 17.0.1/18/26 yok) | Evet (eski iOS'ta) | **Orta** (Sistem güvenlik açığı kullanır) | **ELENDİ** *(Güncel iPhone'larda çalışmaz)* |
| **Paylaşılan / Sızdırılmış Enterprise Sertifika (Scarlet, ESign, Online IPA Signer)** | **0 USD** | **0 USD** (reklamlı/riskli) | Görünürde düşük (tarayıcıdan OTA) ama sürekli bozulur | Belirsiz — **saatler/günler içinde Apple iptali (revoke)** | Kırılgan; sık kara liste | Teknik olarak erişilebilir | **ÇOK YÜKSEK** (Apple sözleşme ihlali, zararlı yazılım/trojan, DNS/profil riski) | **KESİNLİKLE ÖNERİLMEZ** |

---

## 3. İmzasız IPA Üretimi: GitHub Actions macOS Koşucusu (Capacitor 8)

### 3.1 `CODE_SIGNING_ALLOWED=NO` ile İmzasız `.ipa` Nasıl Üretilir?

Standart Xcode derleme hattında `xcodebuild archive` ve `xcodebuild -exportArchive`, Apple Developer Program sertifikası (`.p12`) ve geçerli bir Provisioning Profile olmadan hata verir. Ancak **imzasız `.ipa`** üretmek için şu iki teknik adım uygulanır:

1. **İmzalama denetimini kapatma:** `xcodebuild` komutuna `CODE_SIGN_IDENTITY="" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO` parametreleri eklenir (bu bayraklar `xcodebuild` komutunun argüman listesinde `archive` veya `build` eylemiyle birlikte verilmelidir). Bu sayede macOS koşucusunda hiçbir Apple hesabı, keychain veya sertifika olmadan gerçek cihaz mimarisi (`-destination "generic/platform=iOS"` / `-sdk iphoneos`) için derlenmiş `.app` paketi üretilir.
2. **Manuel `Payload` paketleme:** `xcodebuild -exportArchive` komutu imzasız arşivleri dışa aktarmayı reddettiği için, standart `.ipa` dosya biçimi (kök dizinde büyük/küçük harfe duyarlı `Payload/` klasörü içinde `App.app` bulunan standart ZIP arşivi) shell üzerinden `mkdir -p Payload && cp -r .../App.app Payload/ && zip -r ... Payload` ile oluşturulur.

### 3.2 Capacitor 8'e Özgü Kritik Detay: SPM vs CocoaPods

`docs/ios-plan.md` raporunda doğrulandığı üzere projemiz **Capacitor 8 (`^8.6.3`)** ve **Node 22+** kullanmaktadır ([Capacitor 8 Upgrade Guide][cap-8], [Capacitor Environment Setup][cap-env]):
- **Varsayılan SPM (Swift Package Manager):** Capacitor 8'de `npx cap add ios` varsayılan olarak **SPM** kullanır; bu durumda `ios/App/App.xcworkspace` ve `Podfile` **oluşmaz**. `xcodebuild` komutu doğrudan **`-project ios/App/App.xcodeproj`** ile çağrılmalıdır.
- **CocoaPods seçilirse (`--packagemanager CocoaPods`):** `-workspace ios/App/App.xcworkspace` kullanılır. CocoaPods'un kaynak demetlerinde (resource bundles) Xcode imzalama hatası çıkmaması için `ios/App/Podfile` içine şu `post_install` kancası eklenmelidir:
  ```ruby
  post_install do |installer|
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |config|
        config.build_settings['CODE_SIGNING_ALLOWED'] = 'NO'
        config.build_settings['CODE_SIGNING_REQUIRED'] = 'NO'
      end
    end
  end
  ```
- **Xcode 26 Gereksinimi:** Capacitor 8 resmi olarak **Xcode 26.0+** gerektirir ([Capacitor 8 Upgrade Guide][cap-8]). GitHub Actions `actions/runner-images` envanterinde `macos-14` emekliye ayrılmıştır; `macos-15` (Sequoia) Xcode 16.x serisini taşırken, **Xcode 26.x** için **`macos-26`** (Tahoe, Apple Silicon) koşucusu seçilmelidir ([GitHub Runner Images][gh-runner-images]).

### 3.3 GitHub'da Çalışan Gerçek Örnek Depolar

Aşağıdaki kamuya açık GitHub depoları, Capacitor/Ionic veya iOS projelerinde `CODE_SIGNING_ALLOWED=NO` + `Payload/` ZIP yöntemiyle imzasız `.ipa` üretimi ve yan yükleme dağıtım hattı için çalışan referanslardır:

| Depo | Teknoloji | Öne Çıkan İmzasız `.ipa` Yaklaşımı | Kaynak |
| --- | --- | --- | --- |
| **`FWiiii/toss`** | **Capacitor 8 + Vite** *(bizim yığınla birebir aynı)* | `CODE_SIGNING_ALLOWED=NO` ile derleyip `App.app`'i `Payload/` klasörüne koyarak imzasız `.ipa` paketliyor. | [github.com/FWiiii/toss][repo-toss] |
| **`knightmarehs/DynastyReforge`** | **Capacitor + Web (Phaser 3)** | `xcodebuild ... CODE_SIGNING_ALLOWED=NO build` sonrası manuel `Payload/` oluşturup yan yükleme için `.ipa` sıkıştırıyor. | [github.com/knightmarehs/DynastyReforge][repo-dynasty] |
| **`nab138/GearGlimpse`** | **Ionic / Capacitor** *(iloader geliştiricisi `nab138` tarafından)* | `ionic capacitor build ios` + `CODE_SIGNING_ALLOWED=NO` ve `Payload` diziniyle `.ipa` üreten otomasyon (`Makefile`). | [github.com/nab138/GearGlimpse][repo-gearglimpse] |
| **`SideStore/SideStore`** & **`LiveContainer/LiveContainer`** | **Native iOS (Swift/ObjC)** | GitHub Actions macOS koşucusunda `.ipa` üretip GitHub Releases ve AltStore/SideStore kaynak JSON'u ile dağıtan ana ekosistem depoları. | [SideStore GitHub][gh-sidestore] · [LiveContainer GitHub][gh-livecontainer] |

### 3.4 İstanbul Ulaşım İçin Örnek GitHub Actions Workflow Şablonu

> *Not: Aşağıdaki şablon yalnızca referans olarak rapora eklenmiştir; bu araştırma görevinde `.github/workflows/` altına dosya oluşturulmamıştır.*

```yaml
name: Build Unsigned iOS IPA

on:
  push:
    tags:
      - "v*"
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build-unsigned-ipa:
    runs-on: macos-26
    steps:
      - name: Depoyu indir
        uses: actions/checkout@v4

      - name: Node.js 22 kur
        uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: "npm"

      - name: Web derlemesi ve Capacitor iOS senkronizasyonu
        run: |
          npm ci
          npm run build
          npx cap sync ios

      - name: İmzasız Xcode arşivi üret (SPM / CocoaPods otomatik algılama)
        run: |
          cd ios/App
          if ls *.xcworkspace 1> /dev/null 2>&1; then
            WS=$(ls -d *.xcworkspace | head -n 1)
            xcodebuild clean archive \
              -workspace "$WS" \
              -scheme App \
              -configuration Release \
              -destination "generic/platform=iOS" \
              -archivePath "$RUNNER_TEMP/App.xcarchive" \
              CODE_SIGN_IDENTITY="" \
              CODE_SIGNING_REQUIRED=NO \
              CODE_SIGNING_ALLOWED=NO
          else
            xcodebuild clean archive \
              -project App.xcodeproj \
              -scheme App \
              -configuration Release \
              -destination "generic/platform=iOS" \
              -archivePath "$RUNNER_TEMP/App.xcarchive" \
              CODE_SIGN_IDENTITY="" \
              CODE_SIGNING_REQUIRED=NO \
              CODE_SIGNING_ALLOWED=NO
          fi

      - name: Payload klasörüyle imzasız .ipa paketle ve SHA-256 hesapla
        id: pkg
        run: |
          mkdir -p "$RUNNER_TEMP/Payload"
          cp -r "$RUNNER_TEMP/App.xcarchive/Products/Applications/"*.app "$RUNNER_TEMP/Payload/"
          cd "$RUNNER_TEMP"
          zip -r "IstanbulUlasim-unsigned.ipa" Payload
          SIZE=$(stat -f%z "IstanbulUlasim-unsigned.ipa")
          SHA256=$(shasum -a 256 "IstanbulUlasim-unsigned.ipa" | awk '{print $1}')
          echo "ipa_path=$RUNNER_TEMP/IstanbulUlasim-unsigned.ipa" >> "$GITHUB_OUTPUT"
          echo "ipa_size=$SIZE" >> "$GITHUB_OUTPUT"
          echo "ipa_sha256=$SHA256" >> "$GITHUB_OUTPUT"

      - name: Artifact olarak yükle
        uses: actions/upload-artifact@v4
        with:
          name: istanbul-ulasim-unsigned-ipa
          path: ${{ steps.pkg.outputs.ipa_path }}

      - name: GitHub Release oluştur (yalnızca v* tag tetiklemelerinde)
        if: startsWith(github.ref, 'refs/tags/v')
        uses: softprops/action-gh-release@v2
        with:
          files: ${{ steps.pkg.outputs.ipa_path }}
```

### 3.5 GitHub Actions Public vs Private Repo Ücretsiz Dakika Durumu (2025–2026)

| Depo Türü | Standart macOS Koşucuları (`macos-15`, `macos-26`) | Çarpan / Aşım Ücreti | Pratik Yorum |
| --- | --- | --- | --- |
| **Herkese Açık (Public) Depo** | **Tamamen ücretsiz ve sınırsız** ([GitHub-hosted Runners][gh-runners]) | **0 USD** *(Not: özel "Larger Runners" — ör. M2 Pro XL — public depoda dahi ücretlidir)* | Depo public yapılırsa aylık sınırsız ücretsiz iOS `.ipa` derlemesi alınabilir. |
| **Özel (Private) Depo — Free Plan** | Aylık 2.000 Linux-eşdeğeri ücretsiz dk havuzu | **10× dakika çarpanı** (`$0,062/dk` standart 3/4 çekirdekli macOS vs `$0,006/dk` Linux) ([GitHub Actions Billing][gh-billing]) | 2.000 dk havuzu gerçekte **200 macOS dk/ay** eder (~15–25 Capacitor derlemesi/ay). Yalnızca `v*` tag ve `workflow_dispatch` ile tetiklenerek ücretsiz limit içinde kalınabilir. |
| **Özel (Private) Depo — Team Plan** | Aylık 3.000 Linux-eşdeğeri dk havuzu | 10× çarpan (`$0,062/dk` aşım) ([GitHub Actions Billing][gh-billing]) | ~300 gerçek macOS dk/ay. |

---

## 4. Her Test Kullanıcısının Kendi Ücretsiz Apple ID'siyle Kurması

### 4.1 Apple'ın Ücretsiz Hesap (Personal Team) Yan Yükleme Sınırları

Kullanıcı hangi ücretsiz yan yükleme aracını (Sideloadly, AltStore veya SideStore) seçerse seçsin, **Apple sunucuları tarafından dayatılan 4 ortak kural** geçerlidir ([AltStore FAQ][altstore-faq], [SideStore Docs][sidestore-install], [Apple Developer Mode][apple-devmode]):

1. **7 Günlük İmza Ömrü:** Ücretsiz Apple Hesabı ile oluşturulan geliştirme profili **tam 7 gün** geçerlidir. 7 gün dolmadan yenileme (re-sign) yapılmazsa uygulama açıldığı anda kapanır (veriler cihazda kalır; yenilenince kaldığı yerden açılır).
2. **Aynı Anda En Fazla 3 Aktif Uygulama:** Tek bir cihazda ücretsiz Apple Hesabı ile en fazla **3 aktif yan yüklenmiş uygulama** bulunabilir.
   - **AltStore** ve **SideStore** kendileri de birer yan yüklenmiş uygulama olduğundan **1 slotu kendileri kullanır** → kullanıcıya **2 ek uygulama** hakkı kalır.
   - **Sideloadly** telefona mağaza uygulaması kurmadığından **3 slotun tamamı** kullanıcının uygulamalarına kalır.
   - *(İleri düzey not: Topluluk projesi **LiveContainer + SideStore** birleşimi tek slotta birden fazla uygulamayı kapsayıcı içinde çalıştırarak 3 uygulama sınırını aşabilmektedir; ancak kurulum karmaşıklığı nedeniyle standart test kullanıcılarına önerilmez ([LiveContainer GitHub][gh-livecontainer]).)*
3. **7 Günlük Kayan Pencerede En Fazla 10 App ID:** Her uygulama en az 1 App ID (Bundle Identifier) tüketir; ancak uygulamanın içindeki her **App Extension** (Widget, Share Extension, Notification Service vb.) ayrı bir App ID harcar. Bir App ID, uygulama silinse dahi oluşturulduğu tarihten itibaren **7 gün geçmeden kotadan düşmez**. Bu yüzden İstanbul Ulaşım'ın imzasız `.ipa`'sı gereksiz uzantılar olmadan tek App ID (`1`) tüketecek şekilde paketlenmelidir.
4. **Geliştirici Modu (Developer Mode) Zorunluluğu — iOS 16, 17, 18 ve 26:** Apple, sosyal mühendislik saldırılarını önlemek amacıyla iOS 16'dan başlayarak iOS 17, 18 ve 26'da da **Geliştirici Modu** menüsünü varsayılan olarak gizlemiştir ([Apple Developer Mode][apple-devmode]).
   - Menü ancak cihaz bir bilgisayara USB ile bağlanıp Xcode veya yan yükleme aracı (Sideloadly / AltServer / iloader) ile ilk el sıkışma yapıldıktan sonra **`Ayarlar → Gizlilik ve Güvenlik → Geliştirici Modu`** altında görünür.
   - Kullanıcı anahtarı açar, iPhone yeniden başlar, kilit açıldıktan sonra gelen uyarıda **"Etkinleştir"** der ve cihaz parolasını girer.
   - Ayrıca ilk kurulumda **`Ayarlar → Genel → VPN ve Aygıt Yönetimi`** altından kendi Apple ID'sine ait geliştirici profiline **"Güven"** onayı vermesi gerekir.

> **Apple ID Gizlilik Tavsiyesi:** Sideloadly, AltServer ve SideStore; Apple'ın geliştirici imzalama uç noktalarıyla konuşmak için kullanıcının Apple ID e-postası ve parolasını (ve `Anisette` doğrulama başlıklarını) kullanır. Resmi belgeler şifrenin yalnızca Apple sunucularına iletildiğini belirtse de, test kullanıcılarının ana iCloud hesapları yerine **ücretsiz ikincil (yedek) bir Apple Hesabı** açıp kullanmaları en güvenli pratiktir.

---

### 4.2 Araçların Karşılaştırmalı Teknik İncelemesi

#### A) SideStore (Bilgisayarsız Yenileme — Ücretsiz Native Test İçin 1. Öneri)
- **Nedir:** AltStore'un topluluk tarafından geliştirilen açık kaynaklı çatalıdır ([SideStore][sidestore-home], [SideStore GitHub][gh-sidestore]). İlk kurulumdan sonra haftalık 7 günlük yenileme için **bilgisayar gerektirmez**; cihaz üzerinde yerel bir geri döngü (loopback) ağı kurarak iOS'un kendi kendine imzalama sunucusu gibi konuşmasını sağlar.
- **2025–2026 Güncel Altyapı Değişikliği (`LocalDevVPN` ve `iloader`):**
  - Eskiden WireGuard ve ardından **StosVPN** kullanılıyordu; 2025–2026 itibarıyla resmi SideStore rehberi App Store'dan ücretsiz indirilen **`LocalDevVPN`** uygulamasını önermektedir (dış sunucuya trafik yönlendirmez, yalnızca cihaz içi yerel ağ tüneli oluşturur) ([SideStore Prerequisites][sidestore-prereq]).
  - İlk bilgisayar kurulumu için eski manuel adımlar yerine çapraz platform **`iloader`** (Windows / macOS / Linux) aracı ile hem SideStore kurulur hem de cihaz eşleştirme dosyası (`.devicepairing` — eski `JitterbugPair` / `idevicepair` eşdeğeri) otomatik oluşturulur ([SideStore Install Docs][sidestore-install], [nab138/iloader][gh-iloader]).
- **Kurulum Özeti:** (1) PC/Mac'te `iloader` ile SideStore kur + `.devicepairing` dosyasını telefona aktar → (2) iPhone'da Geliştirici Modu + Güven aç → (3) App Store'dan **LocalDevVPN** indir ve aç → (4) SideStore içinde Apple ID girişi yap ve `source.json` kaynağımızı ekle → (5) İstanbul Ulaşım'ı tek tıkla kur.
- **Sınırlar:** 7 gün ömür, **3 uygulama (SideStore + 2 uygulama)**, 10 App ID / 7 gün.
- **iOS 17–18–26 Uyumu:** iOS 17, 18 ve 26'da aktif olarak desteklenmektedir (büyük iOS sürüm yükseltmeleri sonrası eşleştirme dosyasının `iloader` ile 1 kez yenilenmesi ve güncel SideStore sürümü/nightly kullanımı gerekebilir) ([SideStore Troubleshooting][sidestore-troubleshoot]).
- **Artı / Eksi:** `+` İlk kurulumdan sonra bilgisayar gerekmez; Apple **Kestirmeler (Shortcuts)** otomasyonuyla haftalık yenileme otomatikleştirilebilir; `source.json` ile tek tıkla uygulama güncellemesi sunar. `–` İlk kurulum Sideloadly'den 2–3 adım daha uzundur (LocalDevVPN + pairing file) ve 1 uygulama slotunu kendisi kullanır.

#### B) Sideloadly (Windows / macOS — En Az Adım & 3 Tam Slot)
- **Nedir:** Windows ve macOS için ücretsiz masaüstü `.ipa` imzalama/yükleme aracıdır ([Sideloadly][sideloadly-home]).
- **Kritik Windows Ön Koşulu:** Windows kullanıcıları Microsoft Store'daki iTunes/iCloud sürümlerini **kaldırmalı** ve Apple'ın doğrudan web yükleyicilerini (non-Microsoft Store iTunes & iCloud) kurmalıdır; aksi halde cihaz tanınmaz ([Sideloadly][sideloadly-home]).
- **Kurulum Özeti:** (1) Windows/Mac'e Sideloadly (+ Windows'ta Apple web iTunes/iCloud) kur → (2) GitHub Releases'tan `IstanbulUlasim-unsigned.ipa` indir → (3) iPhone'u USB ile bağla, `.ipa`'yı Sideloadly'ye sürükle, Apple ID gir ve **Start** tıkla → (4) iPhone'da Geliştirici Modu + Güven aç → (5) İsteğe bağlı "Automatic Refresh" kutusunu işaretle (Sideloadly Daemon aynı Wi-Fi'daki bilgisayarda açıkken 7 günde bir otomatik yeniler).
- **Sınırlar:** 7 gün ömür, **3 tam uygulama slotu**, 10 App ID / 7 gün.
- **iOS 17–18–26 Uyumu:** iOS 17, 18 ve 26 ile tam uyumludur ([Sideloadly][sideloadly-home]).
- **Artı / Eksi:** `+` En kısa kurulum; telefonda ek mağaza yok (3 tam slot); Wi-Fi üzerinden otomatik yenileme (Sideloadly Daemon). `–` Her yenileme ve güncellemede bilgisayarın aynı Wi-Fi'da açık olması gerekir; kapalı kaynaklıdır; `source.json` kataloğu/tek tık güncelleme akışı yoktur (kullanıcı yeni `.ipa`'yı tekrar indirip yükler).

#### C) AltStore Klasik (AltServer + AltStore Classic)
- **Nedir:** Riley Testut tarafından geliştirilen açık kaynaklı orijinal yan yükleme mağazasıdır ([AltStore][altstore-home], [AltStore FAQ][altstore-faq]).
- **Kurulum Özeti:** (1) Windows/Mac'e **AltServer** (+ Windows'ta Microsoft Store dışı Apple iTunes & iCloud) kur → (2) USB ile iPhone'a AltStore Classic yükle → (3) Geliştirici Modu + Güven aç → (4) AltStore içinde `source.json` kaynağımızı ekleyip İstanbul Ulaşım'ı kur → (5) Yenileme için iPhone ve AltServer çalışan bilgisayar aynı Wi-Fi ağında (veya USB'de) olmalıdır.
- **Sınırlar:** 7 gün ömür, **3 uygulama (AltStore + 2 uygulama)**, 10 App ID / 7 gün ([AltStore FAQ][altstore-faq]).
- **iOS 17–18–26 Uyumu:** iOS 17, 18 ve 26'da desteklenir.
- **Artı / Eksi:** `+` Olgun, açık kaynaklı ve kararlı `source.json` standartlarını belirleyen araçtır. `–` Bilgisayar/AltServer bağımlılığı nedeniyle kullanıcı her hafta bilgisayarıyla aynı ağda olmak zorundadır; bu yüzden SideStore daha pratiktir.

#### D) Feather (Neden Saf Ücretsiz Apple ID'de Tek Başına Çözüm Değildir?)
- **Nedir:** Açık kaynaklı, cihaz üzerinde çalışan modern bir `.ipa` imzalama ve kaynak yöneticisidir ([khcrysalis/Feather][gh-feather]). AltStore `source.json` depolarını destekler.
- **Ücretsiz Apple ID ile Farkı:** Feather, Apple'ın geliştirici API'si üzerinden ücretsiz Apple ID ile oturum açıp dinamik 7 günlük profil **üretmez**; bunun yerine kullanıcıdan hazır bir **`.p12` sertifikası**, sertifika şifresi ve cihazın UDID'ini içeren **`.mobileprovision`** dosyası ister ([khcrysalis/Feather][gh-feather]).
- **Sonuç:** Yasal ve güvenli bir `.p12` + `.mobileprovision` çifti için ücretli **Apple Developer Program ($99/yıl)** gerekir. Ücretsiz olarak internetten bulunan `.p12` dosyaları ise Bölüm 7'de açıklanan **sızdırılmış kurumsal (enterprise) sertifikalardır** ve ciddi güvenlik/iptal riski taşır. Dolayısıyla **Feather, 0 USD ücretsiz Apple ID stratejisinde önerilmez.**

---

### 4.3 GitHub Releases + AltStore / SideStore `source.json` ile Tek Tıkla Dağıtım

Kullanıcıların her yeni sürümde GitHub'dan manuel `.ipa` indirmek yerine uygulamayı App Store benzeri bir listeden **tek dokunuşla kurup güncelleyebilmesi** için **AltStore / SideStore Source JSON** formatı kullanılır ([AltStore Make a Source][altstore-source]):

1. **Barındırma:** `source.json` dosyası doğrudan depo içinden (`https://raw.githubusercontent.com/berk103458/istanbul-ulasim/main/docs/altstore-source.json`) veya mevcut Cloudflare Pages sitemizden (`https://istanbul-ulasim.pages.dev/altstore-source.json`) HTTPS ile sunulur.
2. **İndirme Bağlantısı:** JSON içindeki `versions[0].downloadURL`, GitHub Actions tarafından yayımlanan ilgili **GitHub Release** varlığına (`https://github.com/berk103458/istanbul-ulasim/releases/download/v5.1.0/IstanbulUlasim-unsigned.ipa`) işaret eder.
3. **Sürüm Algılama:** AltStore ve SideStore, `versions` dizisindeki **ilk öğeyi (`index 0`)** en güncel sürüm kabul eder ve cihazdaki yüklü `version` / `buildVersion` ile karşılaştırarak kullanıcıya **"Güncelle"** bildirimi çıkarır ([AltStore Make a Source][altstore-source]).
4. **Tek Tıkla Kaynak Ekleme Linkleri:**
   - **SideStore:** `sidestore://source?url=https%3A%2F%2Fistanbul-ulasim.pages.dev%2Faltstore-source.json`
   - **AltStore Classic:** `https://altstore.io/source/https://istanbul-ulasim.pages.dev/altstore-source.json`
5. **İzin Bildirimi (`appPermissions`):** Güncel AltStore/SideStore şeması, güvenlik gereği uygulamanın `Info.plist` gizlilik açıklamalarını (`privacy`) ve kullandığı `entitlements` listesini JSON içinde beyan etmeyi gerektirir; istemci kurulumda bunu derlenmiş `.ipa` ile çapraz doğrular ([AltStore Make a Source][altstore-source]).

#### İstanbul Ulaşım İçin Örnek `source.json` (AltStore / SideStore Güncel Şeması)

```json
{
  "name": "İstanbul Ulaşım",
  "identifier": "com.berk.istanbululasim.source",
  "subtitle": "Canlı İETT, Metrobüs, Metro, Marmaray, Vapur ve Akıllı Rota",
  "description": "İstanbul Ulaşım'ın ücretsiz iOS test (imzasız IPA) sürümleri için resmi SideStore / AltStore kaynağı.",
  "iconURL": "https://istanbul-ulasim.pages.dev/icons/icon-512.png",
  "website": "https://istanbul-ulasim.pages.dev",
  "sourceURL": "https://istanbul-ulasim.pages.dev/altstore-source.json",
  "tintColor": "#0F62FE",
  "featuredApps": [
    "com.berk.istanbululasim"
  ],
  "apps": [
    {
      "name": "İstanbul Ulaşım",
      "bundleIdentifier": "com.berk.istanbululasim",
      "developerName": "İstanbul Ulaşım",
      "subtitle": "Canlı Otobüs, Metrobüs, Metro, Marmaray ve Vapur",
      "localizedDescription": "İstanbul genelinde canlı İETT/Metrobüs araç takibi, Metro/Marmaray/Vapur seferleri, İSPARK doluluk, çevrimdışı raylı şema ve akıllı aktarmalı rota planlayıcı.",
      "iconURL": "https://istanbul-ulasim.pages.dev/icons/icon-512.png",
      "tintColor": "#0F62FE",
      "category": "utilities",
      "screenshotURLs": [
        "https://istanbul-ulasim.pages.dev/screenshots/ios-1.png"
      ],
      "versions": [
        {
          "version": "5.1.0",
          "buildVersion": "1",
          "date": "2026-12-01T12:00:00+03:00",
          "localizedDescription": "İlk ücretsiz iOS (Capacitor 8) test derlemesi.",
          "downloadURL": "https://github.com/berk103458/istanbul-ulasim/releases/download/v5.1.0/IstanbulUlasim-unsigned.ipa",
          "size": 12451840,
          "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
          "minOSVersion": "15.0"
        }
      ],
      "appPermissions": {
        "entitlements": [],
        "privacy": {
          "NSLocationWhenInUseUsageDescription": "Yakınınızdaki otobüs duraklarını, metro istasyonlarını ve vapur iskelelerini göstermek için konumunuz kullanılır."
        }
      }
    }
  ],
  "news": []
}
```

> *Otomasyon:* Yeni bir GitHub Release yayımlandığında ayrı bir GitHub Actions adımı (`jq` ile) `versions` dizisinin başına yeni `version`, `date`, `downloadURL`, `size` (bayt) ve `sha256` değerlerini ekleyip `altstore-source.json` dosyasını otomatik güncelleyebilir.

---

## 5. AB (DMA) Alternatif Uygulama Pazarları ve AltStore PAL

### 5.1 Türkiye'deki Kullanıcılar İçin Geçerli mi?

**Hayır.** Avrupa Birliği Dijital Piyasalar Yasası (DMA) kapsamındaki alternatif uygulama pazarları (ör. **AltStore PAL**) ve web üzerinden doğrudan iOS uygulama dağıtımı (Web Distribution), Apple'ın resmi destek politikasına göre yalnızca şu **iki koşulu birlikte sağlayan** kullanıcılar için açıktır ([Apple Alternative Distribution Support][apple-alt-support], [Apple EU Marketplaces][apple-eu-marketplaces]):
1. Kullanıcının Apple Hesabı ülke/bölgesinin **27 AB üye ülkesinden biri** olması, **ve**
2. Kullanıcının **fiziksel olarak AB sınırları içinde** bulunması (Apple cihaz üstü coğrafi doğrulama kullanır; salt VPN veya yalnızca hesap ülkesi değiştirme ile aşılamaz).

AB dışına seyahat eden bir AB kullanıcısının önceden kurduğu uygulamalar çalışmaya devam etse de, alternatif pazardan **güncelleme alabilmek için yalnızca 30 günlük** hoşgörü süresi tanınır ([Apple Alternative Distribution Support][apple-alt-support]). *(Apple son dönemde Japonya ve Brezilya için de yerel yasal düzenlemeler kapsamında benzer bölgesel dağıtım programları açmıştır; ancak **Türkiye kapsam dışındadır**.)*

### 5.2 Notarization ve Ücretli Geliştirici Hesabı Gerekiyor mu?

**Evet.** Türkiye'de bulunan bir geliştirici teorik olarak AB'deki kullanıcılara AltStore PAL üzerinden uygulama sunabilse bile, şu zorunluluklar nedeniyle bu yol **ücretsiz değildir** ([Apple Operating a Marketplace in the EU][apple-eu-ops], [Apple DMA Updates][apple-eu-marketplaces], [AltStore FAQ][altstore-faq]):
- **Apple Developer Program ($99/yıl) zorunludur:** Alternatif pazar veya web dağıtımı için App Store Connect hesabı ve ücretli üyelik şarttır.
- **Apple Notarization (Onaylama) zorunludur:** App Store dışından dağıtılan her iOS uygulaması, zararlı yazılım, güvenlik, gizlilik ve temel işlevsellik denetiminden geçmek üzere App Store Connect üzerinden Apple'a gönderilip **notarize edilmelidir**. Apple sonradan zararlı yazılım tespit ederse uygulamanın açılmasını uzaktan durdurabilir.
- **AB İş Koşulları ve Komisyon Yapısı (2025–2026 Güncellemesi):** Geliştiricinin AB alternatif iş koşullarını kabul etmesi gerekir. Apple'ın 2025–2026 güncellemeleriyle önceki yüksek hacimli kurulum başı Core Technology Fee (CTF) modeli, uygun dijital işlemlerde **%5 Core Technology Commission (CTC)** yapısına dönüştürülmüştür ([Apple EU Marketplaces][apple-eu-marketplaces]). (Ücretsiz ve uygulama içi satışı olmayan bir uygulamada işlem komisyonu doğmasa bile **99 USD/yıl üyelik ücreti ve Türkiye erişim engeli** devam eder.)

**Sonuç:** AB DMA / AltStore PAL, İstanbul'daki / Türkiye'deki kullanıcılar için **hiç kullanılamaz** ve **99 USD/yıl maliyetinden kaçınmaz**.

---

## 6. TrollStore Analizi

**TrollStore**, iOS'un **CoreTrust** ve **AMFI** imza doğrulama bileşenlerindeki sistem güvenlik açıklarından (ör. CVE-2023-41991) yararlanarak, herhangi bir `.ipa` dosyasını 7 gün sınırı, 3 uygulama sınırı ve ücretsiz hesap yetki kısıtları olmadan **kalıcı olarak** (perma-sign) yükleyebilen açık kaynaklı bir araçtır ([opa334/TrollStore][gh-trollstore]).

### Desteklenen iOS Sürümleri

Geliştirici `opa334`'ün resmi destek matrisine göre TrollStore yalnızca şu sürümlerde çalışır ([opa334/TrollStore][gh-trollstore]):
- **iOS 14.0 beta 2 – iOS 16.6.1**
- **iOS 16.7 RC** *(yalnızca `20H18` derlemesi; kararlı 16.7 ve 16.7.x desteklenmez)*
- **iOS 17.0**

### iOS 17.0.1+, iOS 18 ve iOS 26 Durumu ve Gerçekçilik Değerlendirmesi

- **Kalıcı Olarak Yamanmış:** Apple ilgili CoreTrust açığını **iOS 17.0.1**'de kapatmıştır. **iOS 17.0.1 ve sonrası (17.x, iOS 18.x ve iOS 26.x)** desteklenmez; geliştirici yeni bir CoreTrust güvenlik açığı bulunmadığı sürece bu sürümlerin **asla desteklenmeyeceğini** açıkça belirtmiştir ([opa334/TrollStore][gh-trollstore]).
- **Sahte Siteler Uyarısı:** "iOS 18 / iOS 26 için TrollStore" sunduğunu iddia eden web siteleri aldatmacadır (sahte profil/reklam/zararlı yazılım tuzağıdır).
- **Genel Kullanıcı İçin Gerçekçi mi?** **Hayır.** 2026 yılı itibarıyla güncel iPhone'ların çok büyük bölümü iOS 18 veya iOS 26 çalıştırmaktadır ve Apple artık eski iOS 17.0 sürümlerini imzalamadığı için kullanıcılar sürüm düşüremez. Dolayısıyla TrollStore, İstanbul Ulaşım için gerçekçi bir dağıtım yöntemi değildir.

---

## 7. Paylaşılan veya Sızdırılmış Kurumsal (Enterprise) Sertifikalı Servisler — Neden Kullanılmamalı?

> **Kesin Karar:** Çevrimiçi "ücretsiz IPA signer" siteleri, **Scarlet**, **ESign + paylaşılan/sızdırılmış kurumsal sertifikalar** ve benzeri üçüncü taraf imzalama servisleri İstanbul Ulaşım dağıtımında **önerilmez ve kesinlikle kullanılmamalıdır**. Aşağıda bu kararın teknik, hukuki ve güvenlik kanıtları özetlenmiştir.

### 7.1 Nasıl Çalışırlar?

- **Apple Developer Enterprise Program (ADEP — 299 USD/yıl)**, yalnızca büyük kurumların kendi çalışanlarına şirket içi (in-house) özel uygulamalar dağıtması için tasarlanmıştır; App Store incelemesi ve 100 cihazlık Ad Hoc UDID sınırı yoktur ([Apple Enterprise Program][apple-enterprise]).
- Gri piyasadaki üçüncü taraf mağazalar ve çevrimiçi imzalama servisleri (Scarlet, ESign paketleri, web tabanlı "free IPA signer" portalları), **sızdırılmış, çalınmış veya paravan şirket/D-U-N-S kayıtlarıyla hileli biçimde alınmış kurumsal dağıtım sertifikalarını** kullanarak `.ipa` dosyalarını yeniden imzalar ve `itms-services://` (OTA) bağlantısıyla herkesin telefonuna kurdurur ([MacRumors Enterprise Abuse][macrumors-enterprise], [Lookout eSurv/Exodus Raporu][lookout-enterprise]).

### 7.2 Apple Kurallarına Açık Aykırılık

- Apple Developer Enterprise Program kuralları, kurumsal sertifikaların **kurum çalışanları dışındaki kişilere veya halka açık dağıtım için kullanılmasını kesin olarak yasaklar** ([Apple Enterprise Program][apple-enterprise], [Apple Support Custom Enterprise Apps][apple-enterprise-support]).
- Apple bu kuralı tavizsiz uygular: Ocak 2019'da Facebook'un tüketiciye yönelik "Facebook Research" uygulamasını kurumsal sertifikayla dağıttığı ortaya çıktığında, Apple **Facebook'un tüm kurumsal sertifikalarını derhal iptal etmiş** ve şirketin kendi iç çalışan uygulamaları bile kullanılamaz hâle gelmiştir ([TechCrunch Facebook Enterprise Revoke][tc-fb-revoke], [The Guardian Facebook Revoke][guardian-fb-revoke]).

### 7.3 İptal (Revoke) Sıklığı ve "Kara Liste" Sorunu

- Apple, olağandışı kurulum hacmi veya kötüye kullanım tespit ettiğinde ilgili kurumsal sertifikayı **saatler ila birkaç gün içinde iptal (revoke) eder** ([Apple Support Custom Enterprise Apps][apple-enterprise-support], [MacRumors Enterprise Abuse][macrumors-enterprise]).
- iOS, uygulama açılışında ve arka planda Apple doğrulama sunucularıyla (OCSP / `ppq.apple.com`) sertifika geçerliliğini denetler. Sertifika iptal edildiği anda uygulama **anında açılmaz hâle gelir** (*"Uygulama Doğrulanamıyor"* / *"Uygulama Artık Kullanılamıyor"*).
- Tekrarlı iptal edilen sertifikalarla uğraşmak istemeyen bazı servisler kullanıcılara Apple'ın doğrulama sunucularını engelleyen **"anti-revoke" özel DNS profilleri** kurdurmayı önerir; bu yöntem kırılgan olduğu gibi ciddi bir ağ güvenliği açığı yaratır (aşağıda 7.4).

### 7.4 Kullanıcıya Yönelik Kanıtlanmış Güvenlik Riskleri

1. **Kötü Amaçlı Yazılım ve Değiştirilmiş IPA (Trojan) Enjeksiyonu:**
   - Kullanıcı `.ipa` dosyasını üçüncü taraf bir web imzalayıcıya yüklediğinde veya Scarlet/ESign depolarından indirdiğinde, ikili dosyanın içine reklam yazılımı, kimlik avı ekranı veya casus yazılım (`.dylib`) enjekte edilip edilmediğini doğrulayamaz.
   - Güvenlik araştırmaları, kötüye kullanılan Apple Enterprise sertifikalarının jailbreak'siz iPhone'lara zararlı yazılım bulaştırmak için uzun süredir ana saldırı vektörü olduğunu kanıtlamaktadır:
     - **Palo Alto Networks Unit 42 (*YiSpecter*):** Kurumsal sertifikalarla jailbreak'siz iOS cihazlara bulaşıp gizlice ek uygulama indiren, mevcut uygulamaların yerini alan ve kullanıcı verilerini ele geçiren ilk kapsamlı iOS zararlı yazılım kampanyasını belgelemiştir ([Unit 42 YiSpecter][unit42-yispecter]).
     - **Kaspersky (*AceDeceiver*) & Lookout (*eSurv/Exodus* ve *Goontact*):** Kötüye kullanılan Apple geliştirici ve kurumsal sertifikalarının, App Store denetimini aşarak jailbreak'siz iPhone'lara gözetleme yazılımı (surveillanceware) ve casus yazılım bulaştırmak için oltalama siteleri ve üçüncü taraf imzalama kanallarıyla aktif olarak kullanıldığını raporlamıştır ([Kaspersky AceDeceiver][kaspersky-acedeceiver], [Lookout eSurv/Exodus][lookout-enterprise], [Lookout Goontact][lookout-goontact]).
2. **Güvenilen Kurumsal Sertifika, Yapılandırma Profili (Configuration Profile) ve DNS Riski:**
   - Bir kurumsal uygulamanın çalışması için kullanıcı **`Ayarlar → Genel → VPN ve Aygıt Yönetimi`** ekranından hiç tanımadığı bir şirketin (çoğunlukla paravan veya ele geçirilmiş yabancı firmaların) sertifikasına **"Güven"** vermek zorundadır ([Apple Support Custom Enterprise Apps][apple-enterprise-support]).
   - Pek çok "ücretsiz imzalayıcı" veya "anti-revoke" kılavuzu, kullanıcıya **özel bir DNS / Yapılandırma Profili** (`.mobileconfig`) veya **MDM benzeri profil** yükletir. Güvenilmez bir DNS profili cihazın **tüm alan adı sorgularını (bankacılık, e-Devlet, mesajlaşma dahil)** üçüncü taraf sunuculara yönlendirebilir, trafiği takip edebilir veya oltalama (phishing) sayfalarına saptırabilir.
3. **Veri Kaybı ve Proje İtibarı Riski:**
   - Sertifika iptal edildiğinde kullanıcı uygulamayı silip yeni sertifikayla yeniden kurmak zorunda kalır; bu işlem sırasında iPhone'daki **favori hatlar, duraklar ve uygulama ayarları (IndexedDB / `localStorage`) silinir**.
   - İstanbul Ulaşım kullanıcılarına tanımadıkları bir kurumun sertifikasına ve üçüncü taraf DNS profiline güvenmelerini söylemek hem etik hem güvenlik açısından kabul edilemez.

---

## 8. Ücretsiz Apple ID (Personal Team) ile Çalışmayan / Kısıtlanan Yetenekler

Apple'ın resmi **`Supported capabilities (iOS)`** yetenek matrisine göre ücretsiz Apple Hesabı (Free Provisioning / Personal Team), yalnızca temel geliştirme testleri içindir ve sunucu/portal kaydı gerektiren yetenekleri kapatır ([Apple Supported Capabilities iOS][apple-capabilities], [Apple Account Basics][apple-account]).

### 8.1 Yetenek Matrisi ve İstanbul Ulaşım'a Doğrudan Etkisi

| iOS Yeteneği | Ücretsiz Apple ID (Personal Team) | Ücretli Apple Developer ($99/yıl) | İstanbul Ulaşım (`docs/ios-plan.md` Bölüm 6) Üzerindeki Etkisi |
| --- | --- | --- | --- |
| **Push Notifications (APNs — Uzak Bildirim)** | ❌ **Çalışmaz** (`aps-environment` entitlement ücretsiz profilde verilmez) ([Apple Supported Capabilities][apple-capabilities]) | ✅ Çalışır | Sunucudan canlı hat kesinti/duyuru push bildirimi gönderilemez. |
| **Yerel Bildirimler (`UNUserNotificationCenter` / `@capacitor/local-notifications`)** | ✅ **Çalışır** *(APNs gerektirmez; cihaz içi zamanlayıcı ve konum tetiği)* | ✅ Çalışır | Uygulama içi yaklaşma ve **tahmini iniş alarmı yerel bildirimi** ücretsiz hesapta çalışır. |
| **App Groups (`com.apple.security.application-groups`)** | ❌ **Çalışmaz** *(Ücretsiz hesapta App Group ID kaydı açılamaz)* ([Apple Supported Capabilities][apple-capabilities]) | ✅ Çalışır | **Kritik Etki:** Ana uygulama ile **Favori Ana Ekran Widget'ı (WidgetKit)** arasındaki paylaşılan veri konteyneri kurulamaz; bu nedenle **WidgetKit Ana Ekran Widget'ı ücretsiz hesapta sağlıklı çalışmaz**. *(Ayrıca her Widget Extension 10 App ID kotasından ek App ID tüketir.)* |
| **Arka Plan Konumu (`UIBackgroundModes: location` + CoreLocation)** | ⚠️ **Yerel olarak çalışır** *(Info.plist ayarıdır, ücretli entitlement istemez)*; ancak **7 gün sonunda uygulama kapanınca durur**. | ✅ Çalışır (kesintisiz) | Ön plan ve aktif yolculukta **CoreLocation / `CLBackgroundActivitySession`** arka plan konum takibi teknik olarak test edilebilir. Ancak **sessiz push (`remote-notification`) ile arka plan uyandırma** ❌ çalışmaz ([Apple Background Modes][apple-bgmodes]). |
| **Live Activities (`ActivityKit`)** | ⚠️ **Kısıtlı / Pratikte Sorunlu** *(Ayrı Widget Extension target'ı ek App ID harcar; App Group olmadan veri paylaşımı ve APNs ile Push-to-Start / uzaktan güncelleme ❌ çalışmaz)* | ✅ Tam çalışır | Ücretsiz test `.ipa`'sında Kilit Ekranı Live Activity hedefi **dahil edilmemelidir** (imzalama hatası ve App ID israfı yaratır). |
| **Associated Domains (Universal Links)** | ❌ **Çalışmaz** ([Apple Supported Capabilities][apple-capabilities]) | ✅ Çalışır | `https://istanbul-ulasim.pages.dev` linklerinin doğrudan yerel uygulamada açılması çalışmaz. |
| **iCloud (CloudKit / Key-Value Sync)** | ❌ **Çalışmaz** ([Apple Supported Capabilities][apple-capabilities]) | ✅ Çalışır | Favorilerin iCloud üzerinden cihazlar arası senkronizasyonu yapılamaz (yerel depolama çalışır). |
| **Critical Alerts / CarPlay / Apple Pay / Sign in with Apple / Network Extensions** | ❌ **Çalışmaz** ([Apple Supported Capabilities][apple-capabilities]) | ✅ Çalışır *(Critical Alerts & CarPlay ek Apple onayı gerektirir)* | Mevcut kapsamda zorunlu değildir; iniş alarmında özel onay gerektirmeyen `.timeSensitive` yerel bildirim kullanılır. |
| **Standart WebView, Ağ (HTTPS), Ön Plan GPS (`@capacitor/geolocation`), Durum Çubuğu (`@capacitor/status-bar`), Çevrimdışı Depolama** | ✅ **Tam Çalışır** | ✅ Tam Çalışır | İstanbul Ulaşım'ın tüm çekirdek özellikleri (canlı İETT/Metrobüs/Metro/Marmaray/Vapur, rota planlayıcı, favoriler, çevrimdışı raylı şema) eksiksiz çalışır. |

### 8.2 İmzasız `.ipa` Paketleme Kuralı

Ücretsiz Apple ID ile yan yükleme sırasında imza hatası alınmaması için, ücretsiz dağıtılacak `.ipa` derlemesi:
- **App Groups**, **Push Notifications**, **Associated Domains** ve **iCloud** yetkilerini (`.entitlements`) içermemelidir.
- **Widget Extension / Live Activity Extension** gibi ek uygulama uzantılarını içermemelidir (böylece yalnızca **1 App ID** tüketir ve 10 App ID kotasını doldurmaz).

---

## 9. Teknik Bilgisi Olmayan iPhone Kullanıcısı İçin Adım Adım Türkçe Kurulum Kılavuzu

> **Başlamadan Önce Önemli Bilgilendirme (Kullanıcıya Özet)**
> - İstanbul Ulaşım'ın bu iPhone sürümü **ücretsiz test sürümüdür** (App Store'da değildir).
> - Apple kuralları gereği kurulum için **ilk seferde bir bilgisayar (Windows veya Mac)** ve USB kablo gerekir.
> - Kurulan uygulama **7 gün** çalışır; 7 gün dolmadan 10 saniyelik bir yenileme yapmanız gerekir (favorileriniz ve ayarlarınız silinmez).
> - **Güvenlik İpucu:** Kurulumda kendi ücretsiz Apple Hesabınız (Apple ID) istenir. İsterseniz ana iCloud hesabınız yerine bu işlem için ücretsiz **yedek bir Apple Hesabı** kullanabilirsiniz.
> - *Eğer haftada bir yenileme ile uğraşmak istemiyorsanız, hiç kurulum yapmadan Safari'den **`https://istanbul-ulasim.pages.dev`** adresini açıp **Paylaş → Ana Ekrana Ekle** diyerek süresiz kullanabilirsiniz.*

---

### Yöntem A (Önerilen): SideStore ile Kurulum *(İlk Kurulumdan Sonra Bilgisayar Gerekmez)*

Bu yöntemle bilgisayara yalnızca **bir kez** bağlanırsınız; sonraki haftalık yenilemeleri ve yeni güncellemeleri doğrudan iPhone'unuzdan tek dokunuşla yaparsınız ([SideStore Install Docs][sidestore-install]).

#### Bölüm 1 — Bilgisayarda İlk Kurulum (Yalnızca 1 Kez)
1. Bilgisayarınıza (Windows, Mac veya Linux) SideStore'un resmi kurulum yardımcısı **`iloader`** aracını indirin (`https://docs.sidestore.io/docs/installation/install` sayfasındaki resmi bağlantıdan).
   - *Windows kullanıcıları için:* Bilgisayarınızda Microsoft Store'dan kurulmuş iTunes varsa kaldırın; Apple'ın web sitesinden indirilen sürücü/iTunes kurulu olmalıdır.
2. iPhone'unuzu USB kablosu ile bilgisayara bağlayın. iPhone ekranında **"Bu Bilgisayara Güvenilsin mi?"** uyarısı çıkarsa **"Güven"** deyip ekran şifrenizi girin.
3. Bilgisayarda **`iloader`** uygulamasını açın, ücretsiz **Apple Hesabınız** ile giriş yapın ve **SideStore** kurulumunu başlatın.
4. Kurulum bittiğinde **`iloader`** içindeki eşleştirme (pairing) adımını tamamlayın — bu işlem SideStore'un bilgisayar olmadan yenileme yapabilmesi için gerekli dosyayı iPhone'unuza kaydeder.

#### Bölüm 2 — iPhone'da Güven ve Geliştirici Modunu Açma
1. iPhone'da **Ayarlar → Genel → VPN ve Aygıt Yönetimi** menüsüne girin.
2. **"Geliştirici Uygulaması"** başlığı altında kendi e-posta adresinize dokunun, **"… Güven"** seçeneğine ve ardından tekrar **"Güven"** düğmesine dokunun.
3. Şimdi **Ayarlar → Gizlilik ve Güvenlik** menüsüne girin, en alta kaydırın ve **Geliştirici Modu** seçeneğine dokunun ([Apple Developer Mode][apple-devmode]).
4. **Geliştirici Modu** anahtarını açın; iPhone yeniden başlatma isteyecektir, **"Yeniden Başlat"** deyin.
5. Telefon açılıp kilidi kaldırdığınızda gelen uyarıda **"Etkinleştir"** deyin ve telefon parolanızı girin.

#### Bölüm 3 — Yerel Yenileme Uygulamasını (LocalDevVPN) Kurma
1. iPhone'unuzda normal **App Store**'u açın ve ücretsiz **LocalDevVPN** uygulamasını indirin ([SideStore Prerequisites][sidestore-prereq]).
   - *Not: Bu uygulama internet trafiğinizi başka bir ülkeye veya sunucuya göndermez; yalnızca SideStore'un telefon içinde kendi kendine yenileme yapması için çalışır.*
2. **LocalDevVPN** uygulamasını açın ve **Bağlan (Connect)** düğmesine dokunarak açık hâle getirin (iOS VPN izni isterse "İzin Ver" deyin).

#### Bölüm 4 — İstanbul Ulaşım'ı Tek Tıkla Kurma
1. iPhone'unuzun **Wi-Fi** ağına bağlı olduğundan ve **LocalDevVPN**'in açık olduğundan emin olun.
2. Ana ekrandaki **SideStore** uygulamasını açın; sağ alttaki **Ayarlar (Settings)** sekmesinden ilk kurulumda kullandığınız **aynı Apple Hesabı** ile giriş yapın.
3. Bizim paylaştığımız tek tık bağlantısına dokunun *(veya SideStore → **Sources (Kaynaklar)** → sağ üstteki **`+`** simgesine dokunup kaynak adresini yapıştırın)*:
   - Kaynak adresi: `https://istanbul-ulasim.pages.dev/altstore-source.json`
4. Listede görünen **İstanbul Ulaşım** uygulamasının yanındaki **Ücretsiz / İndir (FREE)** düğmesine dokunun.
5. Kısa bir kurulum sonrasında **İstanbul Ulaşım** simgesi ana ekranınızda belirecektir. Kurulum bittiğinde isterseniz LocalDevVPN'i kapatabilirsiniz.

#### Bölüm 5 — Her 7 Günde Bir Yenileme (10 Saniye, Bilgisayarsız)
1. Haftada bir kez (ör. her Pazar akşamı) iPhone'unuz Wi-Fi'a bağlıyken **LocalDevVPN**'i açın.
2. **SideStore** uygulamasını açın, **My Apps (Uygulamalarım)** sekmesine girin.
3. Üstteki **"Refresh All (Tümünü Yenile)"** düğmesine dokunun. Sayaçların tekrar **"7 gün"** olduğunu görünce işlemi kapatabilirsiniz.
4. *(Yeni sürüm çıktığında SideStore'daki **Updates** bölümünden tek dokunuşla güncelleyebilirsiniz; favorileriniz korunur.)*

---

### Yöntem B (Alternatif — En Az Adım): Sideloadly ile Kurulum *(PC/Mac Yanındaysa)*

Bilgisayarınızı sık kullanıyorsanız ve iPhone'a ek uygulama (SideStore + LocalDevVPN) kurmak istemiyorsanız **Sideloadly** en kısa yoldur ([Sideloadly][sideloadly-home]):

1. **Windows Kullanıcıları İçin Ön Hazırlık:** Microsoft Store'da kurulu **iTunes** ve **iCloud** varsa kaldırın; `https://sideloadly.io` sayfasındaki bağlantılardan Apple'ın doğrudan web sürümlerini kurun. *(Mac kullanıcılarında bu adım gerekmez.)*
2. `https://sideloadly.io` adresinden bilgisayarınıza **Sideloadly**'yi indirip kurun.
3. İstanbul Ulaşım'ın **GitHub Releases** sayfasından en son **`IstanbulUlasim-unsigned.ipa`** dosyasını bilgisayarınıza indirin.
4. iPhone'unuzu USB kablo ile bilgisayara bağlayın (telefonda **"Güven"** deyin).
5. **Sideloadly**'yi açın:
   - Sol üstteki **IPA** kutusuna indirdiğiniz `IstanbulUlasim-unsigned.ipa` dosyasını sürükleyip bırakın.
   - **Apple ID** kutusuna ücretsiz Apple Hesabı e-postanızı yazın.
   - *(Önerilen)* **Advanced Options** altında **"Automatic Refresh"** seçeneğinin işaretli olduğundan emin olun.
   - **Start** düğmesine basın; istenirse Apple Hesabı parolanızı ve 2 faktörlü doğrulama kodunu girin.
6. Kurulum bittikten sonra iPhone'da **Ayarlar → Genel → VPN ve Aygıt Yönetimi** → e-postanıza dokunup **"Güven"** deyin ve (ilk kez yapıyorsanız) **Ayarlar → Gizlilik ve Güvenlik → Geliştirici Modu**'nu açıp telefonu yeniden başlatın.
7. **Haftalık Yenileme:** Bilgisayarınız açık ve iPhone ile aynı Wi-Fi ağındayken Sideloadly arka planda uygulamayı otomatik yeniler; yenilenmezse iPhone'u USB ile bağlayıp tekrar **Start** demeniz yeterlidir.

---

## 10. Bizim Tarafta Yapılacak İşlerin Listesi (Uygulama Fazı İçin)

> *Bu araştırma görevinde uygulama koduna veya `.github/` dizinine dokunulmamıştır. Aşağıdaki iş kalemleri, ücretsiz iOS `.ipa` dağıtımını devreye alacağımız uygulama fazı için hazır uygulama planıdır.*

### Öncelik P0 — İmzasız IPA ve Otomatik Yayın Hattı
1. **Capacitor iOS Platformunu Ekleme (`package.json`, `ios/`):**
   - `npm i -D @capacitor/ios@^8.6.3` ve `npx cap add ios` (varsayılan SPM ile) çalıştırılıp `ios/` klasörü depoya eklenmeli.
   - `ios/App/App/Info.plist` dosyasına `NSLocationWhenInUseUsageDescription` (Türkçe/İngilizce açıklamalı) eklenmeli; ücretsiz Apple ID ile çakışacak hiçbir ücretli entitlement (`App Groups`, `Push Notifications`, `Associated Domains`, `iCloud`) eklenmemeli.
   - `docs/ios-plan.md` Bölüm 8 (P2-9)'da tespit edilen `src/core/bridge.js` iOS düzeltmeleri (`Bridge.http` User-Agent ve `Bridge.saveFile` iOS fallback) yapılmalı.
2. **GitHub Actions İmzasız IPA Workflow'u (`.github/workflows/ios-unsigned-ipa.yml`):**
   - Bölüm 3.4'teki `macos-26` + Node 22 + `CODE_SIGNING_ALLOWED=NO` + manuel `Payload/` paketleme akışı eklenmeli.
   - Depo görünürlüğü kontrol edilmeli: **Public** yapılırsa `macos-26` koşucusu **0 USD sınırsız** olur; **Private** kalacaksa yalnızca `v*` etiketleri ve manuel `workflow_dispatch` ile çalıştırılarak aylık 200 gerçek macOS dk ücretsiz kotası korunmalı.
3. **GitHub Releases Yayın Akışı:**
   - Her `vX.Y.Z` etiketinde `IstanbulUlasim-unsigned.ipa` dosyası otomatik olarak GitHub Release varlığına eklenmeli; sürüm notlarına hem doğrudan `.ipa` indirme linki hem de tek tıkla SideStore/AltStore kaynak ekleme linki konulmalı.
4. **AltStore / SideStore `source.json` Dosyası ve Otomatik Güncelleme:**
   - `public/altstore-source.json` (böylece Cloudflare Pages üzerinden doğrudan `https://istanbul-ulasim.pages.dev/altstore-source.json` adresinde, yüksek erişilebilirlikle sunulur) dosyası Bölüm 4.3'teki şemayla oluşturulmalı.
   - Release workflow'una `jq` tabanlı bir adım eklenerek yeni sürümün `version`, `buildVersion`, `date`, `downloadURL`, `size` (bayt) ve `sha256` değerleri `versions` dizisinin başına (`index 0`) otomatik yazılmalı.

### Öncelik P1 — Kullanıcı Deneyimi ve Bakım
5. **Ücretsiz Kurulum Sayfası / README Bölümü:**
   - Bölüm 9'daki Türkçe kurulum kılavuzu proje `README.md` veya `https://istanbul-ulasim.pages.dev` altında erişilebilir bir yardım sayfasına dönüştürülmeli; sayfa içine tıklanabilir **`sidestore://source?url=...`** ve **`https://altstore.io/source/...`** butonları eklenmeli.
6. **Ekran Görüntüsü ve İkon Varlıkları:**
   - `source.json` içindeki `iconURL` (`public/icons/icon-512.png` hazır) ve `screenshotURLs` (en az 2–3 iPhone ekran görüntüsü) eksiksiz barındırılmalı.
7. **Gelecekte Widget/Push Eklenirse Çift Derleme Hedefi:**
   - İleride ücretli Apple Developer Program'a geçilip WidgetKit (`App Groups`) veya Push (`APNs`) eklenirse, ücretsiz imzasız `.ipa` workflow'u için uzantısız/entitlement'sız ayrı bir Xcode şeması (veya strip adımı) korunmalıdır; aksi halde ücretsiz Apple ID kullanıcıları 10 App ID veya App Group imzalama hatası alır.

---

## 11. Kaynakça (Doğrulanmış Bağlantılar)

1. **GitHub Docs — GitHub Actions Faturalandırma ve macOS 10× Dakika Çarpanı:** [GitHub Actions Billing][gh-billing]
2. **GitHub Docs — GitHub-hosted Runners (Public Repo Ücretsiz Standart Koşucular):** [GitHub-hosted Runners][gh-runners]
3. **GitHub — Runner Images (`macos-15`, `macos-26`, Xcode Sürümleri):** [actions/runner-images][gh-runner-images]
4. **Capacitor 8 — Resmi Yükseltme (Xcode 26, iOS 15, SPM) ve Ortam Kurulumu:** [Capacitor 8 Upgrade Guide][cap-8] · [Capacitor Environment Setup][cap-env]
5. **Çalışan İmzasız `.ipa` GitHub Örnek Depoları:** [FWiiii/toss (Capacitor 8 + Vite)][repo-toss] · [knightmarehs/DynastyReforge (Capacitor)][repo-dynasty] · [nab138/GearGlimpse (Ionic/Capacitor)][repo-gearglimpse]
6. **SideStore — Resmi Site, Kurulum, Ön Koşullar (`LocalDevVPN`), Sorun Giderme ve Kaynak Kodu:** [SideStore][sidestore-home] · [Installation Guide][sidestore-install] · [Prerequisites][sidestore-prereq] · [Troubleshooting][sidestore-troubleshoot] · [SideStore GitHub][gh-sidestore] · [nab138/iloader][gh-iloader] · [LiveContainer GitHub][gh-livecontainer]
7. **AltStore — Resmi Site, SSS (7 Gün / 3 Uygulama / 10 App ID) ve `source.json` Şeması:** [AltStore][altstore-home] · [AltStore FAQ][altstore-faq] · [Make a Source (v2 JSON)][altstore-source]
8. **Sideloadly — Resmi Site (Windows/macOS, Wi-Fi Daemon, iTunes/iCloud Koşulları):** [Sideloadly][sideloadly-home]
9. **Feather — Açık Kaynak Cihaz Üstü İmzalayıcı (`.p12` + `.mobileprovision` Gereksinimi):** [khcrysalis/Feather][gh-feather]
10. **Apple Developer — Geliştirici Modu (iOS 16–26):** [Enabling Developer Mode on a Device][apple-devmode]
11. **Apple Developer — Ücretsiz Hesap (Personal Team) ve Desteklenen iOS Yetenekleri Matrisi:** [Supported Capabilities (iOS)][apple-capabilities] · [About Your Developer Account][apple-account] · [Background Execution / Modes][apple-bgmodes]
12. **Apple — AB (DMA) Alternatif Uygulama Pazarları, Uygunluk, 30 Gün Kuralı ve Notarization:** [About Alternative App Distribution (Apple Support)][apple-alt-support] · [Changes for Apps in the EU][apple-eu-marketplaces] · [Operating an Alternative App Marketplace in the EU][apple-eu-ops]
13. **TrollStore — Resmi GitHub Deposu ve Desteklenen iOS Sürümleri Tablosu:** [opa334/TrollStore][gh-trollstore]
14. **Apple Developer Enterprise Program Kuralları ve Özel Kurumsal Uygulama Güveni:** [Apple Developer Enterprise Program][apple-enterprise] · [Install Custom Enterprise Apps on iOS (Apple Support)][apple-enterprise-support]
15. **Kurumsal Sertifika Kötüye Kullanımı, İptal (Revoke) ve Güvenlik Kanıtları:** [Palo Alto Networks Unit 42 — YiSpecter][unit42-yispecter] · [Kaspersky — AceDeceiver][kaspersky-acedeceiver] · [Lookout — eSurv/Exodus iOS Surveillanceware][lookout-enterprise] · [Lookout — Goontact iOS Spyware][lookout-goontact] · [TechCrunch — Facebook Research & Apple Enterprise Certificate (2019)][tc-fb-revoke] · [The Guardian — Apple Revokes Facebook Developer Certificate][guardian-fb-revoke] · [MacRumors — Enterprise Developer Program Hacked Apps Abuse][macrumors-enterprise]

[gh-billing]: https://docs.github.com/en/billing/concepts/product-billing/github-actions
[gh-runners]: https://docs.github.com/en/actions/reference/runners/github-hosted-runners
[gh-runner-images]: https://github.com/actions/runner-images
[cap-8]: https://capacitorjs.com/docs/updating/8-0
[cap-env]: https://capacitorjs.com/docs/getting-started/environment-setup
[repo-toss]: https://github.com/FWiiii/toss
[repo-dynasty]: https://github.com/knightmarehs/DynastyReforge
[repo-gearglimpse]: https://github.com/nab138/GearGlimpse
[sidestore-home]: https://sidestore.io/
[sidestore-install]: https://docs.sidestore.io/docs/installation/install
[sidestore-prereq]: https://docs.sidestore.io/docs/installation/prerequisites
[sidestore-troubleshoot]: https://docs.sidestore.io/docs/troubleshooting/
[gh-sidestore]: https://github.com/SideStore/SideStore
[gh-iloader]: https://github.com/nab138/iloader
[gh-livecontainer]: https://github.com/LiveContainer/LiveContainer
[altstore-home]: https://altstore.io/
[altstore-faq]: https://faq.altstore.io/
[altstore-source]: https://faq.altstore.io/developers/make-a-source
[sideloadly-home]: https://sideloadly.io/
[gh-feather]: https://github.com/khcrysalis/Feather
[apple-devmode]: https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device
[apple-capabilities]: https://developer.apple.com/help/account/reference/supported-capabilities-ios/
[apple-account]: https://developer.apple.com/help/account/basics/about-your-developer-account
[apple-bgmodes]: https://developer.apple.com/documentation/xcode/configuring-background-execution-modes
[apple-alt-support]: https://support.apple.com/HT214085
[apple-eu-marketplaces]: https://developer.apple.com/support/marketplaces-in-the-eu/
[apple-eu-ops]: https://developer.apple.com/support/alternative-app-marketplace-in-the-eu/
[gh-trollstore]: https://github.com/opa334/TrollStore
[apple-enterprise]: https://developer.apple.com/programs/enterprise/
[apple-enterprise-support]: https://support.apple.com/HT204460
[unit42-yispecter]: https://unit42.paloaltonetworks.com/yispecter-first-ios-malware-that-attacks-non-jailbroken-apple-ios-devices-by-abusing-private-apis/
[kaspersky-acedeceiver]: https://www.kaspersky.com/blog/acedeceiver-malware/11684/
[lookout-enterprise]: https://www.lookout.com/threat-intelligence/article/phishing-sites-distributing-ios-android-surveillanceware
[lookout-goontact]: https://www.lookout.com/threat-intelligence/article/new-spyware-used-by-sextortionists-ios-android-blackmail
[tc-fb-revoke]: https://techcrunch.com/2019/01/29/facebook-project-atlas-research-vpn-apple-enterprise-certificate/
[guardian-fb-revoke]: https://www.theguardian.com/technology/2019/jan/31/apple-revokes-facebook-developer-certificate-internal-apps-research
[macrumors-enterprise]: https://www.macrumors.com/2019/02/13/enterprise-developer-program-hacked-apps/
