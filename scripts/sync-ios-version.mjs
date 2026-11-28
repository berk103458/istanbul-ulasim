import { writeFileSync } from "node:fs";
import appPackage from "../package.json" with { type: "json" };

if (process.env.CAPACITOR_PLATFORM_NAME === "ios") {
  const { version, appBuild } = appPackage;
  const appVersion = version.replace(/^(\d+\.\d+)\.0$/, "$1");
  writeFileSync(new URL("../ios/App/Version.xcconfig", import.meta.url),
    `// Generated from package.json by Capacitor sync.\nMARKETING_VERSION = ${appVersion}\nCURRENT_PROJECT_VERSION = ${appBuild}\n`);
}
