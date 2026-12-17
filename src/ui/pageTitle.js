import { t } from "../i18n/index.js";

/**
 * Sayfanın tek h1'i (#sayfaBaslik, görsel olarak gizli). Ana sayfada (Yakınımda) index.html'deki
 * site başlığı kalır (arama motoru da bunu okur); diğer sayfalarda panel başlığı. Rota sonucunda
 * başlık bandının görünür h1'i kullanıldığı için gizlenir.
 */
export function syncPageTitle(page) {
  if (typeof document === "undefined") return;
  const h1 = document.querySelector("#sayfaBaslik");
  if (!h1) return;
  h1.hidden = page.tur === "rdetay";
  let text = t("app.h1");
  if (page.tur !== "yakin") {
    const title = document.querySelector("#icerik .baslik-satir h2")?.textContent?.trim();
    text = title && title !== t("app.title") ? `${title} · ${t("app.title")}` : t("app.title");
  }
  if (h1.textContent !== text) h1.textContent = text;
}

