import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { digest, hashPassword, onRequest, verifyPassword } from "../../functions/api/[[accountPath]].js";

const migration = readFileSync(new URL("../../migrations/0001_accounts.sql", import.meta.url), "utf8");

function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec(migration);
  const DB = {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      return { bind: (...args) => ({
        first: async () => stmt.get(...args) || null,
        run: async () => stmt.run(...args),
        execute() {
          const results = stmt.columns().length ? stmt.all(...args) : [];
          const changes = !stmt.columns().length ? stmt.run(...args).changes : 0;
          return { results, meta: { changes } };
        },
      }) };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const result = statements.map((stmt) => stmt.execute());
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  const api = (path, { method = "GET", body, token, origin, ip = "192.0.2.1" } = {}) => {
    const headers = { "CF-Connecting-IP": ip };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (origin) headers.Origin = origin;
    if (body) headers["Content-Type"] = "application/json";
    return onRequest({ request: new Request(`https://istanbul-ulasim.pages.dev/api${path}`, {
      method, headers, body: body && JSON.stringify(body),
    }), env: { DB, ACCOUNTS_WRITABLE: "1" }, next: () => new Response(null, { status: 404 }) });
  };
  return { api, sqlite };
}

const credential = () => ({ email: `${randomUUID()}@example.test`, password: randomUUID() });
async function createUser(api, body = credential()) {
  const registered = await api("/auth/register", { method: "POST", body });
  assert.equal(registered.status, 202);
  const login = await api("/auth/login", { method: "POST", body });
  assert.equal(login.status, 200);
  return login.json();
}

test("PBKDF2-SHA256 stores a different salt for each password hash", async () => {
  const { password } = credential();
  const a = await hashPassword(password);
  const b = await hashPassword(password);
  assert.match(a, /^pbkdf2-sha256\$100000\$[\da-f]{32}\$[\da-f]{64}$/);
  assert.notEqual(a.split("$")[2], b.split("$")[2]);
  assert.equal(await verifyPassword(password, a), true);
  assert.equal(await verifyPassword(credential().password, b), false);
  assert.equal(await verifyPassword(password, null), false);
});

test("auth accepts duplicate registration without disclosure and excludes raw tokens from D1", async (t) => {
  const { api, sqlite } = fixture(t);
  const body = credential();
  const { token, user } = await createUser(api, body);
  const duplicate = await api("/auth/register", { method: "POST", body: { ...body, password: randomUUID() } });
  assert.equal(duplicate.status, 202);
  assert.deepEqual(await duplicate.json(), { accepted: true });
  assert.equal(sqlite.prepare("SELECT token_hash FROM sessions").get().token_hash, await digest(token));
  assert.deepEqual((await (await api("/account", { token })).json()).user, user);
  for (const wrong of [{ ...body, password: randomUUID() }, credential()]) {
    const response = await api("/auth/login", { method: "POST", body: wrong });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: "credentials" });
  }
  assert.equal((await api("/auth/logout", { method: "POST", token })).status, 204);
  assert.equal((await api("/account", { token })).status, 401);
  const second = await api("/auth/login", { method: "POST", body }).then((r) => r.json());
  sqlite.exec("UPDATE sessions SET expires_at = 0");
  assert.equal((await api("/account", { token: second.token })).status, 401);
});

test("rate limit counts both auth endpoints per email and IP", async (t) => {
  const { api, sqlite } = fixture(t);
  const body = credential();
  for (let i = 0; i < 8; i++) {
    const response = await api("/auth/login", { method: "POST", ip: `192.0.2.${i}`, body });
    assert.equal(response.status, 401);
  }
  const limit = await api("/auth/register", { method: "POST", ip: "192.0.2.10", body });
  assert.equal(limit.status, 429);
  assert.ok(Number(limit.headers.get("Retry-After")) > 0);
  sqlite.exec("UPDATE auth_limits SET hits = 30");
  assert.equal((await api("/auth/register", { method: "POST", ip: "192.0.2.10", body: credential() })).status, 429);
});

test("account APIs reject unauthorized reads and cross-origin writes and allow Capacitor preflight", async (t) => {
  const { api } = fixture(t);
  for (const path of ["/account", "/account/export", "/places"]) assert.equal((await api(path)).status, 401);
  assert.equal((await api("/places", { method: "PUT", origin: "https://elsewhere.example" })).status, 403);
  for (const origin of ["https://istanbululasim.org", "https://www.istanbululasim.org", "https://istanbul-ulasim.pages.dev", "capacitor://localhost", "https://localhost"]) {
    const response = await api("/places", { method: "OPTIONS", origin });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
    assert.match(response.headers.get("Access-Control-Allow-Headers"), /Authorization/);
  }
});

test("place replacements stay within the authenticated account, reject stale versions and cascade on deletion", async (t) => {
  const { api, sqlite } = fixture(t);
  const a = await createUser(api);
  const b = await createUser(api);
  const place = { id: "ev", type: "ev", name: "Ev", address: "Örnek Cadde 9", lat: 41.01, lng: 29.02, icon: "home", sort: 0 };
  assert.equal((await api("/places", { method: "PUT", token: a.token, body: { version: 0, places: [{ ...place, lat: 92 }] } })).status, 400);
  assert.equal((await api("/places", { method: "PUT", token: a.token, body: { version: 0, places: [place] } })).status, 200);
  assert.deepEqual(await (await api("/places", { token: b.token })).json(), { version: 0, places: [] });
  assert.equal((await api("/places", { method: "PUT", token: b.token, body: { version: 0, places: [{ ...place, user_id: a.user.id, address: "Diğer Adres" }] } })).status, 200);
  assert.equal((await api("/places", { method: "PUT", token: a.token, body: { version: 0, places: [] } })).status, 409);
  const exported = await (await api("/account/export", { token: a.token })).json();
  assert.deepEqual(exported.user, a.user);
  assert.equal(exported.places[0].address, place.address);
  assert.equal(Object.hasOwn(exported.user, "password_hash"), false);
  assert.equal((await api("/account", { method: "DELETE", token: a.token })).status, 204);
  assert.equal((await api("/places", { token: a.token })).status, 401);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM places WHERE user_id = ?").get(a.user.id).count, 0);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?").get(a.user.id).count, 0);
  assert.equal((await (await api("/places", { token: b.token })).json()).places[0].address, "Diğer Adres");
});

test("retired account writes answer 410 in production", async () => {
  for (const [path, method] of [["/api/auth/register", "POST"], ["/api/auth/login", "POST"], ["/api/places", "PUT"]]) {
    const res = await onRequest({
      request: new Request(`https://istanbululasim.org${path}`, { method, body: "{}", headers: { "Content-Type": "application/json" } }),
      env: {},
      next: () => new Response(null, { status: 404 }),
    });
    assert.equal(res.status, 410, path);
  }
});
