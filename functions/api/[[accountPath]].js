import { normalizePlaces } from "../../shared/placeFields.js";

const encoder = new TextEncoder();
const ITERATIONS = 100_000;
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const WINDOW_SECONDS = 15 * 60;
const ORIGINS = new Set([
  "https://istanbululasim.org",
  "https://www.istanbululasim.org",
  "https://istanbul-ulasim.pages.dev",
  "capacitor://localhost",
  "https://localhost",
]);
const METHODS = {
  "/api/auth/register": ["POST"], "/api/auth/login": ["POST"], "/api/auth/logout": ["POST"],
  "/api/account": ["GET", "DELETE"], "/api/account/export": ["GET"], "/api/places": ["GET", "PUT"],
};

const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
const randomHex = (length) => hex(crypto.getRandomValues(new Uint8Array(length)));
export const digest = async (value) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));

async function derive(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", iterations: ITERATIONS,
    salt: Uint8Array.from(salt.match(/../g), (byte) => parseInt(byte, 16)) }, key, 256));
}

export async function hashPassword(password) {
  const salt = randomHex(16);
  return `pbkdf2-sha256$${ITERATIONS}$${salt}$${await derive(password, salt)}`;
}

export async function verifyPassword(password, stored) {
  const [, , salt = "0".repeat(32), expected = "0".repeat(64)] = (stored || "").split("$");
  const actual = await derive(password, salt);
  let difference = 0;
  for (let i = 0; i < actual.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return Boolean(stored) && difference === 0;
}

function credentials(body) {
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = body?.password;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" || password.length < 12 || password.length > 128) return null;
  return { email, password };
}

async function readJson(request, maxBytes) {
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json" || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      bytes += value.length;
      if (bytes > maxBytes) return null;
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function throttle(db, request, email, now) {
  const window = Math.floor(now / WINDOW_SECONDS);
  const [ipKey, emailKey] = await Promise.all([
    digest(`ip:${request.headers.get("CF-Connecting-IP") || "local"}`), digest(`email:${email}`),
  ]);
  const bump = (key) => db.prepare(`INSERT INTO auth_limits (key, window, hits) VALUES (?, ?, 1)
    ON CONFLICT (key, window) DO UPDATE SET hits = min(hits + 1, 31) RETURNING hits`).bind(key, window);
  const [, ip, address] = await db.batch([
    db.prepare("DELETE FROM auth_limits WHERE window < ?").bind(window), bump(ipKey), bump(emailKey),
  ]);
  return ip.results[0].hits > 30 || address.results[0].hits > 8;
}

async function userFor(db, request, now) {
  const match = /^Bearer ([\da-f]{64})$/i.exec(request.headers.get("Authorization") || "");
  if (!match) return null;
  const hash = await digest(match[1]);
  const user = await db.prepare(`SELECT u.id, u.email, u.created_at FROM users u JOIN sessions s ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).bind(hash, now).first();
  return user && { user, hash };
}

async function readPlaces(db, id) {
  const [version, places] = await db.batch([
    db.prepare("SELECT places_version FROM users WHERE id = ?").bind(id),
    db.prepare("SELECT id, type, name, address, lat, lng, icon, sort, updated_at FROM places WHERE user_id = ? ORDER BY sort").bind(id),
  ]);
  return { version: version.results[0]?.places_version, places: places.results };
}

async function writePlaces(db, id, version, places) {
  const guard = "EXISTS (SELECT 1 FROM users WHERE id = ? AND places_version = ?)";
  const statements = [db.prepare(`DELETE FROM places WHERE user_id = ? AND ${guard}`).bind(id, id, version)];
  // Stay below D1's bound-parameter limit even for an entire list replacement.
  for (let offset = 0; offset < places.length; offset += 10) {
    const group = places.slice(offset, offset + 10);
    const values = group.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
    statements.push(db.prepare(`WITH incoming(id, user_id, type, name, address, lat, lng, icon, sort) AS (VALUES ${values})
      INSERT INTO places (id, user_id, type, name, address, lat, lng, icon, sort) SELECT * FROM incoming WHERE ${guard}`)
      .bind(...group.flatMap((p) => [p.id, id, p.type, p.name, p.address, p.lat, p.lng, p.icon, p.sort]), id, version));
  }
  statements.push(db.prepare("UPDATE users SET places_version = places_version + 1 WHERE id = ? AND places_version = ?").bind(id, version));
  return (await db.batch(statements)).at(-1).meta.changes > 0;
}

export async function onRequest({ request, env, next }) {
  const { pathname, origin: site } = new URL(request.url);
  const methods = Object.hasOwn(METHODS, pathname) && METHODS[pathname];
  if (!methods) return next();
  const { method } = request;
  const origin = request.headers.get("Origin");
  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
  const reply = (body, status = 200) => body === null ? new Response(null, { status, headers }) : Response.json(body, { status, headers });
  if (origin && origin !== site && !ORIGINS.has(origin)) return reply({ error: "forbidden" }, 403);
  if (origin) headers.set("Access-Control-Allow-Origin", origin);
  if (method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", methods.join(", "));
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    return reply(null, 204);
  }
  if (!methods.includes(method)) {
    headers.set("Allow", methods.join(", "));
    return reply({ error: "method" }, 405);
  }

  // Hesap sistemi kaldırıldı (#41). İstemci yalnız tek seferlik taşıma için GET /api/places ve çıkış
  // çağırıyor; yeni kayıt, giriş ve yazma kapalı (kötüye kullanım ve D1/CPU maliyeti).
  const retired = pathname === "/api/auth/register" || pathname === "/api/auth/login" || (pathname === "/api/places" && method === "PUT");
  if (retired && env.ACCOUNTS_WRITABLE !== "1") return reply({ error: "gone" }, 410);

  const db = env.DB;
  const now = Math.floor(Date.now() / 1000);
  try {
    if (pathname === "/api/auth/register" || pathname === "/api/auth/login") {
      const input = credentials(await readJson(request, 4096));
      if (!input) return reply({ error: "input" }, 400);
      const { email, password } = input;
      if (await throttle(db, request, email, now)) {
        headers.set("Retry-After", String(WINDOW_SECONDS - now % WINDOW_SECONDS));
        return reply({ error: "rate" }, 429);
      }
      if (pathname === "/api/auth/register") {
        await db.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING")
          .bind(crypto.randomUUID(), email, await hashPassword(password)).run();
        return reply({ accepted: true }, 202);
      }
      const user = await db.prepare("SELECT id, email, password_hash, created_at FROM users WHERE email = ?").bind(email).first();
      if (!(await verifyPassword(password, user?.password_hash))) return reply({ error: "credentials" }, 401);
      const token = randomHex(32);
      await db.batch([
        db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
        db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
          .bind(await digest(token), user.id, now + SESSION_SECONDS),
      ]);
      const { id, created_at } = user;
      return reply({ token, user: { id, email, created_at } });
    }

    const auth = await userFor(db, request, now);
    if (!auth) return reply({ error: "unauthorized" }, 401);
    const { user, hash } = auth;
    if (pathname === "/api/auth/logout") {
      await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(hash).run();
      return reply(null, 204);
    }
    if (pathname === "/api/account") {
      if (method === "GET") return reply({ user });
      await db.batch([
        db.prepare("DELETE FROM users WHERE id = ?").bind(user.id),
        db.prepare("DELETE FROM auth_limits WHERE key = ?").bind(await digest(`email:${user.email}`)),
      ]);
      return reply(null, 204);
    }
    if (pathname === "/api/account/export") return reply({ user, places: (await readPlaces(db, user.id)).places });
    if (method === "GET") return reply(await readPlaces(db, user.id));

    const input = await readJson(request, 96 * 1024);
    const places = normalizePlaces(input?.places);
    if (!places || !Number.isSafeInteger(input?.version) || input.version < 0) return reply({ error: "input" }, 400);
    if (!(await writePlaces(db, user.id, input.version, places))) return reply({ error: "conflict" }, 409);
    return reply({ version: input.version + 1, places });
  } catch (error) {
    console.error("Account request failed", error.name);
    return reply({ error: "unavailable" }, 503);
  }
}
