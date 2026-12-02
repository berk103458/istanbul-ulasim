/**
 * Favori yedeği (JSON dışa/içe aktarma) yardımcıları — ayarlar panelinde kullanılır.
 */
import { favoriteFoldersFor } from "../core/favorites.js";
import { Bridge } from "../core/bridge.js";
import { t } from "../i18n/index.js";

export function backupErrorMessage(err) {
  const code = err?.code;
  if (code === "invalid-json") return t("settings.backupErrInvalidJson");
  if (code === "unsupported-version") return t("settings.backupErrUnsupportedVersion");
  if (code === "invalid-data") return t("settings.backupErrInvalidData");
  if (code === "storage-failed") return t("settings.backupErrStorage");
  return t("settings.backupErrRead");
}

export function backupCounts(state) {
  const folders = favoriteFoldersFor(state);
  return {
    lines: Array.isArray(state?.favoriler) ? state.favoriler.length : 0,
    stops: Array.isArray(state?.favoriDuraklar) ? state.favoriDuraklar.length : 0,
    folders: folders.length,
  };
}

export function formatBackupFilename() {
  const now = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  return `istanbul-ulasim-favoriler-${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}.json`;
}

export async function saveJsonBackupFile(filename, content) {
  return Bridge.saveFile({
    filename,
    content,
    mimeType: "application/json;charset=utf-8",
  });
}

export async function readFileText(file) {
  if (!file) return null;
  if (typeof file.text === "function") return file.text();
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("read-failed"));
      reader.readAsText(file);
    });
  }
  throw new Error("read-failed");
}
