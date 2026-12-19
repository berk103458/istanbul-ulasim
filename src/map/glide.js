/**
 * Noktayı iki ölçüm arasında kaydırır (ışınlanma yok): yeni hedef, noktanın o an göründüğü yerden başlar ve
 * ölçümlerin geliş aralığı kadar sürer; böylece sürekli yürüyüşte nokta hiç durmadan ilerler.
 */
// Adım ve GPS art arda gelince hız zıplamasın diye alt sınır geniştir.
const EN_AZ_MS = 600;
const EN_COK_MS = 1200;

export function createGlide(draw, { raf = globalThis.requestAnimationFrame?.bind(globalThis), now = () => performance.now() } = {}) {
  let yer = null;
  let bas = null;
  let hedef = null;
  let baslangic = 0;
  let sure = 0;
  let sonHedefMs = 0;
  let calisiyor = false;

  function kare() {
    const f = sure > 0 ? Math.min(1, (now() - baslangic) / sure) : 1;
    yer = [bas[0] + f * (hedef[0] - bas[0]), bas[1] + f * (hedef[1] - bas[1])];
    calisiyor = f < 1;
    draw(yer, f === 1);
    if (calisiyor) raf(kare);
  }

  return {
    /** @returns {number} kaymanın süresi (ms); 0 = doğrudan yerleşti */
    to(nokta, { atla = false } = {}) {
      const t = now();
      const aralik = t - sonHedefMs;
      sonHedefMs = t;
      hedef = nokta;
      if (atla || !yer || !raf) {
        sure = 0;
        bas = nokta;
        kare();
        return 0;
      }
      bas = yer;
      baslangic = t;
      sure = Math.min(EN_COK_MS, Math.max(EN_AZ_MS, aralik));
      if (!calisiyor) {
        calisiyor = true;
        raf(kare);
      }
      return sure;
    },
    yer: () => yer,
  };
}
