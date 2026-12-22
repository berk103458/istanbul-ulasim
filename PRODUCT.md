# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
İstanbul'da her gün toplu taşıma kullanan yolcular. Çoğunlukla telefonda, ayakta, durakta, iskelede ya da yürürken; tek elle, kısa bakışlarla kullanır. İşleri: en yakın durağı ve gelen aracı bulmak, A'dan B'ye rota çıkarmak, bir hattın aracının nerede olduğunu görmek, kesinti var mı öğrenmek. (Çıkarım: depo ve canlı kullanım; kullanıcı onayı bekliyor.)

## Product Purpose
İstanbul'un otobüs, metrobüs, metro, tramvay, Marmaray, füniküler, vapur ve minibüs ağını tek haritada, canlı araç konumları ve kesintilerle birlikte göstermek; aktarmalı rota planlamak. Başarı: yolcu durağa vardığında ne zaman, hangi araçla gideceğini bir bakışta bilir.

## Positioning
İBB açık verisini (İETT canlı konum, Metro İstanbul, Şehir Hatları, İSPARK) tek bir yerde, İstanbul'a özgü bir dil ve haritayla birleştiren bağımsız uygulama; Boğaz'ın iki yakasını ve vapuru birinci sınıf ulaşım olarak ele alır.

## Operating Context
Mobil web (istanbululasim.org), PWA ve Capacitor ile Android/iOS. Masaüstünde sol gezinme ve geniş panel. Dışarıda, güneşte, yağmurda, gece kullanılır. Bazen çevrimdışı (raylı şema çevrimdışı çalışır). Türkçe birincil, İngilizce ikincil.

## Capabilities and Constraints
- Sekmeler: Ana, Duraklar, Hatlar (Otobüs/Raylı/Vapur), Kesinti; rota Ana'nın içinden açılır; durak detayı, hat sayfası, araç takibi, rota detayı.
- MapLibre GL tabanlı kendi altlık stili (OpenFreeMap karoları); hat renkleri sabit ve anlam taşır (Metro, Metrobüs, Marmaray, vapur…).
- Üç seçilebilir görünüm (İskele Tabelası, Harita Öncelikli, Koyu Peron) ve Otomatik; ortak DOM ve mantık.
- Vanilla JS + Vite, CSS @layer token sistemi; yeni secret eklenmez.
- Canlı İETT verisi şu an İBB yetkisi bekliyor; uydurma tarife/veri gösterilmez.

## Brand Commitments
- Ad: BeMu İstanbul Ulaşım. Alan adı istanbululasim.org.
- Kullanıcının istekleri: "AI yapmış" görünüm kesinlikle istenmiyor (mor gradyan, her yerde Inter, blur'lu cam haplar, emoji ikon, her şeye 16-24 px köşe + gölge yok). Profesyonel görünüm.
- Hava durumuna göre değişen tema sistemi isteniyor; görünen metinler Türkçe.

## Evidence on Hand
Gerçek açık veri (İETT hat/durak ağı, Metro istasyonları, Şehir Hatları iskeleleri, İSPARK). Kullanıcı yorumu, basın, müşteri sayısı yok; uydurulmaz.

## Product Principles
1. Bir bakışta karar: önce sıradaki araç ve süre, süs sonra.
2. Haritadaki ulaşım çizgileri her koşulda okunur; tema hiçbir zaman hat rengini bozmaz.
3. Veri yoksa dürüstçe söyle; tahmini gerçek gibi gösterme.
4. İstanbul'a ait ol: Boğaz, iskele, vapur, iki yaka.

## Accessibility & Inclusion
WCAG AA kontrast, en az 44 px dokunma alanı, hareket azaltma desteği, ekran okuyucu etiketleri (mevcut e2e ve a11y testleri bunu denetler).
