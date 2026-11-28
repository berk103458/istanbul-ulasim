# iOS TestFlight — Mac Olmadan Codemagic ile Derleme (Faz 8C-2)

Bu belge, **İstanbul Ulaşım** iOS uygulamasını (Capacitor 8 + Vite web derlemesi)
**Mac olmadan**, Codemagic'in bulut macOS makinelerinde (`mac_mini_m2`, Xcode 26+,
Node 22) derleyip **TestFlight**'a yüklemek için gereken adımları sırayla anlatır.

- **Bundle ID (appId):** `com.berk.istanbululasim` — `capacitor.config.json` ile aynıdır.
- **Görünen ad:** `İstanbul Ulaşım`
- **Minimum iOS sürümü:** **15.0**
- **Capacitor paketi:** `@capacitor/ios` `^8.6.3` (mevcut Capacitor 8 sürümüyle eşleşir)
- **CI dosyası:** depo kökündeki [`codemagic.yaml`](../codemagic.yaml), `ios-testflight` workflow'u
- **iOS projesi:** `ios/` klasörü (`npx cap add ios`, Swift Package Manager)

## Gizli bilgi kuralı

Depoya **hiçbir** Apple anahtarı, `.p8`, sertifika (`.p12`), provisioning profile
(`.mobileprovision`), API Key, Issuer ID/Key ID **değeri konulmaz**. Tüm gizli
değerler **Codemagic ortam değişkeni (secret)** veya **entegrasyon adı** olarak
Codemagic arayüzünde saklanır. `codemagic.yaml` yalnızca entegrasyon **adını**
referans eder. `.p8` dosyasını **indirdiğiniz klasöre koymayın**, sürüm kontrolüne
eklemeyin ve ekran görüntüsünde paylaşmayın.

---

## Sıralı Kullanıcı Adımları

### Adım 1 — Apple Developer Program kaydı

