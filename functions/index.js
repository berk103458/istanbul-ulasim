// Ana sayfa (/) için: eski Cloudflare Pages adresinden gelen ziyaretçileri istanbululasim.org'a
// yönlendirir. Yalnız "/" yolunda çalışır (statik dosyalar ve /api/* etkilenmez, ücretsiz
// fonksiyon kotası harcanmaz). Kurulu uygulamaların kullandığı pages.dev /api/* uçları çalışmaya
// devam eder. Deneme sürümü adresleri (<hash>.istanbul-ulasim.pages.dev) yönlendirilmez.
export const CANONICAL_ORIGIN = "https://istanbululasim.org";
const LEGACY_HOST = "istanbul-ulasim.pages.dev";
const WWW_HOST = "www.istanbululasim.org";

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  // www.istanbululasim.org aynı içeriği ikinci bir adreste sunuyordu (yinelenen içerik): köke yönlenir.
  if (url.hostname === WWW_HOST && (request.method === "GET" || request.method === "HEAD")) {
    return Response.redirect(`${CANONICAL_ORIGIN}/${url.search}`, 301);
  }
  if (url.hostname === LEGACY_HOST && (request.method === "GET" || request.method === "HEAD")) {
    return Response.redirect(`${CANONICAL_ORIGIN}/${url.search}`, 301);
  }
  return context.next();
}
