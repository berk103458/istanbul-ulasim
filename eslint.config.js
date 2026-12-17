// ESLint flat config: eslint:recommended + per-directory globals. Formatting is Prettier's job
// (`npm run format`); this file only reports correctness problems.
import js from "@eslint/js";
import globals from "globals";

export default [
  {
    ignores: [
      ".agents/**",
      ".claude/**",
      "dist/**",
      "android/**",
      "ios/**",
      "design/**",
      "docs/**",
      "public/data/**",
      "playwright-report/**",
      "test-results/**",
      ".claude/**",
      ".wrangler/**",
    ],
  },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
    },
    rules: {
      "no-unused-vars": ["warn", { args: "after-used", argsIgnorePattern: "^_", caughtErrors: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
  {
    // Application code runs in the browser, in Capacitor web views and (the engines) in Node tests.
    files: ["src/**/*.js"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.worker, __APP_VERSION__: "readonly", __TR_PROXY_BASE__: "readonly", Capacitor: "readonly" },
    },
  },
  {
    files: ["public/sw.js"],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    // Cloudflare Pages Functions / Worker and the shared proxy core.
    files: ["functions/**/*.js", "worker.js", "cron/**/*.js", "shared/**/*.js"],
    languageOptions: { globals: { ...globals.serviceworker, ...globals.node } },
  },
  {
    files: ["server/**/*.js", "scripts/**/*.{js,mjs}", "tests/**/*.{js,mjs}", "*.config.{js,mjs}"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Browser tests pass callbacks to page.evaluate(), which run in the page; the app tests
    // install DOM stubs on globalThis.
    files: ["tests/browser/**/*.mjs", "tests/e2e/**/*.mjs", "tests/smoke/**/*.mjs", "tests/app/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];
