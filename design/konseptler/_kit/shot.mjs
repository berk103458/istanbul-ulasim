// Yerel HTML/SVG dosyasının ekran görüntüsü: node shot.mjs <girdi> <çıktı.png> <genişlik> <yükseklik>
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const [, , input, output, w, h] = process.argv;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +w, height: +h } });
if (input.endsWith(".svg")) await p.setContent(`<body style="margin:0">${readFileSync(input, "utf8")}</body>`);
else await p.goto(pathToFileURL(input).href);
await p.waitForTimeout(500);
await p.screenshot({ path: output, animations: "disabled", timeout: 60000 });
await b.close();
