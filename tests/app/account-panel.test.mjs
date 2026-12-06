import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";

// placesPanel harita seçicisi için maplibre-gl yükler; düğüm ortamında sahte modül yeterli.
mock.module("maplibre-gl", { namedExports: { Map: class {}, Marker: class {} } });
const panel = await import("../../src/views/placesPanel.js");

test("kayıtlı yerler paneli giriş/kayıt formu ya da hesap işlemi içermez", () => {
  assert.equal("accountFormHTML" in panel, false);
  assert.equal("accountDeleteDialogHTML" in panel, false);
  const source = readFileSync(new URL("../../src/views/placesPanel.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /saved\.(login|register|logout|removeAccount|exportAccount)\(/);
  assert.doesNotMatch(source, /type="password"/);
  const index = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(index, /Giriş \/ Kayıt/);
});

test("iç dialog açıkken dış modal Esc/Tab'ı tarayıcıya bırakır", () => {
  const modal = readFileSync(new URL("../../src/views/stopModal.js", import.meta.url), "utf8");
  assert.match(modal, /querySelector\?\.\("dialog\[open\]"\)/);
  assert.equal((modal.match(/if \(nativeDialogOpen\(el\)\) return;/g) || []).length, 2);
});
