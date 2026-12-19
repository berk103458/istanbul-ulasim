// Metro/tramvay "tahmini tren" seferleri: yalnız Metro İstanbul'un resmî kalkış saatlerinden.
// Tarife gelmezse sefer uydurulmaz (kalkmamış tren yolda gösterilmez). Raylı ekranda tembel yüklenir.
import { API, tarifesizIstasyon } from "../core/api.js";
import { Plan } from "../core/router.js";
import { Zaman } from "../core/time.js";

export async function rayliTahminiHazirla(hat, istasyonlar) {
  const ag = Plan.kur({ hatlar: [hat], istasyonlar, marmaray: false });
  const yonler = await API.metro.yonler(hat.id).catch(() => []);
  const seferler = [];
  for (const p of ag.desenler) {
    const d = p.d.map((i) => ag.duraklar[i]);
    const toplam = p.t[p.t.length - 1];
    const hedef = Plan.norm(d[d.length - 1].ad);
    const bas0 = Plan.norm(d[0].ad);
    const y = yonler.find((x) => {
      const [a, b] = x.ad.split("->").map(Plan.norm);
      return (
        (b && (b.startsWith(hedef.slice(0, 5)) || hedef.startsWith(b.slice(0, 5)))) ||
        (a && a.startsWith(bas0.slice(0, 5)))
      );
    });
    let kalkislar = [];
    if (y && !tarifesizIstasyon(d[0].istId)) {
      try {
        const geri = new Date(Date.now() - (toplam + 3) * 60000);
        const p2 = (n) => String(n).padStart(2, "0");
        const iso = `${geri.getFullYear()}-${p2(geri.getMonth() + 1)}-${p2(geri.getDate())}T${p2(geri.getHours())}:${p2(geri.getMinutes())}:00`;
        const j = JSON.parse(
          await API.http("https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetTimeTable", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ BoardingStationId: d[0].istId, LineId: hat.id, DirectionId: y.id, DateTime: iso }),
          })
        );
        kalkislar = (j.Data?.[0]?.TimeInfos?.Times || []).map(Zaman.dk).filter((x) => x != null);
      } catch {
        // fallback below
      }
    }
    // Resmî tarife gelmezse sefer uydurulmaz: kalkmamış treni yolda göstermek yanlış olur.
    for (const k of kalkislar) {
      seferler.push({
        key: p.id + "@" + k,
        hat: hat.ad,
        renk: hat.renk,
        tur: p.tur,
        hedef: d[d.length - 1].ad,
        d,
        t: p.t.map((x) => k + x),
      });
    }
  }
  return seferler;
}
