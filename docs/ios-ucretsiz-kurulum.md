# İstanbul Ulaşım iOS — Ücretsiz (İmzasız) Kurulum Rehberi

Bu rehber, **Apple Developer hesabı ödemeden** (99 USD/yıl ücret yok) **İstanbul Ulaşım**
iOS uygulamasını iPhone'unuza kurmak için hazırlanmıştır. Teknik bilgi gerekmez;
her adım sıra sıra anlatılmıştır.

- **Uygulama adı:** İstanbul Ulaşım
- **Paket kimliği (Bundle ID):** `com.berk.istanbululasim`
- **Sürüm:** 1.1 (derleme 2)
- **Dosya:** [IstanbulUlasim.ipa](https://istanbul-ulasim.pages.dev/ios/IstanbulUlasim.ipa) (imzasız IPA)
- **İmzalama:** Bu dosya **Apple tarafından imzalanmamıştır**; kurulumu kendi
  **ücretsiz Apple ID'nizle**, bilgisayarda **Sideloadly** ile (veya bilgisayarsız
  **SideStore** ile) yaparsınız.

> ⚠️ **Uyarı:** Uygulamayı kurmak için **sizin kendi Apple ID'niz** kullanılır.
> Apple ID e-postanızı ve şifrenizi **yalnızca Apple'ın kendi sitesine ve
> Sideloadly'ye** girin; başka hiçbir siteye vermeyin.

---

## Bilmeniz gerekenler (kısaca)

- **Ücretsiz Apple ID yeterlidir.** Apple Developer Program'a (99 USD/yıl) gerek yok.
  Ücretsiz hesapla kurulan uygulamaların imzası **7 gün** geçerlidir; her hafta
  yenilemeniz gerekir (aşağıya bakın).
- **7 gün kuralı:** Ücretsiz Apple ID ile kurulan her uygulamanın imzası 7 gün
  sonra düşer; uygulama açılmaz. Tekrar kurarsanız (yenilerseniz) sayaç sıfırlanır.
- **3 uygulama sınırı:** Ücretsiz Apple ID ile aynı anda **en fazla 3** yan yana
  yüklü (7 günlük imzalı) uygulamanız olabilir. 4. bir uygulama kurmak isterseniz
  önce eski uygulamalardan birini kaldırmanız gerekir.
- **Paylaşılan sertifika kullanan "ücretsiz imzalama" siteleri önerilmez.**
  Bu tür siteler uygulamayı ortak bir sertifikayla imzalar; sertifika iptal
  edildiğinde kurulumunuz **kendiliğinden durur**, uygulama açılmaz. Ayrıca Apple
  ID bilgilerinizi bu sitelere vermeniz güvenlik riskidir. **Kendi ücretsiz Apple
  ID'nizi kullanın.**

---

## Neler gerekir

1. **Bir iPhone.** Kurulum sonrası **Geliştirici Modu** gerekir (iOS 16 ve üzeri;
   aşağıda anlatıldı). iOS sürümünüzü kontrol edin:
   *Ayarlar > Genel > Hakkında > Sürüm*.
