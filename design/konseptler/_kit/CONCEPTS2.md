# Tur 2: 9 yerleşim fikri (K04 Yön bulma kalıyor)

Her biri farklı bir **kullanım fikri**. Görsel dil sade, ama her birinin kendine ait.

## N01 Tek dokunuş (n01-tekdokunus)
- **Fikir**: Uygulamayı açan kişi çoğunlukla aynı 2–3 yere gidiyor. Ana ekranın üst yarısını Ev / İş / Okul kısayolları kaplar.
  - Her kısayol hazır bir cevaptır: "Eve 32 dk · 08:46 vapurla çık".
  - Altında tek arama alanı "Başka bir yere…".
  - En altta küçük harita şeridi ve en yakın 3 kalkış.
- **Rota**: seçili seçenek büyük, "08:44'te çık" en iri yazı; diğer iki seçenek tek satır.
- **Hat**: sade.
- **Tip**: `Figtree` 400/600/800.
- **Palet**:
  - beyaz,
  - metin `#101828`,
  - vurgu deniz mavisi `#0b5cad`,
  - canlı yeşil `#0f8a4b`,
  - yüzey `#f4f6f8`.
- **Yoğunluk**: ferah.

## N02 Kalkış panosu (n02-pano)
- **Fikir**: Ana ekran bir kalkış panosu. Yakındaki her hat tek bir satır.
  - Satırın solunda büyük hat rozeti ve yönü.
  - Sağında **dev dakika** (34–40 px) ve altında sıradaki ("sonra 7 dk").
  - Satırlar durak başlıklarına göre gruplanmaz; tüm hatlar süreye göre sıralanır, durak adı satırda küçük yazar.
  - Harita yalnız üstte 30 % yer kaplar.
  - Bir hattı yıldızlamak onu en üste sabitler.
- **Tip**: `Barlow` 500/700. Rakamlar `Barlow` tabular.
- **Palet**:
  - kırık beyaz `#fafaf7`,
  - metin `#141414`,
  - canlı `#00875a`,
  - tarife gri `#5f6368`,
  - vurgu `#d9480f` (yalnız seçili sekme ve birincil düğme).
- **Yoğunluk**: yoğun ama düzenli.

## N03 Harita ve çekmece (n03-cekmece)
- **Fikir**: Harita her şeyin sahnesi; Google Haritalar alışkanlığı.
  - Altta üç yükseklikli sürüklenebilir çekmece. Yakınımda yarı açık gösterilir.
  - Üstte arama çubuğu ve altında yatay filtre çipleri: Tümü · Otobüs · Metro · Vapur · Marmaray.
  - Haritadaki durak pinleri tıklanınca çekmece o durağa geçer. Hat ekranında çekmece en düşük yükseklikte durur, otobüsler haritada görünür.
- **Tip**: `Roboto Flex` 400/500/700.
- **Palet**:
  - beyaz,
  - metin `#1f1f1f`,
  - ikincil `#5e5e5e`,
  - vurgu `#1a73e8`,
  - canlı `#188038`,
  - çip zemini `#f1f3f4`.
- **Yoğunluk**: orta.

## N04 Adım adım (n04-adim)
- **Fikir**: Yolculuk boyunca elini tutan uygulama. Rota ekranı seçilmiş ve **başlatılmış** yolculuğu gösterir.
  - Üstte büyük bir "şimdi yap" kartı: "Kadıköy M4 girişine yürü · 3 dk", altında ilerleme çubuğu.
  - Altında sıradaki adımlar listesi.
  - "Ayrılık Çeşmesi'nde in · 1 durak sonra" uyarısı.
  - Hat ekranında "Sen bu otobüstesin" durumu: 34 KZ 1207 içinde, "Kızıltoprak'ta in · 2 durak", inmeden önce bildirim düğmesi.
  - Yakınımda sade; üstte "Devam eden yolculuk yok, Levent'e git?" önerisi.
- **Tip**: `Manrope` 500/700/800.
- **Palet**:
  - beyaz,
  - koyu yeşil-siyah `#0d1f1a` (şimdi kartı zemin, beyaz yazı),
  - vurgu nane `#2fbf8f` (ilerleme),
  - metin `#1c2321`,
  - uyarı amber `#b25e00`.
- **Yoğunluk**: ferah.

