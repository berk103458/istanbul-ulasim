# İstanbul Ulaşım — 10 mobil tasarım konsepti: ortak brief

Her konsept 4 artboard'dan oluşur: 3 telefon ekranı + 1 masaüstü web sayfası. Hepsi aynı senaryoyu, aynı veriyi gösterir; yalnız tasarım dili değişir. Kullanıcı (patron) 10 konsepti yan yana karşılaştırıp birini seçecek. Seçilen konsept hem Android/iOS uygulamasının (Capacitor, aynı web kodu) hem de web sitesinin yeni tasarımı olacak.

## Ürün gerçeği (değişmez)
- Ad: **İstanbul Ulaşım**. Türkçe arayüz. İstanbul'da toplu taşıma kullanan yolcu; telefonda, ayakta, durakta, iskelede, tek elle, kısa bakışlarla.
- 4 ana görev, 4 sekme: **Yakınımda · Rota · Hatlar · Kesinti**. Mobilde alt sekme çubuğu; masaüstünde (≥900 px) sol menü.
- Harita merkezli: her ekranın arkasında harita, üstünde içerik paneli (alt sayfa / bottom sheet ya da eşdeğeri).
- ETA güveni her zaman açık: **canlı** (GPS'ten, "20 sn önce") ile **tarife** (saatten tahmini) görsel olarak ayrılır. Veri yoksa "veri yok" denir, uydurulmaz.
- **Resmî hat renkleri hiçbir konseptte değişmez**: M4 `#e91e76`, M2 `#009944`, T1 `#004f7d`, F1 `#7c7358`, Marmaray `#1d4ed8` (uygulama rengi), vapur `#0369a1`, otobüs `#b45309`. Hat kodu rozetleri bu renkleri taşır.
- Erişilebilirlik: WCAG AA kontrast (gövde 4.5:1, büyük yazı 3:1), dokunma hedefi ≥44 px, ikon-yalnız butonlarda `aria-label`, gerçek `<button>`/`<a>`/`<input>`.

## Patronun zevki (kesin)
- "Yapay zekâ yapmış gibi" görünmesin: mor/pembe gradyan, her şey kart, emoji ikon, aşırı yuvarlak köşe (16–24 px her yerde) + yumuşak gölge, blur'lu cam haplar, her yerde Inter **yok**.
- Profesyonel bir tasarımcı/stüdyo işi gibi: net ızgara, tutarlı boşluk, gerçek bir tip ölçeği, güçlü hiyerarşi, tek bir akılda kalan imza hareketi.
- Şehrin kendi dokusu sevilir: vapur bileti, tramvay tabelası, afiş, eski İETT grafikleri. Hızlı, az tıklamayla bilgi.

## Kalite çıtası ve yasaklar (impeccable craft floor, özet)
- Dünya (konseptin evreni) yalnız 4 şey verir: **tip, palet, yoğunluk, tek imza hareketi**. Gezinme ve kontroller standart kalır (sekme çubuğu, arama alanı, liste, buton). Ekran bir afiş/gazete/bilet *kostümü* değil, çalışan bir ulaşım uygulaması olmalı; dünya üstüne biner.
- İmza hareketini somut adlandır ve ekranda görünür kıl (ör. "sıradaki kalkışlar iskele saat tabelası ritminde dizilir").
- **Yasak**: başlık üstünde küçük harfli/tracked "eyebrow/kicker" etiket; 01/02/03 bölüm numaraları; gradyan yazı; dekoratif cam/blur; kutunun bir kenarına renkli şerit (sol kenar çizgisi); sıfır-blur sert ofset gölge (neobrütalist dünya değilse); emoji/Unicode ikon (ikonlar inline stroke SVG, tek kalınlık); aynı boy ikon+başlık+metin kart ızgarası; büyük sayı + küçük etiket "hero metrik" şablonu; monospace kostüm (yalnız sayı/saat verisi için olabilir).
- Kaçınılacak yazı tipleri (gerekçesiz): Fraunces, Playfair Display, Cormorant, Lora, Crimson, Newsreader, Syne, Space Grotesk, Space Mono, IBM Plex, Inter (display olarak), DM Sans, DM Serif, Outfit, Plus Jakarta Sans, Instrument Sans, Bricolage Grotesque. Türkçe karakterleri (ğ ş ı İ ç ö ü) desteklemeyen yazı tipi kullanma.
- Kaçınılacak hazır görünümler: krem zemin + serif başlık + kiremit vurgu; lacivert/siyah + amber/neon; hairline'lı gazete-editoryal + italik serif + küçük mono etiket; düz doygun mürekkep + siyah kutular + sert ofset gölge. (Bir konseptin brief'i açıkça istemedikçe.)
- Durum renkleri (kırmızı kritik, amber gecikme) yalnız anlam taşıdığı yerde.
- Tabular rakamlar (`font-variant-numeric: tabular-nums`) saat/dakika için.

## Senaryo ve veri (hepsi aynı; ekranda bir kez küçük "Örnek veri" notu)
Kullanıcı Kadıköy'de, Moda yakınında (harita noktası `user`). Saat 08:42, Salı. Hava 11°, parçalı bulutlu.

**Ekran 1 — Yakınımda** (telefon). Üstte harita (`near` kırpımı), kullanıcı konumu, duraklar. Panelde "Nereye gidiyorsun?" arama alanı, sonra yakın duraklar ve sıradaki araçlar:
- **Kadıköy İskelesi** · vapur · 180 m — Karaköy 4 dk (tarife 08:46) · Eminönü 11 dk (tarife 08:53) · Beşiktaş 18 dk (tarife 09:00)
- **Kadıköy (M4)** · metro · 240 m — Tavşantepe yönü 2 dk (canlı) · sonraki 7 dk
- **Rıhtım** · otobüs durağı · 300 m — GZ1 Göztepe 3 dk (canlı, 20 sn önce) · FB1 Fenerbahçe 6 dk (canlı) · 16D Pendik 9 dk (tarife)
- Bir kesinti uyarısı rozeti: Kesinti sekmesinde 2 duyuru.