2. **Ücretsiz bir Apple ID.** Yoksa [appleid.apple.com](https://appleid.apple.com)
   adresinden **ücretsiz** oluşturun. **Apple Developer ücreti ödemeniz gerekmez.**
3. **Windows bilgisayar.** (Bu rehber Windows + Sideloadly içindir.)
   Bilgisayarınızda internet olmalı. Bilgisayarsız seçenek için aşağıdaki
   **SideStore** bölümüne bakın.
4. **USB kablosu.** iPhone'u bilgisayara bağlamak için Lightning veya USB-C kablo.
5. **`IstanbulUlasim.ipa` dosyası.** Yukarıdaki bağlantıdan indirebilirsiniz.

---

## Windows'ta Sideloadly ile kurulum (adım adım)

### Adım 1 — Sideloadly'yi indirin ve kurun

1. Bilgisayarınızda [sideloadly.io](https://sideloadly.io) adresine gidin.
2. **Windows** sürümünü indirin ve kurun. (Sideloadly dışında bir şey indirmeyin.)
3. İlk açılışta, ekrandaki yönergeleri izleyin. iPhone sürücüsü sorulursa
   **Apple Devices** veya **iTunes**'un kurulmasını onaylayın.

### Adım 2 — `IstanbulUlasim.ipa` dosyasını hazırlayın

1. [IstanbulUlasim.ipa](https://istanbul-ulasim.pages.dev/ios/IstanbulUlasim.ipa) dosyasını bilgisayarınıza indirin
   (örneğin Masaüstü'ne kaydedin).
2. Dosya adını **değiştirmeyin**, içine girmeye çalışmayın; `.ipa` bir klasör
   değildir.

### Adım 3 — iPhone'u bağlayın

1. iPhone'un **ekran kilidini açın** (şifre/Face ID ile giriş yapın).
2. USB kablosuyla iPhone'u bilgisayara bağlayın.
3. iPhone'da çıkan **"Bu bilgisayara güvenilsin mi?"** sorusuna **Güven** /
   **Evet** deyin; istenirse iPhone şifrenizi girin.
4. Bilgisayarda iPhone'un göründüğünü kontrol edin (Sideloadly'nin üst kısmında
   cihaz adınız görünmeli).

### Adım 4 — Uygulamayı kurun

1. Sideloadly'de ortadaki kutuya `IstanbulUlasim.ipa` dosyasını
   **sürükleyip bırakın** (veya kutuya tıklayıp dosyayı seçin).
2. **Apple ID** kutusuna **kendi ücretsiz Apple ID e-postanızı** yazın.
3. **Start** düğmesine basın.
4. Sideloadly, Apple ID **şifrenizi** isterse girin. İki adımlı doğrulama
   açıksa, iPhone'unuza veya Apple'dan gelen **6 haneli kodu** girin.
5. Kurulum birkaç dakika sürebilir. "Done!" / başarılı mesajı çıkınca bitmiştir.
   iPhone'da **İstanbul Ulaşım** simgesi belirir.

### Adım 5 — iPhone'da Geliştirici Modu'nu açın

İmzasız uygulamalar, iPhone'da **Geliştirici Modu** kapalıysa açılmaz.

1. iPhone'da **Ayarlar**'ı açın.
2. **Gizlilik ve Güvenlik**'e (bazı sürümlerde **Gizlilik ve Güvenlik** /
   *Privacy & Security*) dokunun. (Sürümünüze göre bu bölüm adı **Gizlilik** olabilir.)
3. Aşağı kaydırın, **Geliştirici Modu**'na (Developer Mode) dokunun ve **açın**.
4. iPhone **yeniden başlayacağını** söyler; onaylayın ve yeniden başlatmasını bekleyin.
5. Yeniden başladıktan sonra **Geliştirici Modu'nu açmak istediğinizi onaylayın**
   (onay istenirse tekrar **Aç** / **Onayla** deyin; istenirse iPhone şifrenizi girin).

> Geliştirici Modu seçeneği görünmüyorsa: önce Sideloadly ile kurulumu tamamlayın;
> seçenek genellikle ilk yan uygulama kurulumundan sonra belirir. Ardından Ayarlar'ı
> kapatıp yeniden açın.

### Adım 6 — Geliştiriciye güvenin (VPN ve Cihaz Yönetimi)

1. iPhone'da **Ayarlar > Genel**'e gidin.
2. **VPN ve Cihaz Yönetimi**'ne (VPN & Device Management) dokunun.
   (Bazı iOS sürümlerinde bu bölümün adı **"Profil indirildi"**, **"Cihaz Yönetimi"**
   veya **"VPN ve Cihaz Yönetimi"** olabilir.)
3. Listede **Apple Development: ...** başlığı ve **sizin Apple ID e-postanız**
   görünmelidir. Ona dokunun.
4. **Güven** (Trust) / **Geliştiriciye Güven** düğmesine basın, ardından onay
   penceresinde tekrar **Güven** deyin.

Artık ana ekrandaki **İstanbul Ulaşım** simgesine dokunup uygulamayı açabilirsiniz.
Konum istenirse, uygulamanın durakları ve rotaları göstermesi için **Konumunuzu
Kullanın**'a izin verin.

---

## 7 günde bir yenileme (önemli!)

Ücretsiz Apple ID ile kurulan uygulamanın imzası **7 gün** sonra düşer. 7. günün
sonunda uygulama **açılmaz**. Yenilemek için:

1. iPhone'u kabloyla bilgisayara bağlayın ve kilidini açın.
2. Bilgisayarda **Sideloadly**'yi açın, aynı `IstanbulUlasim.ipa` dosyasını
   seçin, **aynı Apple ID** ile tekrar **Start** deyin.
3. Kurulum bitince imza süresi yeniden 7 gün olur; Geliştirici Modu ve güven
   ayarları **kalır**, tekrar yapmanız gerekmez.

**İpucu:** Her hafta aynı günde (örneğin Pazar akşamı) 2 dakikanızı ayırın.
Uygulama içindeki verileriniz silinmez; yeniden kurulum sadece imzayı tazeler.

---

## Bilgisayarsız yenileme: SideStore

**SideStore**, imza süresini **bilgisayarsız**, iPhone'dan kendi kendinize
yenilemenizi sağlayan ücretsiz bir alternatiftir.

1. **Kurulum:** SideStore, kendisini kurmak için **bir kez** bilgisayar + Sideloadly
   (veya bir Mac) gerektirir; kurulum adımları resmi sitede anlatılır:
   [sidestore.io](https://sidestore.io). SideStore uygulamasını kurarken **aynı
   ücretsiz Apple ID'nizi** kullanın.
2. **Apple ID ekleyin:** SideStore'u açıp kendi **ücretsiz Apple ID'nizi** ekleyin.
3. **Eşleştirme (pairing):** SideStore'un bilgisayarsız yenileme yapabilmesi için
   tek seferlik bir **eşleştirme dosyası** gerekir; bu dosya resmi SideStore
   kurulum adımlarında (iDevicePair / JitterbugPair gibi araçlarla veya SideStore'un
   kendi rehberiyle) oluşturulur ve SideStore'a içeri aktarılır.
4. **Yenileme:** Eşleştirme tamamlanınca SideStore, uygulamayı **aynı Wi-Fi ağında**
   (ve gerektiğinde kendi VPN'iyle) **kendi kendine yeniler**; bilgisayara gerek
   kalmaz. Yine de **7 günlük sınır** ve **3 uygulama sınırı** geçerlidir; 7 gün
   dolmadan SideStore'tan yenileyin.

SideStore kurulup eşleştirildikten sonra [İstanbul Ulaşım kaynağını SideStore'da açın](sidestore://source?url=https%3A%2F%2Fistanbul-ulasim.pages.dev%2Faltstore-source.json)
ve kaynağı ekleyin. Adresi elle eklemek için SideStore'un kaynak ekleme ekranına
`https://istanbul-ulasim.pages.dev/altstore-source.json` yapıştırın. Listeden
**İstanbul Ulaşım** uygulamasını seçerek kurabilir veya güncelleyebilirsiniz.

---

## 3 uygulama sınırı (önemli!)

Ücretsiz Apple ID ile aynı anda **en fazla 3** yan yana yüklü (7 günlük imzalı)
uygulamanız olabilir. Bu rehberle kurulan **İstanbul Ulaşım** bunlardan birini
kaplar. 4. bir uygulama kurmak isterseniz:

- Önce artık kullanmadığınız bir uygulamayı kaldırın, veya
- Ücretli **Apple Developer Program** hesabı kullanın (bu rehberin kapsamı dışında).

---

## Çalışmayan özellikler

İmzasız ve ücretsiz Apple ID ile kurulan uygulamada şu özellikler **çalışmaz**:

- **Push bildirim:** Apple Push Notification servisi (APNs) için Apple tarafından
  verilen **imzalı dağıtım** ve gizli anahtarlar gerekir. İmzasız kurulumda
  bildirim **gelmez**.
- **Widget:** Ana ekran **widget'ı** (ve benzeri uzantılar) imzasız kurulumda
  **çalışmaz**; kurulum düşse veya imza süresi dolarsa widget'lar da kapanır.
- Ayrıca **App Store özellikleri** (otomatik güncelleme, uygulama içi satın alma),
  iCloud/Apple servisleriyle tam entegrasyon ve 7 günü aşan kesintisiz kullanım
  (imza yenileme gerekir) bu kurulumla **sağlanmaz**.

Uygulamanın temel özellikleri (canlı durak/metro/vapur bilgisi, konuma yakın
duraklar, rota planlama vb.) kurulum güncellendiği sürece **çalışır**.

---

## Güvenlik uyarısı: "ücretsiz imzalama" siteleri

İnternette **paylaşılan sertifika kullanan "ücretsiz imzalama" sitelerini
önermiyoruz**. Bu tür siteler:

- Uygulamayı **ortak/başkasına ait bir sertifikayla** imzalar; sertifika iptal
  edilince kurulumunuz **durur**, uygulama açılmaz.
- Apple ID, şifre veya iki adımlı doğrulama kodunuzu isteyebilir; bu bilgileri
  **vermeyin**.
- Bilgisayarınıza kurduğunuz bilinmeyen yazılımlarla güvenlik riski taşır.

Bunun yerine **kendi ücretsiz Apple ID'nizle**, **Sideloadly** (Windows) veya
**SideStore** ile kurulum yapın; Apple ID bilgilerinizi yalnızca **Apple'a** verin.

---

## Sorun giderme

- **"Güvenilmeyen Geliştirici" hatası:** *Ayarlar > Genel > VPN ve Cihaz Yönetimi*
  bölümünden Apple ID'nize **Güven** dediğinizden emin olun (Adım 6).
- **Geliştirici Modu görünmüyor / kapalı:** Adım 5'i tamamlayın; Ayarlar'ı kapatıp
  açın; gerekirse iPhone'u yeniden başlatın. Seçenek, en az bir yan uygulama
  kurulduktan sonra belirir.
- **Uygulama 7 gün sonra açılmıyor:** İmza süresi dolmuştur; **yenileyin** (yukarıdaki
  "7 günde bir yenileme" bölümü).
- **4. uygulama kurulamıyor / eski uygulama düştü:** 3 uygulama sınırı; eski bir
  uygulamayı kaldırıp tekrar deneyin.
- **Sideloadly iPhone'u görmüyor:** Kabloyu değiştirin, iPhone kilidini açın,
  "Güven" deyin; Apple Devices/iTunes sürücüsünün kurulu olduğundan emin olun.
- **Konum çalışmıyor:** iPhone'da *Ayarlar > Gizlilik ve Güvenlik > Konum Servisleri*
  bölümünden uygulamaya konum izni verin.

---

## Tekrar etmeyelim

1. Kendi **ücretsiz Apple ID**'niz (Apple Developer ödemesi yok).
2. **Sideloadly** (Windows) ile kur → **Geliştirici Modu** aç → **Güven** ver.
3. **Her 7 günde bir** yenile (veya **SideStore** ile bilgisayarsız).
4. En fazla **3** uygulama. **Push bildirim** ve **widget** çalışmaz.
5. **Paylaşılan sertifika** kullanan "ücretsiz imzalama" sitelerini kullanmayın.
