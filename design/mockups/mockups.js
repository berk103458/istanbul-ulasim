const icons = {
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm9 9-9 5-9-5m18 4-9 5-9-5"/>',
  locate: '<path d="m3 11 17-7-7 17-2-8-8-2Z"/>',
  map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16"/>',
  route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 1 1 0-6h7"/>',
  bookmark: '<path d="M6 5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16l-6-4-6 4Z"/>',
  boat: '<path d="M4 15l2-6h12l2 6M9 9V5h6v4m-3-4V3M2 18c2 1.5 4 1.5 6 0 2 1.5 6 1.5 8 0 2 1.5 4 1.5 6 0M4 15h16l-1 3M4 15l1 3"/>',
  train: '<rect x="5" y="3" width="14" height="15" rx="4"/><path d="M5 10h14M8 18l-2 3m10-3 2 3m-9-7h.01m6 0h.01"/>',
  bus: '<rect x="4" y="4" width="16" height="14" rx="3"/><path d="M4 11h16M7 18v3m10-3v3m-9-6h.01m8 0h.01"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="m7 11 4-3 3 1 2 4 3 1m-7-5-1 6-4 5m4-5 5 2 1 4"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8Zm-8 11a2 2 0 0 0 4 0"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  moon: '<path d="M20 15A8.5 8.5 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z"/>',
  wave: '<path d="M2 9c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3M2 17c2.5 0 2.5-3 5-3s2.5 3 5 3 2.5-3 5-3 2.5 3 5 3"/>',
  radio: '<path d="M8 8a6 6 0 0 0 0 8m8-8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14m14-14a10 10 0 0 1 0 14"/><circle cx="12" cy="12" r="1.2"/>',
  swap: '<path d="M8 4v15m-4-4 4 4 4-4m4 5V5m-4 4 4-4 4 4"/>',
};

const icon = (name, size = 21) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24"
  fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"
  stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const button = (name, label) => `<button type="button" class="icon-button" aria-label="${label}">${icon(name)}</button>`;
const chip = (mode, label) => `<span class="mode ${mode}">${label}</span>`;
const live = (label = 'Canlı') => `<span class="live"><i></i>${label}</span>`;
const names = {
  A: ['Harita öncelikli', 'Yakındaki durakları bul'],
  B: ['İskele tabelası', 'Şehri yerinden oku'],
  C: ['Aktarma akışı', 'Bir sonraki adımı gör'],
};
const screens = [['home', 'Ana ekran ve harita'], ['stop', 'Durak panosu'], ['route', 'Rota sonucu'], ['dark', 'Karanlık tema']];

function status() {
  return `<div class="status"><span>17:14</span><span class="system-symbols" aria-hidden="true">
    <svg width="64" height="12" viewBox="0 0 64 12" fill="currentColor"><path d="M0 8h3v4H0zm4-2h3v6H4zm4-3h3v9H8zm4-3h3v12h-3z"/>
    <path d="M22 4a10 10 0 0 1 14 0l-1.6 1.6a7.8 7.8 0 0 0-10.8 0ZM25 7a5.8 5.8 0 0 1 8 0l-1.6 1.6a3.6 3.6 0 0 0-4.8 0Zm2.7 3a1.8 1.8 0 0 1 2.6 0L29 11.3Z"/>
    <rect x="42.5" y="1.5" width="18" height="9" rx="2.2" fill="none" stroke="currentColor" stroke-opacity=".65"/>
    <rect x="44" y="3" width="15" height="6" rx="1"/><path d="M62 4v4a2 2 0 0 0 0-4Z"/></svg>
    </span></div>`;
}

function nav(active) {
  return `<nav aria-label="Ana menü">${[
    ['map', 'Harita'], ['route', 'Rota'], ['boat', 'Seferler'], ['bookmark', 'Kayıtlı'],
  ].map(([key, label]) => `<button type="button" ${active === key ? 'aria-current="page"' : ''}>
    <span>${icon(key, 21)}</span>${label}</button>`).join('')}</nav>`;
}

function map(direction, kind, dark = false, tools = false) {
  return `<figure class="mapbox ${kind}-map">
    <canvas data-variant="${direction}${dark ? 'dark' : ''}" data-map="${kind}"
      role="img" aria-label="Kadıköy, Karaköy ve çevresinin ulaşım haritası"></canvas>
    ${tools ? `<div class="map-tools">${button('layers', 'Harita katmanları')}${button('locate', 'Konumum')}</div>
      <span class="map-scale">500 m</span>` : ''}
    <figcaption>OpenFreeMap · © OpenMapTiles · © OpenStreetMap</figcaption>
  </figure>`;
}

function search(direction) {
  return `<button type="button" class="search">${icon('search', 20)}
    <span>${direction === 'C' ? 'Durak, hat veya adres ara' : 'Nereye gitmek istersin?'}</span>${icon('arrow', 19)}</button>`;
}

