// POST /api/err: istemcinin yakalanmamış JS hata bildirimini (src/core/errorReport.js) tek satır
// JSON olarak loga yazar ve D1 bağlıysa client_errors
// tablosunda saklar (docs/HATA_LOGLARI.md). Secret ve üçüncü parti yok.

import { scrub } from "../shared/scrub.js";

const ORIGINS = new Set([
  "https://istanbululasim.org",
  "https://www.istanbululasim.org",
  "https://istanbul-ulasim.pages.dev",
  "capacitor://localhost",
  "https://localhost",
  "http://localhost",
]);
const MAX_BODY = 4096;
const FIELDS = { kind: 20, name: 60, message: 300, source: 200, stack: 1500, version: 20, runtime: 20 };

// Uç herkese açık: satır ve sayaç sınırı, hesap tablolarıyla ortak D1 kotasını korur.
export const MAX_DAILY_ROWS = 200;
export const MAX_COUNT = 100;

// Gün bazlı: D gününün kaydı D+30'da silinir, yani hiçbir kayıt 30 günü geçmez.
export function purgeClientErrors(db, day = new Date().toISOString().slice(0, 10)) {
  return db.prepare("DELETE FROM client_errors WHERE day <= date(?1, '-30 days')").bind(day);
}

async function store(db, e) {
  const day = new Date().toISOString().slice(0, 10);
  await db.batch([
    purgeClientErrors(db, day),
    db.prepare(
      `INSERT INTO client_errors (day, kind, name, message, source, line, col, stack, version, runtime)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
       WHERE (SELECT COUNT(*) FROM client_errors WHERE day = ?1) < ${MAX_DAILY_ROWS}
       ON CONFLICT DO UPDATE SET count = count + 1 WHERE count < ${MAX_COUNT}`,
    ).bind(day, e.kind, e.name, e.message, e.source, e.line, e.col, e.stack, e.version, e.runtime),
  ]);
}

export async function handleErrorReport(request, { log = console.log, db } = {}) {
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
  const origin = request.headers.get("Origin");
  if (origin && !ORIGINS.has(origin)) return new Response(null, { status: 403 });
  const declared = Number(request.headers.get("Content-Length"));
  if (declared > MAX_BODY) return new Response(null, { status: 413 });

  const text = await request.text();
  if (text.length > MAX_BODY) return new Response(null, { status: 413 });
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!data || typeof data !== "object" || typeof data.message !== "string" || !data.message) {
    return new Response(null, { status: 400 });
  }

  const entry = { type: "client_error" };
  for (const [key, max] of Object.entries(FIELDS)) entry[key] = scrub(data[key], max);
  entry.line = Number(data.line) || 0;
  entry.col = Number(data.col) || 0;
  log(JSON.stringify(entry));
  if (db) {
    try {
      await store(db, entry);
    } catch (error) {
      log(JSON.stringify({ type: "client_error_store", message: String(error?.message).slice(0, 200) }));
    }
  }
  return new Response(null, { status: 204 });
}
