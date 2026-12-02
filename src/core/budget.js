/**
 * Süre bütçesi: yavaş ikincil veri (duyuru, trafik, canlı konum, sefer saatleri…) ilk çizimi
 * en fazla `ms` bekletir. Süre dolarsa `fallback` ile devam edilir; veri sonradan gelirse
 * `onLate` bir kez çağrılır (çağıran paneli yeniden çizer). Hata da "geldi" sayılır.
 *
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {T} fallback
 * @param {() => void} [onLate]
 * @returns {Promise<T>}
 */
export function withinBudget(promise, ms, fallback, onLate) {
  let timer = null;
  let settled = false;
  const guarded = Promise.resolve(promise).then(
    (value) => { settled = true; return value; },
    (err) => { settled = true; throw err; },
  );
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (settled) return;
      if (typeof onLate === "function") guarded.then(() => onLate(), () => onLate());
      else guarded.catch(() => {});
      resolve(fallback);
    }, ms);
  });
  return Promise.race([guarded, timeout]).finally(() => clearTimeout(timer));
}

/** İlk çizimin ikincil veriler için beklediği en uzun süre. */
export const FIRST_PAINT_BUDGET_MS = 2500;
