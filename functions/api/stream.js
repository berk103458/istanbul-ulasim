export async function onRequest() {
  return new Response(
    JSON.stringify({ error: "Live SSE stream is unavailable on Pages; client falls back to polling" }),
    {
      status: 404,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }
  );
}