1. Bir **Apple ID**'niz olmadıysa [appleid.apple.com](https://appleid.apple.com) üzerinden oluşturun.
2. [Apple Developer Program](https://developer.apple.com/programs/enroll/) sayfasına gidin.
3. **Enroll** (Kaydol) → kişisel (Individual) veya kurumsal (Organization) seçin.
   - Kurumsal kayıt için **D-U-N-S numarası** ve yasal varlık doğrulaması gerekir.
4. **99 USD/yıl** ücretini ödeyin. Ücretsiz Apple ID ile TestFlight **kullanılamaz**.
5. Kaydın **aktif** olduğunu [developer.apple.com/account](https://developer.apple.com/account) üzerinden doğrulayın.

> Kurumsal hesaplarda App Store Connect kullanıcı rolleri atanır; kullanılacak
> hesabın en az **App Manager** yetkisi olmalıdır.

### Adım 2 — App Store Connect'te uygulama kaydı (bundle id)

1. [App Store Connect](https://appstoreconnect.apple.com) → **Apps** → **+** → **New App**.
2. **Platform:** iOS; **Name:** `İstanbul Ulaşım`.
3. **Bundle ID:** listeden **`com.berk.istanbululasim`** seçin (yoksa Apple Developer
   Portal'da **Certificates, IDs & Profiles → Identifiers → +** ile aynı ID'yi önce oluşturun).
   Bu değer `capacitor.config.json` içindeki `appId` ve `ios/App/App.xcodeproj`
   `PRODUCT_BUNDLE_IDENTIFIER` ile **birebir aynı olmalıdır**.
4. **SKU:** benzersiz bir dahili kod girin (örn. `istanbul-ulasim-ios`).
5. **Create**. Uygulama kaydı (app record) olmadan yayınlama/TestFlight yapılamaz.
   İlk derleme öncesi App Store Connect'in **Privacy Policy URL**, **category**,
   **screenshots** gibi alanları sonradan doldurmanız gerekebilir.

### Adım 3 — App Store Connect API Key (.p8) oluşturma

1. App Store Connect → **Users and Access** → **Integrations** → **App Store Connect API**
   (veya doğrudan [appstoreconnect.apple.com/access/integrations/api](https://appstoreconnect.apple.com/access/integrations/api)).
2. **+** (Generate API Key) → bir **Name** verin (örn. `Codemagic`).
3. **Access:** **App Manager** seçin.
4. **Generate**.
5. **Download API Key** ile **`AuthKey_<KEYID>.p8`** dosyasını indirin.
   ⚠️ **.p8 yalnızca bir kez indirilebilir**; kaybederseniz yeni key oluşturun.
6. Not alın:
   - **Issuer ID** — sayfanın üstündeki UUID (tüm key'ler için ortak),
   - **Key ID** — key satırındaki alfanümerik kimlik.
7. Bu üçünü (`Key ID`, `Issuer ID`, `.p8` dosyası) **gizli** saklayın; repo'ya eklemeyin.

### Adım 4 — Codemagic hesabı ve GitHub bağlantısı

1. [codemagic.io](https://codemagic.io) → **Sign up**. **500 ücretsiz macOS dakikası/ay**
   (Mac mini M2) ile başlanır; kota aşımı kullandıkça ücretlendirilir.
2. **GitHub** bağlantısını yetkilendirin (GitHub OAuth; Codemagic'e repo erişimi verin).
3. Depoyu ekleyin: **Add application → GitHub → `istanbul-ulasim`** (`berk103458/istanbul-ulasim`).
   CI yapılandırması olarak **codemagic.yaml** seçin; kökteki `codemagic.yaml` otomatik algılanır.
4. **App Store Connect API Key entegrasyonu** (gizli değerler burada saklanır):
   **Team settings → Team integrations → Developer Portal → Add key** (takım yöneticisi gerekir):
   - **App Store Connect API key name:** `app_store_connect_api_key`
     (bu ad `codemagic.yaml` içindeki `integrations.app_store_connect` ile **aynı olmalı**; gizli değil),
   - **Issuer ID:** Adım 3'teki Issuer ID,
   - **Key ID:** Adım 3'teki Key ID,
   - **API key:** Adım 3'te indirilen **`.p8`** dosyasını yükleyin (**Choose a .p8 file**),
   - **Save**.
5. (İmzalama otomatiktir.) `xcode-project use-profiles`, bu API key ile Apple Developer
   Portal'dan **App Store Connect distribution sertifikası ve provisioning profile'ı
   otomatik çeker/üretir**; manuel `.p12`/`.mobileprovision` yükleme **gerekmez**.
   `codemagic.yaml` `ios_signing.distribution_type: app_store` +
   `bundle_identifier: com.berk.istanbululasim` kullanır.
   - *Alternatif:* API key'i secret ortam grubunda `APP_STORE_CONNECT_PRIVATE_KEY`,
     `APP_STORE_CONNECT_KEY_IDENTIFIER`, `APP_STORE_CONNECT_ISSUER_ID` olarak saklayıp
     `codemagic.yaml` içindeki (yorumlanmış) örnekteki gibi referanslayabilirsiniz;
     `auth: integration` yerine `api_key/key_id/issuer_id` kullanılır. Değer repo'ya girilmez.

### Adım 5 — İlk derleme

1. Kodunuzu `main` (veya `ios-testflight` trigger'ını içeren branch) üzerine **commit** edip push'layın.
   CI `triggering` kuralı `main` push'unu dinler; ayrıca Codemagic'ten **Start new build**
   ile elle başlatabilirsiniz.
2. Codemagic `ios-testflight` workflow'u şunları çalıştırır:
   ```bash
   npm ci
   npm run build
   npx cap sync ios
   xcode-project use-profiles      # otomatik imzalama
   xcode-project build-ipa         # .ipa üret
   ```
   ve `publishing.app_store_connect.submit_to_testflight: true` ile **TestFlight'a yükler**.
3. **Makine:** `instance_type: mac_mini_m2`, `xcode: latest` (Xcode 26 veya daha yeni; Capacitor 8
   Xcode 26.0+ ister), `node: 22`. Bu komutlar için **yerel Mac gerekmez**.
4. Derleme **~6–12 dk** sürer. Log'da hata alırsanız:
   - Bundle ID uyuşmazlığı → Adım 2/3'te `com.berk.istanbululasim`'ı kontrol edin.
   - İmzalama hatası → Adım 4 API key yetkisi (App Manager) + bundle id eşleşmesi.
   - `npm ci` hatası → `package-lock.json` güncel mi (`npm install` sonrası commit).
5. **App Store Connect** → **Apps → İstanbul Ulaşım → TestFlight** bölümünde derleme
   işlenmesini (Processing) bekleyin. TestFlight'a **ilk** gönderim için App Store Connect'te
   gizlilik (privacy) ve uyumluluk bilgilerinin tamamlanmış olması gerekebilir.
   ⚠️ Yeniden yüklerken **build number'ı artırın** (`CFBundleVersion`); aynı sürüm + build
   numarası Apple tarafından reddedilir.
6. iOS uygulaması, web derlemesini (`dist/`) saran bir Capacitor kabuğudur; konum için
   `NSLocationWhenInUseUsageDescription` (Türkçe) `ios/App/App/Info.plist`'te tanımlıdır,
   minimum iOS **15.0**'dır.

### Adım 6 — TestFlight: iç test daveti (Internal Testing)

1. App Store Connect → **TestFlight** → **Internal Testing** → yeni grup oluşturun (örn. `İç Test`).
2. **App Store Connect kullanıcılarını** ekleyin: aynı Apple Developer/App Store Connect
   hesabındaki kullanıcılar (en fazla **100** iç test kullanıcısı). Kullanıcının rolünün
   **App Manager / Developer / Marketing** vb. uygun olması gerekir.
3. Derlemeyi gruba **Add Build** ile ekleyin.
4. **İç test için Beta App Review GEREKMEZ**; derleme işlendikten sonra kullanılabilir.
5. **Davet:** eklenen kullanıcılara Apple **e-posta bildirimi** gider; tester'lar iPhone/iPad'de
   **TestFlight** uygulamasını ([App Store'dan indir](https://apps.apple.com/app/testflight/id899247664))
   kurup uygulamayı açar. **İç test davet bağlantısı**, App Store Connect'te ilgili iç test
   grubunun/davetin **TestFlight** sayfasından (tester'a gönderilecek davet/link bilgisi)
   kopyalanır. Kişisel kullanıcı bildirimleri **TestFlight → Internal Testing** altında izlenir.

### Adım 7 — TestFlight: dış test davet bağlantısı (External Testing)

1. App Store Connect → **TestFlight** → **External Testing** → yeni grup oluşturun (örn. `Dış Test`).
2. Tester ekleyin: **e-posta adresiyle** davet veya...
3. **Public Link / davet bağlantısı:** grup için **Public Link**'i etkinleştirin
   (**Enable Public Link**); üretilen **dış test davet bağlantısını kopyalayıp** paylaşın.
   - Bağlantı App Store Connect → TestFlight → ilgili dış test grubu → **Public Link**
     bölümünden alınır (`https://testflight.apple.com/join/XXXXXXXX` biçiminde).
   - E-posta davetinde gönderilen bağlantı ile aynıdır; tester bağlantıya dokunup
     TestFlight'ta uygulamayı kurar. Dış test en fazla **10.000** kullanıcı.
4. **Beta App Review:** bir sürümün dış teste ilk gönderilen derlemesi Apple **Beta App Review**
   incelemesinden geçer; aynı sürümdeki sonraki derlemeler çoğu zaman tam inceleme gerektirmez.
   Başvuruların ~**%50'si 24 saat**, ~**%90'ı 48 saat** içinde incelenir.
   İnceleme için dış testte **iletişim bilgisi + test notu (What to Test)** gerekir.
5. Public Link'i kiminle paylaşmak istediğinizi siz seçersiniz; gizli bilgi içermez ama
   dış teste açmadan önce **Beta App Review**'u bekleyin.

### TestFlight'a erişim notu

Tester'ların telefonunda **TestFlight** uygulaması kurulu olmalı; daveti kabul edip
uygulamayı indirir. Her TestFlight derlemesi yüklendikten **90 gün** sonra sona erer.

---

## Sorun giderme

- **`export-unavailable` / kaydetme:** iOS native `FileExport` eklentisi yoksa uygulama
  web/share yoluna düşer; `Bridge.saveFile` iOS davranışı bkz. `src/core/bridge.js`.
- **SPM:** iOS projesi Swift Package Manager kullanır; derleme **macOS** üzerinde
  Codemagic'te yapılır. Windows'ta `npx cap sync ios` çalışır, Xcode build çalışmaz.
- **Minimum iOS:** `ios/App/App.xcodeproj` `IPHONEOS_DEPLOYMENT_TARGET = 15.0`,
  `CapApp-SPM` `.iOS(.v15)`.
- **Konum:** `NSLocationWhenInUseUsageDescription` Türkçe metinli; iOS'ta
  `App.backButton`/`App.exitApp` çağrılmaz (`src/app/platformEvents.js`).

## Yerel geliştirme özeti (Mac'siz hazırlık)

Sürüm için `package.json` içindeki `version` ve `appBuild` alanlarını güncelleyin. `npx cap sync ios`, Xcode sürüm ayarlarını bu alanlardan üretir.

```bash
npm ci
npm run build
npx cap sync ios        # web assets + SPM; Xcode build için macOS/Codemagic gerekir
npx cap sync android    # Android yolu etkilenmez
```

> Bu fazda kod sadece hazırlıktır; `git push`, PR ve merge ayrıca yapılır.
