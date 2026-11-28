import { KV } from "../core/storage.js";
import { selectAppearance } from "../state/store.js";

export function createAppearance(store, { root, systemDark, onChange }) {
  let previousMode;
  let previousTheme;

  function refresh() {
    const state = store.get();
    const theme = state.appearance.theme;
    const colorMode = state.theme === "system" ? (systemDark.matches ? "dark" : "light") : state.theme;
    if (previousTheme === theme && previousMode === colorMode) return;
    const modeChanged = previousMode !== colorMode;
    previousTheme = theme;
    previousMode = colorMode;
    root.dataset.theme = theme;
    root.dataset.colorMode = colorMode;
    onChange({ theme, colorMode, modeChanged });
  }

  store.subscribe(refresh);
  systemDark.addEventListener("change", refresh);

  return {
    needsWelcome: () => !store.get().appearance.onboarded,
    select: (theme) => selectAppearance(store, theme),
    setColorMode(mode) {
      if (!["light", "dark", "system"].includes(mode)) return;
      store.set({ theme: mode });
      return KV.set("theme", mode);
    },
  };
}
