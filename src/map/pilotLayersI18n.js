/**
 * İstanbul Ulaşım — Faz 6C Pilot Harita Katmanları Çift Dilli Metinler (TR / EN)
 *
 * Sözlük src/i18n/pilot.js'te; metinler tek t() üzerinden çözülür. tPilot
 * geriye uyumluluk için açık dil parametresini t()'ye ileten ince bir sarmalayıcıdır.
 */
import { getLang, t } from "../i18n/index.js";

export const PILOT_IBB_LICENSE_URL = "https://data.ibb.gov.tr/license";

export { PILOT_I18N_STRINGS } from "../i18n/pilot.js";

/**
 * Resolve active language ("tr" | "en") from an explicit override or shared i18n.
 * @param {string|null|undefined} explicitLang
 * @returns {"tr"|"en"}
 */
export function resolvePilotLang(explicitLang) {
  if (explicitLang === "en" || explicitLang === "tr") return explicitLang;
  try {
    return getLang() === "en" ? "en" : "tr";
  } catch {
    return "tr";
  }
}

/**
 * Translate a pilot UI string with `{var}` interpolation.
 * @param {string} key
 * @param {Record<string, string|number>} [vars]
 * @param {"tr"|"en"|null} [lang]
 * @returns {string}
 */
export function tPilot(key, vars = {}, lang = null) {
  return t(key, vars, resolvePilotLang(lang));
}
