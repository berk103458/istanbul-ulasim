# İstanbul Ulaşım — Tasarım Sistemi

Bu belge, uygulamanın tasarım sistemini anlatır: tokenlar, CSS mimarisi, bileşenler, görünüm kuralları ve erişilebilirlik kuralları. Yeni ekran ya da bileşen yazarken buradan başla.

## 1. Görünümler

Aynı DOM ve aynı mantık üç görünümle çizilir. Görünüm = token seti (`tokens.css`) + az sayıda yerleşim kuralı (`kabuk.css`, `ana.css`). Ayrı veri akışı ya da ayrı şablon yazılmaz.

| Görünüm | Öznitelik | Yerleşim | Yazı tipleri |
|---|---|---|---|
| İskele Tabelası | `html[data-theme="iskele"]` (açık) | Kalkış panosu | IBM Plex Sans, IBM Plex Mono |
| Harita Öncelikli | `html[data-theme="harita"]` (açık) | Büyük harita, pinlerde dakika, yana kaydırmalı durak kartları, koyu alt çubuk | Bricolage Grotesque, Source Sans 3 |
| Koyu Peron | `html[data-theme="peron"]` (koyu) | Hat renkli şeritler, koyu harita | Atkinson Hyperlegible, Barlow Condensed |

- **Ayar:** `S.gorunum` = `otomatik` (varsayılan) | `iskele` | `harita` | `peron`. Otomatik, sistem açıkken İskele Tabelası, koyuyken Koyu Peron'dur. Eski kayıt geçişi: light → iskele, dark → peron, system → otomatik (`src/state/store.js`).
- **`data-color-mode`** görünümden gelir; hava teması ya da sistem koyuysa ayrıca `dark` olabilir.
- **Yerleşim:** `src/app/gorunumYerlesimi.js` arama, Ev/İş ve liste anahtarını görünümün istediği yere taşır ve alt sayfanın yarım payını (`--yarim`) yazar. Harita en az %35 görünür kalır.
- **Yazı tipleri** kendi sunucumuzdan gelir; tarayıcı yalnız etkin görünümün kullandığı dosyaları indirir.
- **Hava teması** varsayılan kapalıdır; açılınca yalnız renk ve başlık yazı tipini değiştirir, yerleşimi değiştirmez.

## 2. Tokenlar (`src/styles/tokens.css`)

Tokenlar yalnız `tokens.css`'te tanımlanır. Bileşen CSS'leri sabit hex, sayısal z-index ya da tokendan sapan yazı boyutu yazmaz.

### Renk
- **Anlamsal adlar (kaynak):** `--color-bg`, `--color-surface`, `--color-surface-2`, `--color-text`, `--color-muted`, `--color-border`, `--color-accent`, `--color-accent-ink`, `--color-accent-soft`, `--color-success`, `--color-warning`, `--color-danger`.
- **Eski Türkçe adlar (takma ad, geçiş için):** `--bg`, `--kart`, `--kart-2`, `--yazi`, `--soluk`, `--cizgi`, `--vurgu`, `--vurgu-yazi`, `--vurgu-yumusak`, `--iyi`, `--uyari`, `--hata`. Yeni kodda `--color-*` tercih edilir.
- **Ulaşım modları (görünümden bağımsız):** `--mod-otobus`, `--mod-mb`, `--mod-metro`, `--mod-marmaray`, `--mod-tram`, `--mod-vapur`, `--mod-fun`, `--mod-aktarma`, `--mod-wifi`.
- **Harita:** `--map-water`, `--water`, `--water-tint`, `--map-pin-shadow`, `--map-feature-shadow`. MapLibre boyaları bu tokenlardan `src/map/mapTokens.js` ile okunur.

### Tipografi
- **Skala:** `--fs-xs` 12 · `--fs-sm` 13 · `--fs-md` 15 · `--fs-lg` 17 · `--fs-xl` 20 · `--fs-2xl` 24 · `--fs-3xl` 30 px. **12 px altı yazı yok.**
- **Form alanları:** `--fs-input` 16 px; iOS'ta odaklanınca sayfa yakınlaşmasın diye.
- **Başlık fontu:** `--heading-font`, `--heading-weight` (görünüme göre). Sayaçlar `--num-font` kullanır.

