# Final tasarım: F (N03 temeli + N02 "Şimdi" bloğu + N04 durak hatırlatması)

Patron şu üç konsepti beğendi, ve her birinden şu parçayı:
- **N03 Harita ve çekmece** → görsel dil ve iskelet. Tam ekran gerçek harita, üstte yüzen arama ve mod çipleri, altta sürüklenebilir çekmece, Material benzeri alt sekme çubuğu. Bu final tasarımın temelidir.
- **N02 Kalkış panosu** → yolculuk başlayınca çıkan koyu **"Şimdi: Kadıköy M4 girişine yürü · 4 dk"** bloğu, altında ilerleme çubuğu, sonra saat sütunlu adım listesi. Ayrıca N02'nin satır düzeni: tüm listelerde dakika sağda sabit bir sütunda durur; canlı süre yeşil ve yayın ikonlu, tarife süre düz saat ve saat ikonlu.
- **N04 Adım adım** → **durak hatırlatması**. Ekranlarda şu biçimde görünür:
  - "Kızıltoprak'ta in · 2 durak sonra"
  - "Sen bu otobüstesin · 34 KZ 1207"
  - "İnmeden 1 durak önce haber ver" düğmesi ya da anahtarı
  - durak listesinde geçildi / buradasın / ineceğin durak durumları

Kaynak dosyalar `design/konseptler/canvas/project/` içinde:
- n03-cekmece-*.dc.html
- n02-pano-rota.dc.html ("Şimdi" bloğu)
- n04-adim-hat.dc.html ve n04-adim-rota.dc.html (hatırlatma)

Ekran görüntüleri `design/konseptler/_shots/` içinde, aynı adlarla .png olarak. Parçaları buralardan al, ama **tek ve tutarlı bir tasarım sistemine** oturt. Yamalı bohça olmasın.

## Tasarım sistemi (sabit; tüm ekranlarda aynen)
- **Yazı tipi**: Roboto Flex 400/500/700. Tabular rakam kullanılır.
- **Yazı boyutları**:
  - ana cevap rakamı 40–44 px / 700
  - ekran başlığı 22 px / 700
  - satır başlığı 16 px / 500
  - gövde 15 px
  - ikincil 13 px
  - etiket 12 px
- **Renkler** (hat renkleri resmi ve değişmez):
  - metin `#1f1f1f`, ikincil metin `#5e5e5e`, ayraç `#e8eaed`
  - yüzey `#ffffff`, yüzey-2 `#f1f3f4`
  - vurgu `#1a73e8` (seçili, birincil düğme), açık vurgu `#e8f0fe`
  - canlı `#188038`
  - uyarı: zemin `#fef7e0`, metin `#8a5300`
  - "Şimdi" bloğu ve hatırlatma bloğu: zemin `#202124`, metin beyaz, ilerleme `#8ab4f8`
- **Biçimler**:
  - çekmece üst köşeleri 16 px, tutamak 32×4
  - satırlar kart değildir; ince ayraçla ayrılır
  - çipler 36 px yüksekliğinde, hap şeklinde
  - birincil düğme 48 px, 24 px yuvarlak
  - "Şimdi" bloğu 12 px yuvarlak
- **İkonlar**: inline stroke SVG, 1.9 px çizgi. Emoji yok.
- **Canlı / tarife**:
  - canlı: yeşil yayın ikonu + "canlı" + dakika kalın yeşil
  - tarife: gri saat ikonu + "08:46" + dakika normal koyu
- **Sekme çubuğu**: Yakınımda · Rota · Hatlar · Kesinti (2). Aktif sekmenin ikonu açık mavi hap içinde durur. Yolculuk modunda sekme çubuğu yerinde kalır, Rota sekmesi aktiftir.

## Ekranlar (6 pano)
1. **f-yakin** (390×844), N03 Yakınımda temelinde.
   - Harita `maps/near.png`.
   - Çekmece yarı açık. İçinde sırayla:
     - Ev/İş kısayolları; İş: "İşe 46 dk · 08:43'te çık".
     - 3 durak, N02 satır düzeniyle.
   - Üstte arama ve çipler.
