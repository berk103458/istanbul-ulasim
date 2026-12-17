/**
 * Veri tazeliği/kaynağı etiketi: tüm yeni varış gösterimlerinde aynı ibare.
 * Canlı: "canlı · 40 sn önce" / "canlı · 2 dk önce". Tarife: "tarifeye göre".
 */
import { t } from "../i18n/index.js";
import { esc } from "./html.js";

export function veriEtiketiMetni({ kaynak, yasSn } = {}) {
  if (kaynak !== "canli") return t("data.schedule");
  const s = Math.max(0, Math.round(Number(yasSn) || 0));
  return s < 60 ? t("data.liveAge", { s }) : t("data.liveAgeMin", { m: Math.round(s / 60) });
}

export function veriEtiketiHTML(v) {
  const canli = v?.kaynak === "canli";
  return `<span class="veri-etiket ${canli ? "veri-canli" : "veri-tarife"}">${esc(veriEtiketiMetni(v))}</span>`;
}
