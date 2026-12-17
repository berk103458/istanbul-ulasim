# CI: imzalı Android paketi ve sefer verisi yenileme

İki iş akışı da `main`'de olmadan GitHub'da görünmez.

## 1. İmzalı AAB (`android-release.yml`)

Yalnız elle çalışır (Actions → "Android imzalı AAB" → Run workflow, dal: `main`).
Testleri koşar, imzalı AAB üretir, imzayı doğrular, `istanbul-ulasim-aab` çıktısı olarak 7 gün saklar.
Play Console'a yükleme yapmaz. Depo herkese açık olduğundan GitHub'a giriş yapan herkes çıktıyı indirebilir
(anahtar değil, yalnız imzalı paket).

### Upload keystore üretme (bir kez, kendi bilgisayarında)

Depo klasörünün **dışında** çalıştır. Şifreyi komut sorar; komut satırına yazma.

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\istanbululasim-android"
keytool -genkeypair -v -keystore "$env:USERPROFILE\istanbululasim-android\upload.jks" `
  -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

`keytool` JDK ile gelir. Keystore PKCS12 biçimindedir: anahtar şifresi keystore şifresiyle aynıdır.
**`upload.jks` ve şifresini bu bilgisayarın dışında da yedekle** (parola yöneticisi + ayrı disk).
Kaybolursa Play App Signing açıkken upload anahtarı Play Console'dan sıfırlanabilir, ama gün kaybettirir.

### GitHub secret'ları

Settings → Secrets and variables → Actions → New repository secret:

| Secret | Değer |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `upload.jks` dosyasının base64 hali |
| `ANDROID_KEYSTORE_PASSWORD` | keystore şifresi |
| `ANDROID_KEY_ALIAS` | `upload` |
| `ANDROID_KEY_PASSWORD` | keystore şifresiyle aynı |

Base64'ü dosyaya yazmadan panoya almak için:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\istanbululasim-android\upload.jks")) | Set-Clipboard
```

### Her yüklemeden önce

`package.json` → `appBuild` (Android `versionCode`) artırılmalı; Play aynı numarayı iki kez kabul etmez.
iOS (`codemagic.yaml`) de aynı sayıyı kullanır.

Google Haritalar anahtarı (`VITE_GOOGLE_MAPS_TILES_KEY`) pakete derlenmez; harita OpenFreeMap ile gelir.

### Yerelde imzalı derleme (isteğe bağlı)

`ANDROID_KEYSTORE_FILE` ve yukarıdaki üç değişkeni (`..._PASSWORD`, `..._ALIAS`) ortamda ver,
`npm run build && npx cap sync android`, sonra `android/` içinde `gradlew bundleRelease`.
`ANDROID_KEYSTORE_FILE` yoksa release çıktısı **imzasızdır**; debug derleme bunlardan etkilenmez.

## 2. Sefer verisi yenileme (`sefer-yenile.yml`)

Pazartesi 06:17'de (İstanbul) ve elle çalışır. Secret gerekmez.

1. `public/data/iett-sefer.json` Türkiye proxy'si üzerinden yenilenir (İETT yurt dışı IP'sini engelliyor).
2. `npm test` ve `npm run build:seo` çalışır; üretilen sayfalar `seo-sayfalari` çıktısı olur.
3. Veri `veri/sefer` dalına yazılır. **`main`'e dokunmaz, yayın yapmaz.**
4. Yayın onayı: iş özetindeki bağlantıdan PR aç ve birleştir. CI yeşil olunca `deploy-web.yml` yayınlar.

- Proxy adresi değişirse: Settings → Secrets and variables → Actions → **Variables** → `TR_PROXY_BASE`.
- Gelen hat sayısı öncekinin %98'inin altındaysa iş kırmızı biter, dosya değişmez.
- Proxy sınırı IP başına 300 istek/dk; betik ~230/dk ile gider (tüm hatlar ≈ 4 dk).
- Yalnız sefer saatleri yenilenir. Hat/durak listesi, metro, vapur ve ücretler elle yenilenmeye devam eder.
- GitHub, herkese açık depoda 60 gün hareket olmazsa zamanlanmış işleri durdurur.