**Ekran 2 — Rota** (telefon). Kadıköy → Levent. Harita (`city` kırpımı) seçili rotayı vurgular. Seçenekler:
1. **46 dk** · M4 → Marmaray → M2 · 2 aktarma · 6 dk yürüme · varış 09:28 — seçili. Bacaklar: Yürü 4 dk → M4 Kadıköy→Ayrılık Çeşmesi 1 durak (3 dk, 08:47 canlı) → Marmaray Ayrılık Çeşmesi→Yenikapı 3 durak (12 dk) → M2 Yenikapı→Levent 8 durak (24 dk) → Yürü 2 dk.
2. **52 dk** · Vapur → T1 → F1 → M2 · 3 aktarma · varış 09:34 (vapur 08:46 tarife).
3. **58 dk** · Vapur → Beşiktaş, sonra otobüs · 1 aktarma · varış 09:40 (otobüs verisi tarife).
Ücret satırı: "İstanbulkart · örnek ücret" (fiyat yazma, ya da açıkça örnek olduğunu belirt).

**Ekran 3 — Hat (canlı)** (telefon). GZ1 Kadıköy – Göztepe. Harita (`near` kırpımı, `BUS_GZ1` hattı vurgulu, diğer hatlar soluk) üstünde 3 otobüs. Liste: duraklar dikey (Rıhtım → Söğütlüçeşme → Kızıltoprak → Göztepe vb.), araçların durak arasındaki konumu. Biri canlı ("34 KZ 1207 · 20 sn önce"), biri "tarifeden tahmini konum" (farklı görünür), bir duyuru: "Kızıltoprak'ta yol çalışması: 5–10 dk gecikme". Sefer sıklığı: "Her 8–12 dk".

**Ekran 4 — Web (masaüstü, 1280 geniş sayfa)**. Sol menü (4 görev + ayarlar), orta panel (Yakınımda listesi ya da rota sonucu), sağda büyük harita (`desk` kırpımı). Aynı veri. Telefon tasarımının masaüstüne uyarlanmış hâli; sadece büyütülmüş telefon değil.

## Harita
`_kit/map-kit.md` içindeki SVG parçalarını kullan (`near` 390×560, `city` 390×560, `desk` 1280×800). Kıyılar illüstratiftir. Kara/su/yol renklerini konseptin paletine göre değiştir; hat yollarının **rengini değiştirme** (kalınlık, çizgi, soluklaştırma serbest). Durak işaretlerini, kullanıcı noktasını, otobüs simgelerini, etiketleri `Noktalar` listesindeki x,y değerlerine göre kendin çiz. Harita kırpımlarını ölçekleyebilir/kırpabilirsin (viewBox).

## Kanvas dosya formatı (.dc.html) — uyulması zorunlu
Her artboard tek, kendi kendine yeten bir dosya. İskelet:

```html
<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<title>Vapur — Yakınımda</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=...&display=swap">
<style>
body{margin:0}
/* sınıflar burada; en fazla ~25 satır (font link'leri hariç) */
</style>
</helmet>
<div style="width: 390px; height: 844px; ...">  ...tüm ekran...  </div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":390,"height":844}}'>
class Component extends DCLogic {
  renderVals() { return {}; }
}
</script>
</body>
</html>
```

Kurallar (her biri sessizce bozar):
- `<script src="./support.js"></script>` satırı **aynen** kalır. `lang="tr"`.
- Kök eleman: telefon ekranı **sabit** `width: 390px; height: 844px` (taşma yok, `overflow: hidden`). Web sayfası: **akışkan** kök (px genişlik yok; `max-width` kapsayıcı, %, fr, rem), yüksekliği ~800 px civarında tasarla; telefon genişliğinde menü yığılır.
- Bütün UI düz işaretleme (markup): script ile oluşturma yok (`innerHTML`, `appendChild` yok). Tekrarları elle yaz; veri azdır. `{{...}}` kullanma (gerek yok); `renderVals()` boş `{}` döner.
- Her eleman kapatılır, her öznitelik tırnaklı. Yerleşimi flex/grid + `gap` ile yap. Statik renkler inline `style` içinde; `<helmet><style>` yalnız temel/sınıflar için (≤25 satır).
- Ağ: yalnız Google Fonts `css2` `<link>` (helmet içinde). Görsel dosya yok; her şey inline SVG/CSS. `<iframe>`, emoji yok. Sahte durum çubuğu (saat/pil) çizme.
- Erişilebilir: gerçek `<button>`, `<a href>`, `<input>` + `<label>` (görünmez label olabilir); ikon-yalnız butonda `aria-label`; dekoratif SVG `aria-hidden="true"`.
- Dosya başına ~12–20 bin karakter hedefi (içeriği kesme).

## Doğrulama (zorunlu)
Her dosyayı yazdıktan sonra ekran görüntüsü al ve bak:
`node design/konseptler/_kit/shot.mjs <dosya.dc.html yolu> <çıktı.png> 390 844` (web için `1280 800`). Çıktıları `design/konseptler/_shots/` altına koy. `x-dc`/`helmet` tarayıcıda zararsızdır; dosya düz HTML gibi görünür. Görüntüyü Read ile aç; taşan/kesilen metin, çakışan blok, boş kalan alan, okunmaz kontrast varsa düzelt ve bir kez daha çek. Hepsi bu kadar; sonsuz döngü yok.
