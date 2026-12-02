// Serves the production build (dist/) for the Playwright suites.
//   node tests/e2e/preview-server.mjs            (PORT defaults to 4319)
// /api/* answers 503 at once: the specs mock every upstream with page.route, and anything that
// slips through must fail fast instead of waiting for a live İBB service.
import { preview } from "vite";

const port = Number(process.env.PORT || 4319);

const { httpServer } = await preview({
  preview: { host: "127.0.0.1", port, strictPort: true },
  plugins: [
    {
      name: "e2e-api-unavailable",
      configurePreviewServer({ middlewares }) {
        middlewares.use((req, res, next) => {
          if (!req.url.startsWith("/api/")) return next();
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end('{"ok":false}');
        });
      },
    },
  ],
});

console.log(`e2e preview: http://127.0.0.1:${httpServer.address().port}`);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    httpServer.closeAllConnections?.();
    httpServer.close(() => process.exit(0));
  });
}
