# Tur 2: kullanım kolaylığı önce

Patronun geri bildirimi:
- İlk turdan yalnız **K04 Yön bulma** beğenildi; o kalıyor.
- Diğer 9 yön yerine, **insanların içinden çıkamayacağı hiçbir şey olmayan, kullanması kolay** tasarımlar istiyor. Odak yerleşim ve akış; kostüm ya da tema değil.
- Harita **gerçek bir harita gibi** görünmeli. Uygulamada altlık Google Haritalar olacak.

`BRIEF.md` hâlâ geçerli: ürün gerçeği, senaryo ve veri, resmi hat renkleri, .dc.html formatı, doğrulama adımı. Bu dosya yalnız şu maddelerde onun yerine geçer: **dünya/kostüm**, **harita** ve **görsel dosya yasağı**.

## Kullanılabilirlik kuralları (zorunlu)
1. **Tek bakışta cevap.** Her ekranın bir ana sorusu vardır ve cevabı en iri, en üstteki şeydir:
   - Yakınımda: "Şimdi ne kalkıyor?"
   - Rota: "Ne zaman çıkmalıyım, ne zaman varırım?"
   - Hat: "Otobüs nerede, bana kaç dakika?"
2. **En fazla 3 ağırlık seviyesi.** Birincil, ikincil, sessiz. Her satırda aynı yerde aynı bilgi bulunur; göz hep aynı kolona gider.
3. **Canlı ile tarife asla karışmaz.**
   - Canlı: ikon (yayın yayları) + renk + "canlı" kelimesi.
   - Tarife: saat ikonu + düz saat ("08:46").
   - Tarifeyi canlı gibi göstermek yasak.
4. **Ev / İş kısayolları** ana ekranın ilk dokunuşudur. Gösterilecek örnekler: "Eve 32 dk · Ev: Moda", "İşe 46 dk · Levent". Tek dokunuşta rota açılır.
5. **Rota sonuçları etiketli gelir.** "En hızlı", "En az aktarma", "En az yürüme" gibi etiketler sonucun üstünde durur; filtre menüsüne gömülmez. Her seçenek tek satırda okunur:
   - toplam süre,
   - bacak rozetleri (oransal ya da sıralı),
   - "08:47'de çık" ya da "5 dk sonra çık",
   - varış saati.
6. **Yolculuk modu (adım adım).** Rota ekranında belirgin bir "Başla" düğmesi bulunur. Başlatılmış yolculuk şu bilgileri verir:
   - şu anki adım,
   - "2 durak sonra in",
   - kalan süre,
   - inmeden önce bildirim.
   Rota ya da Hat ekranlarından en az biri bunu göstermeli: "Ayrılık Çeşmesi'nde in, Marmaray'a geç".
7. **Kesintiler tek yerde toplanır.** Etkilenen hattın yanında küçük bir rozet olur. Uyarı metni sade bir cümledir.
8. **Az eleman.** Bir ekranda en fazla 1 birincil düğme. Reklam, rozet yağmuru, gereksiz ikon yok. Boşluk cömert olsa da bilgi yoğunluğu yeterli kalmalı.
9. **Başparmak.** Sık kullanılan kontroller ekranın alt yarısında olur. Dokunma hedefi ≥44 px.
10. **Türkçe, kısa, insan dili.** "Kadıköy İskelesi · 3 dk yürüme". Teknik jargon yok.

## Harita (yeni, zorunlu)
- Gerçek sokak verisiyle çizilmiş, Google Haritalar'a yakın sade altlık PNG'leri hazır. Bunları `<img>` olarak kullan:

  | Dosya | Boyut | İçerik | Kullanıldığı ekran |
  |---|---|---|---|
  | `maps/near.png` | 390×520 | Kadıköy merkezi | Yakınımda |
  | `maps/line.png` | 390×520 | Kadıköy → Göztepe | GZ1 hattı |
  | `maps/city.png` | 390×520 | Kadıköy → Levent | Rota |
  | `maps/desk.png` | 1280×800 | şehir | web rota |
  | `maps/desknear.png` | 1280×800 | Kadıköy | web Yakınımda / hat |

  Örnek: `<img src="./maps/near.png" width="390" height="520" alt="" style="position:absolute; left:0; top:0">`.
