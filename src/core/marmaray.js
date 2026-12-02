/**
 * Marmaray (Gebze – Halkalı) istasyon listesi — uygulamadaki TEK kaynak.
 * Hem API.marmaray (core/api.js) hem rota planlayıcı (core/router.js) hem de
 * Raylı sekmesi (views/railView.js) bu listeyi kullanır; kopya tutmayın.
 *
 * Kayıt biçimi: [ad, enlem, boylam, Gebze'den dakika, aktarmalar]
 */
export const MARMARAY_STATIONS = [
  ["Gebze", 40.78425, 29.40956, 0, []],
  ["Darıca", 40.79142, 29.39184, 2.8, []],
  ["Osmangazi", 40.79927, 29.38001, 4.8, []],
  ["Fatih", 40.80763, 29.36393, 7.3, []],
  ["Çayırova", 40.8105, 29.34751, 9.4, []],
  ["Tuzla", 40.82995, 29.32236, 13.9, []],
  ["İçmeler", 40.84565, 29.30006, 17.6, []],
  ["Aydıntepe", 40.85229, 29.29317, 19.1, []],
  ["Güzelyalı", 40.85685, 29.2835, 20.7, []],
  ["Tersane", 40.86098, 29.27336, 22.4, []],
  ["Kaynarca", 40.8713, 29.25603, 25.1, []],
  ["Pendik", 40.88021, 29.23167, 28.6, ["YHT"]],
  ["Yunus", 40.8845, 29.21054, 31.3, []],
  ["Kartal", 40.88861, 29.19119, 33.9, []],
  ["Başak", 40.89056, 29.17735, 36.1, []],
  ["Atalar", 40.89859, 29.16945, 37.9, []],
  ["Cevizli", 40.91002, 29.15605, 40.4, []],
  ["Maltepe", 40.92065, 29.13353, 43.6, []],
  ["Süreyya Plajı", 40.92683, 29.1242, 45.3, []],
  ["İdealtepe", 40.93781, 29.11426, 47.5, []],
  ["Küçükyalı", 40.94626, 29.10682, 49.5, []],
  ["Bostancı", 40.9538, 29.09506, 51.6, ["M8", "İDO"]],
  ["Suadiye", 40.96048, 29.08442, 53.6, []],
  ["Erenköy", 40.97141, 29.07647, 55.9, []],
  ["Göztepe", 40.97916, 29.06256, 58.3, []],
  ["Feneryolu", 40.9787, 29.04901, 60.1, []],
  ["Söğütlüçeşme", 40.9909, 29.03763, 62.6, ["Metrobüs", "YHT"]],
  ["Ayrılık Çeşmesi", 41.00014, 29.03014, 64.6, ["M4"]],
  ["Üsküdar", 41.02576, 29.01379, 70, ["M5", "Vapur"]],
  ["Sirkeci", 41.01355, 28.97705, 74.8, ["T1", "Vapur"]],
  ["Yenikapı", 41.00478, 28.94958, 78.5, ["M1A", "M1B", "M2"]],
  ["Kazlıçeşme", 40.99269, 28.91688, 83.2, []],
  ["Zeytinburnu", 40.98587, 28.90545, 85.2, []],
  ["Yenimahalle", 40.98174, 28.88105, 88.4, []],
  ["Bakırköy", 40.98027, 28.87232, 89.7, ["M3", "YHT"]],
  ["Ataköy", 40.98022, 28.85623, 91.7, ["M9"]],
  ["Yeşilyurt", 40.96548, 28.83728, 95.4, []],
  ["Yeşilköy", 40.96266, 28.82488, 97.1, []],
  ["Florya Akvaryum", 40.96777, 28.79705, 100.7, []],
  ["Florya", 40.97296, 28.78748, 102.3, []],
  ["Küçükçekmece", 40.98853, 28.77295, 105.8, ["Metrobüs"]],
  ["Mustafa Kemal", 41.00628, 28.77395, 109.1, []],
  ["Halkalı", 41.01784, 28.76644, 111.6, ["YHT"]],
];

export const MARMARAY_LINE_ID = "MR";

/** Liste kayıtlarını istasyon nesnelerine çevirir (API.marmaray.istasyonlar biçimi). */
export function marmarayStationList() {
  return MARMARAY_STATIONS.map(([ad, lat, lon, dk, aktarmalar], idx) => ({
    id: "mr:" + idx,
    idx,
    ad,
    lat,
    lon,
    hat: "Marmaray",
    hatId: MARMARAY_LINE_ID,
    sira: idx + 1,
    dk,
    aktarmalar,
  }));
}

/**
 * "mr:<sıra>" (API listesi) ya da "mr:<ad>" (durak keşfi / durak penceresi) kimliğini
 * verilen istasyon listesindeki sıraya çevirir; bulunamazsa -1.
 */
export function findMarmarayStationIndex(stations, id) {
  const raw = String(id ?? "");
  const key = raw.startsWith("mr:") ? raw.slice(3) : raw;
  if (!key || !Array.isArray(stations)) return -1;
  const byId = stations.findIndex((s) => s.id === raw);
  if (byId >= 0) return byId;
  const byName = stations.findIndex((s) => s.ad === key);
  if (byName >= 0) return byName;
  if (!/^\d+$/.test(key)) return -1;
  const n = Number(key);
  const byIdx = stations.findIndex((s) => s.idx === n);
  return byIdx >= 0 ? byIdx : n < stations.length ? n : -1;
}