## N05 Herkes için (n05-herkes)
- **Fikir**: Erişilebilirlik birinci. Yaşlı ve az gören kullanıcı da rahat kullanabilmeli.
  - Gövde 19–20 px, başlık 28–32 px.
  - Dokunma hedefi 56 px.
  - Yüksek kontrast, ekranda az öğe.
  - Her duraktan en fazla 2 kalkış, "Daha fazla" bağlantısı.
  - İkonların hepsinin yanında yazı.
  - Sekme çubuğu büyük, yazılı.
- **Tip**: `Atkinson Hyperlegible` 400/700.
- **Palet**:
  - beyaz,
  - metin `#000000`,
  - vurgu `#0047ab`,
  - canlı `#006b3c`,
  - ayraç `#c8c8c8`,
  - odak halkası `#ffbf00`.
- **Yoğunluk**: seyrek, iri.

## N06 Başparmak (n06-basparmak)
- **Fikir**: Tek elle kullanım. Her kontrol alt yarıda.
  - Arama çubuğu **en altta**, sekme çubuğunun hemen üstünde.
  - Ekranın üst yarısı harita ya da okunacak bilgi.
  - Yakın duraklar yatay kaydırılan bir şerit değil, alttan yukarı büyüyen kısa bir liste.
  - Rota ekranında Nereden/Nereye alanları altta, sonuçlar yukarıda (ters akış).
- **Tip**: `Onest` 400/500/700.
- **Palet**:
  - açık gri zemin `#f5f5f4`,
  - beyaz yüzeyler,
  - metin `#18181b`,
  - vurgu koyu turkuaz `#0e7490` (kırmızı değil; uyarıyla karışır),
  - canlı `#15803d`.
- **Yoğunluk**: orta.

## N07 Duraklarım (n07-duraklarim)
- **Fikir**: Ana ekran kişisel bir pano; widget mantığı. Kullanıcının kaydettiği duraklar ve hatlar açılışta canlı sürelerle gelir:
  - "Rıhtım · GZ1, FB1",
  - "Kadıköy M4",
  - "Kadıköy İskelesi · Karaköy".
  - Altında "Yakında başka duraklar" bölümü.
  - Düzenle düğmesi sağ üstte.
  - Web'de bu pano çok sütunlu.
- **Tip**: `Golos Text` 400/600/700.
- **Palet**:
  - zemin `#f7f7f8`,
  - beyaz,
  - metin `#111827`,
  - vurgu mürdüm `#7a1f5c` (yalnız sabitlenmiş yıldız ve birincil),
  - canlı `#0a7d4f`.
- **Yoğunluk**: orta.

## N08 Zaman şeridi (n08-zaman)
- **Fikir**: Her şey zaman ekseninde.
  - **Yakınımda**: yatay bir "şimdi → +20 dk" ekseni. Her hat bir satır, kalkışlar o satırda nokta. Canlı nokta dolu, tarife nokta boş. Böylece "hangisi önce" tek bakışta görülür. Altında klasik liste de var.
  - **Rota**: seçenekler Gantt çubukları olarak aynı zaman ekseninde. Çıkış ile varış arası, bacaklar renkli parçalar. Hangisinin daha erken vardığı görsel olarak okunur.
  - **Hat**: dikey zaman.
- **Tip**: `Red Hat Text` 400/500/700. Başlıklar `Red Hat Display` 700.
- **Palet**:
  - beyaz,
  - metin `#1b1f24`,
  - eksen çizgileri `#e3e6ea`,
  - "şimdi" çizgisi `#d63c2f`,
  - canlı `#13804c`.
- **Yoğunluk**: orta.

## N09 Android yerli (n09-material)
- **Fikir**: Uygulama Android'de derlenecek. Material 3 bileşenleri dürüstçe ve tam işçilikle kullanılır:
  - top app bar,
  - search bar,
  - filter chips,
  - list items,
  - navigation bar (aktif hap gösterge),
  - FAB (konum),
  - bottom sheet.
  - Ton tabanlı renk: tonal surface. Ana renk İstanbul denizinden türetilmiş: primary `#00658f`, surface `#f8f9fc`, surfaceContainer `#eceef2`, onSurface `#191c1e`, canlı `#006d3c`.
  - Web'de navigation rail.
- **Tip**: `Roboto` 400/500/700. Bu dünyada doğru seçim; gerekçeli.
- **Yoğunluk**: orta, sistem gibi.
