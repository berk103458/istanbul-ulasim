import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const iconsDir = path.join(root, "public", "icons");
const assetsMaster = path.join(root, "assets-src", "icon-master.png");
const masterPath = fs.existsSync(assetsMaster) ? assetsMaster : path.join(iconsDir, "icon-master.png");

if (!fs.existsSync(masterPath)) {
  console.error("Missing icon-master.png at", masterPath);
  process.exit(1);
}

fs.mkdirSync(iconsDir, { recursive: true });

// Standard & iOS/iPadOS touch icons (opaque PNGs)
const STANDARD_TARGETS = [
  ["icon-192.png", 192],
  ["icon-512.png", 512],
  ["apple-touch-icon.png", 180],
  ["apple-touch-icon-167.png", 167],
  ["apple-touch-icon-152.png", 152],
  ["favicon.png", 64],
];

// Theme A palette from src/styles/tokens.css
const THEME_A_SPLASH = {
  light: {
    bg: "#fcfdfd",
    surface: "#ffffff",
    tint: "#eaf0ff",
    border: "#dce4ea",
    accent: "#2456ca",
    shadow: "rgba(24, 44, 69, 0.14)",
  },
  dark: {
    bg: "#111b27",
    surface: "#1c2837",
    tint: "#243246",
    border: "#334359",
    accent: "#9ebaff",
    shadow: "rgba(0, 0, 0, 0.42)",
  },
};

// Modern iPhone portrait launch screen dimensions (@3x)
const IPHONE_SPLASH_SPECS = [
  { deviceWidth: 375, deviceHeight: 812, scale: 3 },
  { deviceWidth: 390, deviceHeight: 844, scale: 3 },
  { deviceWidth: 393, deviceHeight: 852, scale: 3 },
  { deviceWidth: 402, deviceHeight: 874, scale: 3 },
  { deviceWidth: 430, deviceHeight: 932, scale: 3 },
  { deviceWidth: 440, deviceHeight: 956, scale: 3 },
];

for (const [name, size] of STANDARD_TARGETS) {
  await sharp(masterPath)
    .resize(size, size, { fit: "cover" })
    .flatten({ background: "#082878" })
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, name));
  console.log("Generated", name, `${size}x${size}`);
}

// Maskable 512x512 icon with >= 20% total safe-area padding (inner icon ~78% = 400px, 56px margin per side)
async function generateMaskableIcon() {
  const size = 512;
  const innerSize = 400; // ~78.1% -> 21.9% total padding (>= 20% safe zone)
  const offset = Math.round((size - innerSize) / 2);
  const cornerRadius = Math.round(innerSize * 0.22);

  const maskSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${innerSize}" height="${innerSize}">
      <rect x="0" y="0" width="${innerSize}" height="${innerSize}" rx="${cornerRadius}" ry="${cornerRadius}" fill="#ffffff"/>
    </svg>`
  );

  const innerIcon = await sharp(masterPath)
    .resize(innerSize, innerSize, { fit: "cover" })
    .ensureAlpha()
    .composite([{ input: maskSvg, blend: "dest-in" }])
    .png()
    .toBuffer();

  const bgSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <defs>
        <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#041c64"/>
          <stop offset="52%" stop-color="#082e8f"/>
          <stop offset="100%" stop-color="#0c48df"/>
        </linearGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#g)"/>
    </svg>`
  );

  await sharp(bgSvg)
    .composite([{ input: innerIcon, left: offset, top: offset }])
    .flatten({ background: "#082878" })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, "icon-maskable-512.png"));

  console.log("Generated icon-maskable-512.png 512x512 (22% safe-area padding)");
}

// Theme A iPhone splash screens (light + dark)
async function generateSplashImages() {
  for (const { deviceWidth, deviceHeight, scale } of IPHONE_SPLASH_SPECS) {
    const width = deviceWidth * scale;
    const height = deviceHeight * scale;
    const iconSize = Math.round(width * 0.26);
    const iconRadius = Math.round(iconSize * 0.225);
    const iconLeft = Math.round((width - iconSize) / 2);
    const iconTop = Math.round((height - iconSize) / 2 - height * 0.02);

    const roundedMask = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${iconSize}" height="${iconSize}">
        <rect x="0" y="0" width="${iconSize}" height="${iconSize}" rx="${iconRadius}" ry="${iconRadius}" fill="#ffffff"/>
      </svg>`
    );

    const roundedIcon = await sharp(masterPath)
      .resize(iconSize, iconSize, { fit: "cover" })
      .ensureAlpha()
      .composite([{ input: roundedMask, blend: "dest-in" }])
      .png()
      .toBuffer();

    for (const [mode, palette] of Object.entries(THEME_A_SPLASH)) {
      const cardPad = Math.round(iconSize * 0.14);
      const cardSize = iconSize + cardPad * 2;
      const cardRadius = Math.round(cardSize * 0.26);
      const cardX = Math.round((width - cardSize) / 2);
      const cardY = iconTop - cardPad;
      const pillW = Math.round(width * 0.14);
      const pillH = Math.max(8, Math.round(scale * 3));
      const pillX = Math.round((width - pillW) / 2);
      const pillY = cardY + cardSize + Math.round(height * 0.032);
      const haloR = Math.round(width * 0.34);
      const haloCx = Math.round(width / 2);
      const haloCy = iconTop + Math.round(iconSize / 2);

      const canvasSvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
          <defs>
            <radialGradient id="halo" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="${palette.tint}" stop-opacity="0.95"/>
              <stop offset="100%" stop-color="${palette.bg}" stop-opacity="0"/>
            </radialGradient>
            <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="${Math.round(scale * 6)}" stdDeviation="${Math.round(scale * 10)}" flood-color="${palette.shadow}"/>
            </filter>
          </defs>
          <rect width="${width}" height="${height}" fill="${palette.bg}"/>
          <circle cx="${haloCx}" cy="${haloCy}" r="${haloR}" fill="url(#halo)"/>
          <rect x="${cardX}" y="${cardY}" width="${cardSize}" height="${cardSize}" rx="${cardRadius}" ry="${cardRadius}"
                fill="${palette.surface}" stroke="${palette.border}" stroke-width="${Math.max(2, scale)}" filter="url(#shadow)"/>
          <rect x="${pillX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="${Math.round(pillH / 2)}" fill="${palette.accent}" opacity="0.28"/>
        </svg>`
      );

      const fileName = `splash-${width}x${height}-${mode}.png`;
      await sharp(canvasSvg)
        .composite([{ input: roundedIcon, left: iconLeft, top: iconTop }])
        .flatten({ background: palette.bg })
        .png({ compressionLevel: 9, palette: true })
        .toFile(path.join(iconsDir, fileName));

      console.log("Generated", fileName, `${width}x${height}`);
    }
  }
}

await generateMaskableIcon();
await generateSplashImages();