### Boşluk ve ölçü
- **Boşluk:** `--sp-1` 4 · `--sp-2` 8 · `--sp-3` 12 · `--sp-4` 16 · `--sp-5` 20 · `--sp-6` 24 · `--sp-7` 28 · `--sp-8` 32 px. Ayrıca `--edge` / `--gutter` (ekran kenarı) ve `--stack-gap`.
- **Dokunma hedefi:** `--tap` 48 px, en az.
- **Kabuk:** `--sekme` (alt menü yüksekliği), `--side-w` (masaüstü paneli, 400 px), `--rail-w` (masaüstü sol menü; telefonda 0, ≥900 px'te 88 px), `--sheet-top`, `--float-bar-h`, `--safe-*` (güvenli alan).
- **Köşe:** `--radius`, `--radius-sm`, `--radius-lg` (görünüme göre, 2–4 px).
- **Gölge:** `--shadow-md|sm`; takma adları `--golge`, `--golge-hafif`.

### Hareket
`--ease-sheet`, `--ease-standard`, `--dur-fast`, `--dur-sheet`. Tüm animasyonların `prefers-reduced-motion: reduce` altında kapandığı kurallar `utilities` katmanındadır.

### Katman sırası (z-index)
`--z-map` < `--z-sheet` < `--z-float-*` < `--z-float` < `--z-mast` < `--z-side-panel` < `--z-side-nav` < `--z-float-search` < `--z-banner` < `--z-popover` < `--z-nav` < `--z-modal` < `--z-pilot` < `--z-toast`. Bileşen içi öne alma için `--z-raised*` kullanılır.

### Kırılma noktaları
360 (küçük telefon) · 600 (büyük telefon/tablet) · 900 (masaüstü; `SIDE_PANEL_MIN_WIDTH`, `src/app/bottomSheet.js`) · 1280 (geniş masaüstü). Media query'lerde değişken kullanılamadığı için değerler belge amaçlı olarak `tokens.css`'te yazılıdır.

## 3. CSS mimarisi

Katman sırası `src/styles/index.css`'te bir kez ilan edilir:

```
reset, vendor, tokens, base, layout, components, theme, views, utilities
```

| Katman | İçerik |
|---|---|
| `reset` | Kutu modeli, form öğesi sıfırlama (kütüphanelerden de önce) |
| `vendor` | MapLibre CSS |
| `tokens` | `tokens.css` |
| `base` | `html`/`body` tipografisi |
| `layout` | Uygulama kabuğu: harita, panel, alt menü, modal; görünümlerin kabuk farkları (`kabuk.css`) |
| `components` | Ortak bileşenler ve harita öğeleri (`components.css`, `map.css`) |
| `theme` | Ekranlar: durak panosu, rota başlığı, yerler, ayarlar (`ekranlar.css`) |
| `views` | Ana ve Duraklar (`ana.css`), rota (`rota.css`), Canlı Yolculuk, Park & Ride, pilot katmanlar, çevrimdışı raylı |
| `utilities` | `u-*` yardımcı sınıfları (`utilities.css`), hareket azaltma, iOS form yazı boyutu |

**Kurallar:**
- **`!important` yok.** Sonraki katman, önceki katmanı özgüllükten bağımsız ezer.
- **Sabit hex yalnız `tokens.css`'te.**
- **Şablonlarda inline stil yok.** Yalnız dinamik değerler için CSS değişkeni ataması yapılır: `style="--line-color:…"`, `--bg`, `--fill`, `--rot`, `--w`. `tests/app/inline-style.test.mjs` bunu denetler.
- **Veri kaynaklı renkler** (API'den gelen hat rengi) `safeColor()` / `isSafeCssColor()` (`src/views/a11y.js`) ile doğrulanır.

## 4. Bileşenler (`src/ui/components/`)

Hepsi kaçışlı `SafeHtml` döndürür; `el.innerHTML = …` ya da başka bir ``html`…` `` içinde kullanılır. Var olan sınıfları üretirler.

| Bileşen | Çıktı | Not |
|---|---|---|
| `button({ label, variant, size, attrs })` | `<button class="btn …">` | `variant`: `birincil` \| `tehlike`; `size`: `kucuk` |
| `iconButton({ icon, label, attrs })` | `.btn.ikon` | `label` erişilebilir ad ve `title` olur |
| `lineBadge({ code, color, icon })` | `.rozet` + `--line-color/--line-ink` | Kontrast ≥4.5:1 hesaplanır |
| `statusPill({ kind, text })` | `.durum-rozet` | `kind`: `canli`, `tarife`, `eski`, `uyari`, `hata`, `bilgi` |
| `chip({ label, active, attrs })` | `button.cip` + `aria-pressed` | Filtre çipleri |
| `card({ body })`, `listRow({ title, meta, … })` | `.kart`, `button.kart.satir` | Satır gerçek düğmedir |
| `sectionHeader({ title, level, trailing })` | `.baslik-satir` | h2/h3 |
| `emptyState({ message, actions })` | `.bos` | "Veri yok" |
| `errorState({ message, actions })` | `.bos.bos-hata` + `role="alert"` | Ağ/servis hatası; veri yokluğundan ayrı |
| `skeleton({ cards, rows })` | `.skeleton` | Yükleniyor |

**Güvenli şablonlar (`src/ui/html.js`):**
- `esc(value)` tek kaçış fonksiyonudur.
- ``html`<b>${x}</b>` `` değerleri otomatik kaçışlar. Diziler ve iç içe `SafeHtml` olduğu gibi eklenir; `null`/`false` boş yazılır.
- `raw()` yalnız uygulamanın ürettiği güvenilir HTML içindir.

**Biçimlendiriciler (`src/ui/format.js`):** `bas`, `metre`, `saat`, `renkKod`, `metrobusMu`, `hataMesaji`.

**Yardımcı sınıflar (`src/styles/utilities.css`):** `u-flex`, `u-gap-8`, `u-mt-12`, `u-ink`, `u-text-sm`… Inline stil yerine kullanılır. Yeni kodda önce bileşen sınıfı tercih edilir.

## 5. Kabuk ve gezinme

- **Alt menü 4 sekme:** Ana, Duraklar, Hatlar, Kesinti. Rota sekme değildir: Ana'daki "Nereye?" aramasından, Ev/İş düğmelerinden ya da "Rota planla" satırından açılır; eski `?tab=rota` bağlantıları çalışır. "Hatlar" sekmesi `S.sekme` değildir; son kullanılan hat sekmesine (`otobus`/`rayli`/`vapur`) çözülür (`src/app/navigation.js`).
- **Hatlar alt sekmeleri:** `#altSekmeler` panelin içinde, `#icerik` dışında durur; içerik hata verse de erişilebilir kalır.
- **Tek arama:** "Nereye?" yer, istasyon/iskele, durak ve hattı birlikte arar (`src/app/homeSearch.js`). Telefonda açıkken tam ekrandır ve alt menü gizlenir.
- **Kesinti rozeti** yalnız favori ve sık kullanılan hatları sayar (`src/app/ilgiliKesinti.js`).
- **Masaüstü (≥900 px):** Sol dikey menü (`--rail-w`), yanında 400 px panel, sağda harita.
- **Telefon:** Üç konumlu alt panel. Detent adları: `kapali`, `yarim`, `tam`. Tutamak `aria-expanded` ve durum etiketi taşır; ↑/↓/Home/End tuşlarıyla çalışır.
- **Tek h1:** Her sayfada tek h1 vardır: `#sayfaBaslik` (görsel olarak gizli), sayfa başlığını izler (`src/ui/pageTitle.js`). Panel başlıkları h2'dir.

## 6. Erişilebilirlik kuralları

- **Düğmeler:** Tıklanabilir satırlar gerçek `<button>`'dır. İçlerinde başka etkileşimli öğe (bağlantı, düğme) olmaz; ikincil eylemler kardeş öğe olarak konur.
- **Dokunma ve yazı:** Dokunma hedefi en az 48×48 px, yazı en az 12 px.
- **Kontrast:** Metinde en az 4.5:1. Hat rozetleri bunu `badgeColors()` ile garanti eder.
- **Odak:** Odak halkası `--odak` / `--odak-halka` ile görünür. Odaklanan öğeyi kaydırma yalnız klavye odağında (`:focus-visible`) yapılır.
- **Ekran okuyucu:** Boş ve hata durumları ayrışır (`errorState` = `role="alert"`). Canlı bölgeler sık değişen değerleri (GPS yaşı vb.) her saniye okutmaz.
- **Hareket:** `prefers-reduced-motion` altında hareket kapanır.

## 7. Yapılacaklar / yapılmayacaklar

| Yap | Yapma |
|---|---|
| Renk, boşluk, yazı ve z-index için token kullan | Sabit hex, `!important`, 12 px altı yazı |
| Yeni stili doğru katmana koy | Özgüllük yarışı için seçici uzatma |
| Bileşen ya da `u-*` yardımcısı kullan | Şablonda `style="color:…"` |
| API rengini `safeColor()` ile doğrula | Veriyi `style` içine doğrudan yazma |
| Metni `t()` ile, TR ve EN birlikte ekle | Koda sabit Türkçe metin |
| Görünümü değiştirmeyen refaktörü hesaplanmış stil karşılaştırmasıyla doğrula | "Görsel olarak aynı" diye varsaymak |
