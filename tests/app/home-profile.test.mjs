import assert from "node:assert/strict";
import { test } from "node:test";
import { bindHomeProfile } from "../../src/app/viewEvents.js";

test("the search-row button opens saved places and never mentions sign-in", () => {
  const button = Object.assign(new EventTarget(), { setAttribute(name, value) { this[name] = value; } });
  let opened = 0;
  bindHomeProfile(button, () => { opened++; });
  assert.equal(button["aria-label"], "Kayıtlı yerler");
  assert.equal(button.title, "Kayıtlı yerler");
  button.dispatchEvent(new Event("click"));
  assert.equal(opened, 1);
});
