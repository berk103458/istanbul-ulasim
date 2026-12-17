// GET /api/health (Pages): istemcinin yoklaması (src/engines/dataProvider.js, googleMapsService.js)
// her açılışta 404 alıp konsola hata düşürüyordu. Pages'te SSE akışı ve /api/fleet yok: backend:false
// istemciye "yalnız /api/proxy var" der. Node sunucusu (server/localServer.js) kendi sağlık yanıtını verir.
export function onRequest({ request }) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  return Response.json(
    { ok: true, service: "istanbul-ulasim-pages", backend: false, googleMapsConfigured: false },
    { headers: { "Cache-Control": "no-store" } },
  );
}
