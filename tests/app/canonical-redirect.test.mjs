// Eski pages.dev ana sayfası istanbululasim.org'a yönlenir; /api ve deneme adresleri etkilenmez.
import assert from "node:assert/strict";
import test from "node:test";
import { CANONICAL_ORIGIN, onRequest } from "../../functions/index.js";

const run = (url, method = "GET") => {
  let nextCalled = false;
  const context = { request: new Request(url, { method }), next: async () => { nextCalled = true; return new Response("static"); } };
  return onRequest(context).then((res) => ({ res, nextCalled }));
};

test("pages.dev ana sayfası kalıcı olarak istanbululasim.org'a yönlenir (sorgu korunur)", async () => {
  const { res, nextCalled } = await run("https://istanbul-ulasim.pages.dev/?hat=500T");
  assert.equal(CANONICAL_ORIGIN, "https://istanbululasim.org");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("Location"), "https://istanbululasim.org/?hat=500T");
  assert.equal(nextCalled, false);
});

test("yeni alan adı, deneme sürümü adresleri ve GET dışı istekler yönlenmez", async () => {
  for (const url of ["https://istanbululasim.org/", "https://abc123.istanbul-ulasim.pages.dev/"]) {
    const { res, nextCalled } = await run(url);
    assert.equal(nextCalled, true, url);
    assert.equal(await res.text(), "static");
  }
  assert.equal((await run("https://istanbul-ulasim.pages.dev/", "POST")).nextCalled, true);
});

test("www alt alanı köke kalıcı yönlenir (yinelenen içerik olmasın)", async () => {
  const { res, nextCalled } = await run("https://www.istanbululasim.org/?a=1");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("Location"), "https://istanbululasim.org/?a=1");
  assert.equal(nextCalled, false);
  assert.equal((await run("https://www.istanbululasim.org/", "POST")).nextCalled, true);
});