2. **f-rota** (390×844), N03 Rota temelinde.
   - Etiketli üç seçenek: En hızlı (seçili), Vapurla, En az aktarma.
   - "08:43'te çık · varış 09:28".
   - Bacak rozetleri, ardından tek mavi **Başla** düğmesi.
   - Harita `maps/city.png`, yalnız seçili rota çizili.
3. **f-yolculuk** (390×844): **başlamış yolculuk, yürüme adımı** (N02 Rota'nın "Şimdi" bloğu).
   - Çekmecede en üstte koyu blok: "Şimdi · Kadıköy M4 girişine yürü · 4 dk · 220 m", altında ilerleme çubuğu.
   - Üst şerit: "Levent · varış 09:28 · kalan 46 dk", sağda "Bitir".
   - Adım listesi, saat sütunlu:
     - 08:47 M4 Tavşantepe yönüne bin · canlı
     - **hatırlatma satırı**: "Ayrılık Çeşmesi'nde in, Marmaray'a geç · 1 durak sonra · inmeden önce haber veririz"
     - 08:50 Marmaray
     - 09:02 M2
     - 09:26 yürü, varış
   - Haritada: kullanıcıdan M4 girişine noktalı yürüme yolu (`maps/near.png`).
4. **f-inis** (390×844): **araçtayken durak hatırlatması** (N04 Hat).
   - Kullanıcı GZ1'de: "Sen bu otobüstesin · 34 KZ 1207".
   - En iri yazı: "Kızıltoprak'ta in".
   - "2 durak sonra · yaklaşık 8 dk" ve ilerleme.
   - Birincil düğme: "İnmeden 1 durak önce haber ver" (açık durumda, aktif görünsün).
   - Durak listesi: Rıhtım geçildi → Söğütlüçeşme (buradasın / yaklaşıyor) → Kızıltoprak (ineceğin durak, vurgulu) → Göztepe (soluk).
   - Kızıltoprak yol çalışması uyarısı sade bir satırla.
   - Harita `maps/line.png`.
   - Senaryo notu: bu yolculuk Kadıköy→Kızıltoprak, GZ1 ile.
5. **f-hat** (390×844): GZ1 hat ekranı, N03 Hat temelinde.
   - Çekmece alçak; en iri yazı "3 dk · Rıhtım'dan kalkıyor".
   - Haritada canlı otobüsler dolu, tarife tahmini kesik çizgili.
   - Durak listesi N02/N03 satır düzeninde, yön çipleri.
6. **f-web** (1280×800, akışkan).
   - Solda dar navigation rail.
   - Orta panel 400 px. Yolculuk modunu gösterir: "Şimdi" bloğu, adımlar, hatırlatma ve "İnmeden önce haber ver" anahtarı.
   - Sağda büyük harita (`maps/desk.png`) ve tüm rota.
   - Telefon tasarımının masaüstü karşılığıdır; büyütülmüş telefon değildir.

## Kurallar
- BRIEF.md (format, senaryo, doğrulama) ve BRIEF2.md (kullanılabilirlik, harita) geçerlidir.
- Dosyalar `design/konseptler/canvas/project/` içine:
  - f-yakin.dc.html
  - f-rota.dc.html
  - f-yolculuk.dc.html
  - f-inis.dc.html
  - f-hat.dc.html
  - f-web.dc.html
- Her dosya için şu döngü:
  1. Çek: `node design/konseptler/_kit/shot.mjs <dosya> design/konseptler/_shots/<ad>.png 390 844` (web için 1280 800).
  2. Bak, düzelt, yeniden çek.
  3. Bittiğinde **6 ekranı yan yana** tek bir PNG'de karşılaştır. Tutarlı değilse düzelt: aynı boşluklar, aynı satır yüksekliği, aynı rozet, aynı dakika sütunu.
- Commit yok. Başka dosyalara dokunma.
