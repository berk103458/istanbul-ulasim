import assert from "node:assert/strict";
import test from "node:test";
import { button, iconButton, lineBadge, statusPill, chip, card, listRow, sectionHeader, emptyState, errorState, skeleton } from "../../src/ui/components/index.js";

const XSS = `"><img src=x onerror=alert(1)>`;
const s = String;

test("emptyState keeps the existing .bos markup; errorState is announced as an alert", () => {
  assert.equal(s(emptyState({ message: "Sonuç yok" })), `<div class="bos">Sonuç yok</div>`);
  assert.equal(s(errorState({ message: "Hata" })), `<div class="bos bos-hata" role="alert">Hata</div>`);
  const withActions = s(emptyState({ message: "Boş", actions: [button({ label: "Düzenle", size: "kucuk", attrs: { "data-x": "1" } })] }));
  assert.equal(withActions, `<div class="bos"><div>Boş</div><div class="bos-eylemler"><button type="button" class="btn kucuk" data-x="1">Düzenle</button></div></div>`);
});

test("skeleton renders the requested number of placeholder cards and rows", () => {
  assert.equal(s(skeleton({ cards: 2, rows: 1 })), `<div class="skeleton skeleton-kart"></div><div class="skeleton skeleton-kart"></div><div class="skeleton skeleton-satir"></div>`);
});

test("components escape every text and attribute value", () => {
  for (const out of [
    emptyState({ message: XSS }),
    errorState({ message: XSS }),
    button({ label: XSS, attrs: { "data-x": XSS } }),
    iconButton({ icon: "", label: XSS }),
    lineBadge({ code: XSS, color: XSS }),
    statusPill({ kind: "canli", text: XSS }),
    chip({ label: XSS, attrs: { "data-k": XSS } }),
    card({ body: XSS }),
    listRow({ title: XSS, meta: XSS, attrs: { "data-id": XSS } }),
    sectionHeader({ title: XSS }),
  ]) {
    assert.doesNotMatch(s(out), /<img/);
    assert.doesNotMatch(s(out), /"><img/);
  }
});

test("lineBadge, statusPill and chip map onto existing classes", () => {
  assert.equal(s(lineBadge({ code: "M4", color: "#ffd000" })), `<span class="rozet" style="--line-color:#ffd000;--line-ink:#111827">M4</span>`);
  assert.equal(s(statusPill({ kind: "tarife", text: "Tarife" })), `<span class="durum-rozet tarife">Tarife</span>`);
  assert.equal(s(chip({ label: "Tümü", active: true })), `<button type="button" class="cip aktif" aria-pressed="true">Tümü</button>`);
  assert.match(s(listRow({ title: "Köyiçi" })), /^<button type="button" class="kart satir tik">/);
  assert.equal(s(sectionHeader({ title: "Hatlar", level: 3 })), `<div class="baslik-satir"><h3>Hatlar</h3></div>`);
});

test("attribute names are sanitised and boolean attributes are supported", () => {
  assert.equal(s(button({ label: "x", attrs: { "data-a b": "1", disabled: true, hidden: false } })), `<button type="button" class="btn" data-ab="1" disabled>x</button>`);
});