function ferryCrest() {
  return `<svg class="ferry-crest" width="92" height="69" viewBox="0 0 92 69" fill="none" aria-hidden="true">
    <path d="M13 50V36a33 33 0 0 1 66 0v14M20 50V36a26 26 0 0 1 52 0v14" stroke="currentColor" opacity=".45"/>
    <path d="M33 44h27l-5 7H37l-4-7Zm5-1 3-8h12l3 8m-10-8v-6h5m-7 10h2m4 0h2M22 55c6 3 11 3 16 0 5 3 11 3 16 0 5 3 11 3 16 0m-40 6c5 2 9 2 15 0 5 2 10 2 16 0" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M40 22c2-1 4-.6 6 1 2-1.6 4-2 6-1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
  </svg>`;
}

function placeRow(symbol, name, detail, trailing, mode = 'water') {
  return `<div class="place-row"><span class="place-icon ${mode}">${icon(symbol, 20)}</span>
    <div><strong>${name}</strong><small>${detail}</small></div><span class="row-tail">${trailing}</span></div>`;
}

function home(direction, dark) {
  const mapView = map(direction, 'home', dark, true);
  const near = placeRow('boat', 'Kadıköy İskelesi', 'Karaköy yönü', '<b>6 dk</b><small>320 m</small>');
  const metro = placeRow('train', 'Kadıköy Metro', 'M4 · Sabiha Gökçen yönü', icon('chevron', 16), 'rail');
  if (direction === 'A') {
    return `<div class="a-home">${mapView}<header class="home-overlay">
      <div class="wordmark"><span>İstanbul Ulaşım</span>${dark ? icon('moon', 17) : ''}</div>
      ${search(direction)}</header>
      <section class="near-sheet"><div class="grab"></div><h1>Yakınında</h1>
      ${near}${metro}</section></div>${nav('map')}`;
  }
  if (direction === 'B') {
    return `<header class="b-mast"><div class="b-wordmark">İstanbul Ulaşım</div>
      <h1>Kadıköy</h1><p>${dark ? 'Gece görünümü' : 'Rıhtım ve çevresi'}</p>${ferryCrest()}</header>
      <div class="b-home-body">${search(direction)}${mapView}<section>
      <h2>Rıhtımdan</h2>${near}${metro}</section></div>${nav('map')}`;
  }
  return `<header class="c-home-heading"><div class="wordmark">${icon('route', 19)} İstanbul Ulaşım ${dark ? icon('moon', 17) : ''}</div>
    <h1>Buradan nereye?</h1>${search(direction)}</header>${mapView}
    <section class="c-home-body"><div class="section-line"><h2>Yakındaki bağlantılar</h2><small>Kadıköy</small></div>
    <div class="connection"><span>${chip('water', icon('boat', 15) + ' Vapur')}</span>
    <div><strong>Karaköy</strong><small>Kadıköy İskelesi</small></div><div><b>6<span> dk</span></b><small>${live()}</small></div></div>
    ${metro}<div class="saved-service">${icon('bookmark', 17)}<b>500T</b><span>4. Levent yönü</span>${icon('chevron', 15)}</div></section>${nav('map')}`;
}

const departures = [
  ['Karaköy', '17:20', '6', 'Canlı tahmin', true],
  ['Karaköy', '17:40', '26', 'Tarife', false],
  ['Beşiktaş', '17:45', '31', 'Tarife', false],
];

function departureRows(rows) {
  return `<div class="departures">${rows.map(([name, time, mins, source, isLive]) =>
    `<div class="departure"><span class="place-icon water">${icon('boat', 19)}</span>
      <div><strong>${name}</strong><small><time>${time}</time><span class="data-source">${isLive ? live(source) : source}</span></small></div>
      <div class="eta ${isLive ? 'is-live' : ''}"><b>${mins}</b> dk</div></div>`).join('')}</div>`;
}

function topbar(title, action = 'bookmark', actionLabel = 'Durağı kaydet') {
  return `<div class="topbar">${button('back', 'Geri')}<span>${title}</span>${button(action, actionLabel)}</div>`;
}

