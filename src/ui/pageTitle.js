import { t } from "../i18n/index.js";

/**
 * Sayfanın tek h1'i (#sayfaBaslik, görsel olarak gizli). Yakınımda'da konum adı,
 * diğer sayfalarda panel başlığı. Rota sonucunda başlık bandının görünür h1'i
 * kullanıldığı için gizlenir.
 */
export function syncPageTitle(page) {
  if (typeof document === "undefined") return;
  const h1 = document.querySelector("#sayfaBaslik");
  if (!h1) return;
  h1.hidden = page.tur === "rdetay";
  const source = page.tur === "yakin"
    ? document.querySelector("#homePlace")
    : document.querySelector("#icerik .baslik-satir h2");
  const title = source?.textContent?.trim();
  const text = title && title !== t("app.title") ? `${title} · ${t("app.title")}` : t("app.title");
  if (h1.textContent !== text) h1.textContent = text;
}

