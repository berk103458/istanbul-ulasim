const places = {
  kadikoy: [29.0222, 40.9919],
  karakoy: [28.9782, 41.0218],
  sishane: [28.9738, 41.0283],
  taksim: [28.9851, 41.0368],
  eminonu: [28.974, 41.0175],
  uskudar: [29.0159, 41.027],
  haydarpasa: [29.0188, 40.9975],
  moda: [29.0264, 40.9827],
  sarayburnu: [28.9865, 41.0146],
  kizkulesi: [29.0059, 41.0211],
  besiktas: [29.005, 41.0405],
};
const palettes = {
  A: ['#e5e9e5', '#c7ded0', '#b5d7e8', '#f8faf9', '#c9d2d5', '#fff', '#475e65', '#3b6881', '#2558ce', '#526978', '#238160'],
  B: ['#ebe7d9', '#d7ddc3', '#bad6d8', '#fcf8ea', '#d2c8b5', '#fff7e3', '#4c5447', '#36666f', '#8c332e', '#655238', '#2b6d60'],
  C: ['#e8e4ed', '#d2ded7', '#c7d3e8', '#f8f5f9', '#c7bfce', '#fbfaf8', '#585365', '#495c82', '#622fa5', '#69577b', '#197859'],
  Adark: ['#24303a', '#263e3d', '#142330', '#37444e', '#273741', '#465360', '#becbd0', '#8faabf', '#8aadff', '#a0b4ca', '#70d5a5'],
  Bdark: ['#2b3738', '#344843', '#16303a', '#41504f', '#2d4041', '#516260', '#dfd8c7', '#98bbc0', '#f3a095', '#b8c8ba', '#80cfb7'],
  Cdark: ['#332d40', '#364340', '#20273d', '#494357', '#332e49', '#58516b', '#dbd1e8', '#a6b7dc', '#c9a0ff', '#d7bce8', '#a3e7ca'],
};

function drawMap(canvas) {
  const { left, top, count, geometry } = window.mapData;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = w * 2;
  canvas.height = h * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  const variant = canvas.dataset.variant;
  const kind = canvas.dataset.map;
  const colors = palettes[variant];
  const mini = kind === 'stop';
  const route = kind === 'route';
  const large = variant.startsWith('A');
  const center = mini ? [29.017, 40.9953] : route ? [28.999, 41.0145] : [29.0015, 41.013];
  const scale = mini ? 0.46 : route ? (h - 49) / 1390 : large ? 0.252 : 0.174;
  const scaleBar = canvas.parentElement.querySelector('.map-scale');
  if (scaleBar) {
    const metersPerUnit = 40075016.69 * Math.cos(center[1] * Math.PI / 180) / (count * 1024);
    const barLength = 500 * scale / metersPerUnit;
    scaleBar.style.setProperty('--bar-width', `${barLength}px`);
  }
  function project([lon, lat]) {
    return [
      ((lon + 180) / 360 * count - left) * 1024,
      ((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * count - top) * 1024,
    ];
  }
  const [cx, cy] = project(center);
  const px = x => (x - cx) * scale + w / 2;
  const py = y => (y - cy) * scale + h / 2;
  const point = ll => project(ll).map((v, i) => i ? py(v) : px(v));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, w, h);
  function layer(group, color, width = 0) {
    ctx.beginPath();
    for (const feature of geometry[group]) {
      for (const path of feature) {
        ctx.moveTo(px(path[0]), py(path[1]));
        for (let i = 2; i < path.length; i += 2) ctx.lineTo(px(path[i]), py(path[i + 1]));
        if (!width) ctx.closePath();
      }
    }
    if (width) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  layer('park', colors[1]);
  layer('water', colors[2]);
  layer('street', colors[3], mini ? 1.35 : .8);
  layer('main', colors[4], mini ? 3.5 : 2.65);
  layer('main', colors[5], mini ? 2.1 : 1.55);

  function line(points, color, width, dash = []) {
    const coordinates = points.map(point);
    ctx.beginPath();
    ctx.moveTo(...coordinates[0]);
    for (const xy of coordinates.slice(1)) ctx.lineTo(...xy);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  function label(ll, name, dx, dy, { water = false, size = 11, align = 'center' } = {}) {
    const [x, y] = point(ll);
    ctx.font = `${water ? 'italic 500' : '650'} ${size}px "Segoe UI", sans-serif`;
    const textWidth = ctx.measureText(name).width;
    const start = align === 'left' ? 0 : align === 'right' ? textWidth : textWidth / 2;
    const tx = Math.max(6 + start, Math.min(w - 6 - textWidth + start, x + dx));
    const ty = y + dy;
    if (ty < 11 || ty > h - 10) return;
    ctx.textAlign = align;
    ctx.lineWidth = 3;
    ctx.strokeStyle = water ? colors[2] : colors[0];
    ctx.strokeText(name, tx, ty);
    ctx.fillStyle = water ? colors[7] : colors[6];
    ctx.fillText(name, tx, ty);
  }
  function dot(key, color, radius = 4) {
    ctx.beginPath();
    ctx.arc(...point(places[key]), radius, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = variant.endsWith('dark') ? '#182533' : '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  const crossing = [places.kadikoy, [29.0178, 40.9937], [29.0089, 41.0013], [28.9988, 41.0094],
    [28.9865, 41.0187], places.karakoy];
  if (mini) {
    label(places.haydarpasa, 'Haydarpaşa', 0, -10);
    dot('kadikoy', colors[8], 7);
    label(places.kadikoy, 'Kadıköy İskelesi', -12, 3, { align: 'right' });
    label([29.007, 40.997], 'Marmara Denizi', 0, 0, { water: true });
  } else {
    if (route) line(crossing, colors[0], 8);
    line(crossing, colors[8], route ? 4.75 : 2.2, route ? [] : [3, 4.5]);
    if (route) line([places.karakoy, [28.9758, 41.023], [28.9745, 41.0267], places.sishane], colors[9], 3, [2, 4]);
    const metro = [places.sishane, [28.9772, 41.0293], [28.9802, 41.034], places.taksim];
    if (!route) metro.push([28.9875, 41.0395], [28.9863, 41.048]);
    line(metro, colors[10], route ? 3.5 : 2.65);
    dot('karakoy', colors[8], 5);
    dot('kadikoy', colors[8], 7);
    dot('sishane', colors[10], 4.5);
    if (route) {
      dot('taksim', colors[10], 5);
      label(places.taksim, 'Taksim', 12, 4, { align: 'left' });
    }
    if (!route) {
      dot('uskudar', colors[8]);
      label(places.uskudar, 'Üsküdar', 11, -11);
      label(places.besiktas, 'Beşiktaş', 10, -7);
      label(places.taksim, 'Taksim', 10, -8);
      label(places.moda, 'Moda', 8, -4);
      label(places.haydarpasa, 'Haydarpaşa', 12, -10);
      label(places.eminonu, 'Eminönü', -1, 7);
    }
    label(places.karakoy, 'Karaköy', -8, 3, { align: 'right' });
    label(places.sishane, 'Şişhane', -9, -3, { align: 'right' });
    label(places.kadikoy, 'Kadıköy', route ? -11 : 12, route ? 2 : 4, { align: route ? 'right' : 'left' });
    label([29.0067, 41.0136], 'İstanbul Boğazı', 0, 0, { water: true, size: 11 });
  }
}