function stop(direction) {
  if (direction === 'A') {
    return `${topbar('Durak panosu')}
      <header class="screen-heading"><h1>Kadıköy İskelesi</h1><p>Şehir Hatları · Rıhtım</p></header>
      ${map('A', 'stop')}
      <section class="stop-body"><div class="section-line"><h2>Sıradaki vapurlar</h2><small>17:14’te güncellendi</small></div>
      ${departureRows(departures)}</section>
      <button type="button" class="cta outline">${icon('bell', 19)} Seferi hatırlat</button>${nav('boat')}`;
  }
  if (direction === 'B') {
    return `<div class="b-stop-top">${topbar('Durak panosu')}
      <header class="b-stop-heading"><h1>Kadıköy İskelesi</h1><p>Şehir Hatları · Rıhtım</p>${ferryCrest()}</header>
      <div class="pier-next"><div><span>Sıradaki kalkış</span><strong>Karaköy</strong><small>${live('Canlı tahmin')}</small></div>
        <div><time>17:20</time><small>6 dk kaldı</small></div></div></div>
      <section class="b-stop-body"><div class="section-line"><h2>Sonraki vapurlar</h2><small>17:14’te güncellendi</small></div>
      ${departureRows(departures.slice(1))}${map('B', 'stop')}</section>
      <button type="button" class="cta outline">${icon('bell', 19)} Seferi hatırlat</button>${nav('boat')}`;
  }
  return `${topbar('Durak panosu')}
    <header class="screen-heading"><h1>Kadıköy İskelesi</h1><p>Şehir Hatları · Rıhtım</p></header>
    <section class="c-stop-body"><div class="next-arrival">
      <div>${chip('water', icon('boat', 15) + ' Vapur')}<h2>Karaköy</h2>${live('Canlı tahmin')}<small>17:14’te güncellendi</small></div>
      <div class="countdown"><b>6</b><span>dk</span><small>Kalkış 17:20</small></div></div>
      <div class="section-line"><h2>Sonraki vapurlar</h2></div>${departureRows(departures.slice(1))}
      <div class="transfer-link">${icon('route', 21)}<div><b>Karaköy’de aktarma</b><small>Şişhane M2 · 7 dk yürüyüş</small></div>${icon('chevron', 17)}</div></section>
      <button type="button" class="cta outline">${icon('bell', 19)} Seferi hatırlat</button>${nav('boat')}`;
}

const legs = [
  ['17:20', 'boat', 'water', 'Vapur', 'Kadıköy → Karaköy', '20 dk'],
  ['17:40', 'walk', 'walk', 'Yürü', 'Karaköy → Şişhane', '7 dk'],
  ['17:48', 'train', 'rail', 'M2', 'Şişhane → Taksim', '3 dk'],
];

function legsList() {
  return `<ol class="legs">${legs.map(([time, symbol, mode, label, endpoints, duration]) =>
    `<li><time>${time}</time><span class="leg-icon ${mode}">${icon(symbol, 18)}</span>
      <div><strong>${endpoints}</strong><small>${label} · ${duration}</small></div></li>`).join('')}</ol>`;
}

function routeSummary() {
  return `<div class="route-summary"><div><strong>37 <span>dk</span></strong><small>1 aktarma</small></div><div>
    <b>17:51</b><small>Taksim’e varış</small></div></div>`;
}

function route(direction) {
  const heading = `<header class="screen-heading route-heading"><h1>Taksim’e</h1><p>Kadıköy İskelesi’nden</p></header>`;
  const action = '<button type="button" class="cta">Yolculuğu başlat</button><div class="home-indicator"></div>';
  if (direction === 'A') return `${topbar('Rota sonucu', 'swap', 'Başlangıç ve varışı değiştir')}
      ${heading}${map('A', 'route')}<section class="route-body">${routeSummary()}${legsList()}</section>${action}`;
  if (direction === 'B') return `<div class="b-route-top">${topbar('Rota sonucu', 'swap', 'Başlangıç ve varışı değiştir')}
      ${heading}${ferryCrest()}</div><section class="b-route-body">${routeSummary()}
      ${map('B', 'route')}${legsList()}</section>${action}`;
  return `${topbar('Rota sonucu', 'swap', 'Başlangıç ve varışı değiştir')}
    ${heading}<section class="c-route-body">${routeSummary()}<div class="ribbon" aria-label="Vapur, yürüyüş ve M2">
    <span>${icon('boat', 17)} Vapur</span><span>${icon('walk', 17)} 7 dk</span><span>${icon('train', 17)} M2</span></div>
    ${map('C', 'route')}<div class="next-step"><div><small>Sıradaki adım</small><h2>Karaköy vapuruna bin</h2></div>
    <time>17:20</time></div>${legsList()}</section>${action}`;
}

function phone(direction, screen) {
  const dark = screen === 'dark';
  const inner = screen === 'route' ? route(direction) : screen === 'stop' ? stop(direction) : home(direction, dark);
  return `<article class="phone ${direction} screen-${screen}" ${dark ? 'data-theme="dark"' : ''}
    aria-label="${screens.find(([key]) => key === screen)[1]}">${status()}${inner}</article>`;
}

const params = new URLSearchParams(location.search);
const direction = Object.hasOwn(names, params.get('direction')) ? params.get('direction') : 'A';
const screen = screens.some(([key]) => key === params.get('screen')) ? params.get('screen') : 'home';
const summary = params.has('summary');
document.documentElement.classList.toggle('is-summary', summary);
document.querySelector('#studio').innerHTML = summary ? `<section class="board board-${direction}">
  <header class="board-header"><div><p>İstanbul Ulaşım <span>/</span> Yön ${direction}</p>
  <h1>${names[direction][0]}</h1></div><p>${names[direction][1]}</p></header>
  <div class="board-grid">${screens.map(([key, label]) =>
    `<figure><figcaption>${label}</figcaption>${phone(direction, key)}</figure>`).join('')}</div>
  </section>` : phone(direction, screen);

document.fonts.ready.then(() => {
  document.querySelectorAll('canvas').forEach(drawMap);
  document.documentElement.dataset.ready = 'true';
});