- Resimler @2x çekildi, keskin görünür. Resmi ölçekleme. Boyutunu değiştirirsen üstündeki SVG katmanını da aynı oranla ölçekle.
- Durak, kullanıcı, araç, hat çizgisi gibi tüm üst katmanları resmin **üstüne mutlak konumlu bir `<svg>`** ile çiz. Bu SVG'nin viewBox'ı resmin boyutuyla birebir aynı olmalı.
- Piksel koordinatları `_kit/map-real.json` dosyasında:
  - `points` her kırpımdaki nokta konumları.
  - `lines.<HAT>.d` hazır SVG path. Bunu kullan; GZ1 gerçek sokakları izler.
  - Görünür noktalar:
    - near: kadikoyIskele, kadikoyM4, rihtim, altiyol, moda, user.
    - line: GZ1 durakları (rihtim, sogutlucesme, kiziltoprak, goztepe) ve user.
    - city: Kadıköy'den Levent'e tüm istasyonlar.
- Haritada çizilecekler:
  - **Yalnız ekranla ilgili hatlar** çizilir. Yakınımda'da hatlar ya hiç olmaz ya da çok soluk olur.
  - Hat kalınlığı 4–6 px. Altına beyaz bir kenar (casing) koy.
  - Resmi hat renkleri kullanılır.
  - Durak işaretleri sade olur: beyaz dolgu ve hat renginde kenar, ya da mod ikonlu küçük pin.
  - Kullanıcı konumu: mavi nokta, beyaz halka ve hafif doğruluk dairesi. Bu standart bir kalıptır; insanlar tanır.
- Haritanın sol altına küçük atıf yaz: `© OpenStreetMap`. 10 px, yarı saydam beyaz zemin üstünde.
- Masaüstünde harita resmi panelin arkasında kalabilir. Görünen kısım önemli olanı göstermeli: Kadıköy, Levent ya da GZ1. Gerekirse `object-position` ya da negatif `left` ile kaydır. Kaydırırsan SVG katmanını da aynı miktarda kaydır.
- Bunun dışında görsel dosya yok; ikonlar inline SVG.

## Görsel dil
- Her konseptin **kendi** tip, palet ve yoğunluk seçimi var (`CONCEPTS2.md`). Bunlar sade, güvenilir ve profesyonel olmalı.
- Ayırt edicilik **yerleşim fikrinden** gelir.
- Yasaklar ilk turdakiyle aynı:
  - mor gradyan,
  - her şeyin kart olması,
  - cam efekti,
  - emoji,
  - eyebrow etiketi,
  - sol kenar şeridi,
  - Inter'in display yazı olarak kullanılması.
- Hafif gölgeli alt sayfa (bottom sheet) ve 12–16 px üst köşe yuvarlaklığı **serbest**; bu standart bir kalıptır. Ama her satır ayrı bir kart olmasın: liste satırları ince ayraçla ayrılır.
- K04 ile aynı görünme. Onun gri tabela bandını ve şerit diyagramını kopyalama.

## Teslim
- Her konsept 4 dosyadan oluşur: `nXX-ad-yakin`, `-rota`, `-hat`, `-web` (`.dc.html`).
- Dosyalar `design/konseptler/canvas/project/` içine yazılır.
- Ekran görüntüleri `design/konseptler/_shots/` içine konur. Komut: `node design/konseptler/_kit/shot.mjs <dosya> <png> 390 844`; web için `1280 800`. Her dosya için kaydet, bak, düzelt, bir kez daha çek.
- Commit yok. Başka dosyaya dokunma.
