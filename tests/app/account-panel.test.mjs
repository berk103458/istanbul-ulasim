import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";
import { getLang, setLang } from "../../src/i18n/index.js";

// placesPanel harita seçicisi için maplibre-gl yükler; düğüm ortamında sahte modül yeterli.
mock.module("maplibre-gl", { namedExports: { Map: class {}, Marker: class {} } });
const { accountDeleteDialogHTML, accountFormHTML } = await import("../../src/views/placesPanel.js");

test("giriş ve kayıt formunda 12 karakter kuralı alanın yanında görünür ve alana bağlıdır", (t) => {
  const lang = getLang();
  t.after(() => setLang(lang));
  setLang("tr");
  for (const register of [false, true]) {
    const html = accountFormHTML({ register, email: 'a"b@example.test' });
    assert.match(html, /<label for="account-password">Şifre<\/label>/);
    assert.match(html, /<input class="giris" id="account-password" type="password" name="password" required minlength="12" maxlength="128"[^>]*aria-describedby="account-password-rule">/);
    assert.match(html, /<p class="places-caption account-rule" id="account-password-rule">En az 12 karakter kullanın\.<\/p>/);
    assert.ok(html.indexOf('id="account-password"') < html.indexOf('id="account-password-rule"'));
    assert.match(html, new RegExp(`autocomplete="${register ? "new-password" : "current-password"}"`));
    assert.match(html, /<label for="account-email">E-posta<\/label>/);
    assert.match(html, /name="email" required maxlength="254" autocomplete="username" value="a&quot;b@example\.test"/);
    assert.match(html, new RegExp(`<button type="submit" class="btn birincil">${register ? "Kayıt ol" : "Giriş yap"}</button>`));
  }
  setLang("en");
  assert.match(accountFormHTML({ register: true }), /id="account-password-rule">Use at least 12 characters\./);
});

test("hesap silme onayı yerel dialog öğesidir ve erişilebilir adı/açıklaması vardır", (t) => {
  const lang = getLang();
  t.after(() => setLang(lang));
  setLang("tr");
  const html = accountDeleteDialogHTML();
  assert.match(html, /^<dialog class="account-dialog" aria-labelledby="accountDeleteTitle" aria-describedby="accountDeleteDesc">/);
  assert.match(html, /<h4 id="accountDeleteTitle">Hesabımı sil<\/h4>/);
  assert.match(html, /<p id="accountDeleteDesc">Hesabınız, oturumlarınız ve kayıtlı yerleriniz silinecek\. Bu işlem geri alınamaz\.<\/p>/);
  assert.match(html, /<button type="button" class="btn" data-dialog-cancel>Vazgeç<\/button>/);
  assert.match(html, /<button type="button" class="btn places-danger" data-dialog-confirm>Hesabımı sil<\/button>/);
  // Güvenli seçenek (Vazgeç) önce gelir; açılışta odak ona verilir.
  assert.ok(html.indexOf("data-dialog-cancel") < html.indexOf("data-dialog-confirm"));
  assert.doesNotMatch(html, /role="dialog"|tabindex=/);
});

test("hesap paneli sunucu çağrılarını değiştirmeden dialogu kullanır", () => {
  const source = readFileSync(new URL("../../src/views/placesPanel.js", import.meta.url), "utf8");
  assert.match(source, /dialog\.showModal\(\)/);
  assert.match(source, /saved\.removeAccount\(\)/);
  assert.match(source, /saved\.exportAccount\(\)/);
  assert.match(source, /typeof dialog\?\.showModal !== "function"/, "yerel dialog yoksa eski onay sayfasına düşer");
  const modal = readFileSync(new URL("../../src/views/stopModal.js", import.meta.url), "utf8");
  assert.match(modal, /querySelector\?\.\("dialog\[open\]"\)/, "dış modal, iç dialog açıkken Esc/Tab'ı tarayıcıya bırakır");
  assert.equal((modal.match(/if \(nativeDialogOpen\(el\)\) return;/g) || []).length, 2, "hem klavye hem odak tuzağı iç dialoga saygı duyar");
});
