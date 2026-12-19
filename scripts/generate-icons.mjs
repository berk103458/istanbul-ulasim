import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const iconsDir = path.join(root, "public", "icons");
const markSvg = fs.readFileSync(path.join(root, "assets-src", "icon-mark.svg"), "utf8");
const markInner = markSvg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");

/** Simge tek kaynaktan çizilir: assets-src/icon-mark.svg (B hattı + Boğaz dalgası). `olcek`: işaretin tuvale oranı. */
function iconSvg(olcek, zemin) {
  const kay = (1024 * (1 - olcek)) / 2;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
      <defs><linearGradient id="zemin" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#0a2a86"/><stop offset="0.55" stop-color="#1246cf"/><stop offset="1" stop-color="#1766ff"/>
      </linearGradient></defs>
      ${zemin ? '<rect width="1024" height="1024" fill="url(#zemin)"/>' : ""}
      <g transform="translate(${kay} ${kay}) scale(${olcek})">${markInner}</g>
    </svg>`
  );
}

const masterPath = path.join(root, "assets-src", "icon-master.png");
await sharp(iconSvg(0.92, true)).flatten({ background: "#1246cf" }).removeAlpha().png({ compressionLevel: 9 }).toFile(masterPath);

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
    .flatten({ background: "#1246cf" })
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, name));
  console.log("Generated", name, `${size}x${size}`);
}

// Maskelenebilir 512x512: zemin kenara kadar dolu, işaret güvenli dairenin içinde
async function generateMaskableIcon() {
  const size = 512;
  await sharp(iconSvg(0.7, true))
    .resize(size, size)
    .flatten({ background: "#1246cf" })
    .removeAlpha()
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, "icon-maskable-512.png"));

  console.log("Generated icon-maskable-512.png 512x512");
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

// Android (klasik + uyarlanabilir ön plan) ve iOS simgeleri
async function generateNativeIcons() {
  const res = path.join(root, "android", "app", "src", "main", "res");
  const onPlan = iconSvg(0.62, false); // 108dp tuvalde 66dp güvenli dairenin içinde kalır
  for (const [klasor, kat] of [["mdpi", 1], ["hdpi", 1.5], ["xhdpi", 2], ["xxhdpi", 3], ["xxxhdpi", 4]]) {
    const dir = path.join(res, `mipmap-${klasor}`);
    const s = 48 * kat;
    for (const [ad, r] of [["ic_launcher.png", 0.225], ["ic_launcher_round.png", 0.5]]) {
      const maske = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><rect width="${s}" height="${s}" rx="${s * r}" fill="#fff"/></svg>`);
      await sharp(iconSvg(r === 0.5 ? 0.74 : 0.92, true)).resize(s, s).composite([{ input: maske, blend: "dest-in" }]).png({ compressionLevel: 9 }).toFile(path.join(dir, ad));
    }
    await sharp(onPlan).resize(108 * kat, 108 * kat).png({ compressionLevel: 9 }).toFile(path.join(dir, "ic_launcher_foreground.png"));
  }
  await sharp(masterPath).removeAlpha().png({ compressionLevel: 9 })
    .toFile(path.join(root, "ios", "App", "App", "Assets.xcassets", "AppIcon.appiconset", "AppIcon-512@2x.png"));
  console.log("Generated Android + iOS icons");
}

await generateNativeIcons();
await generateMaskableIcon();
await generateSplashImages();
