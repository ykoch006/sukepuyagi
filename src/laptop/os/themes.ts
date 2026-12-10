// the laptop's system themes: just colours, borders and a typeface, set as css
// variables on the laptop. each is original, in the spirit of a desktop from
// around 2000 rather than a copy of one.

export type ThemeId = "cafe" | "classic" | "platinum" | "blue98" | "paper" | "night";

type Theme = { id: ThemeId; name: string; note: string; vars: Record<string, string> };

// raised and sunken edges, the way buttons and windows looked
const raised = (light: string, dark: string) => `inset 1px 1px 0 ${light}, inset -1px -1px 0 ${dark}`;

export const THEMES: Theme[] = [
  {
    id: "cafe",
    name: "café",
    note: "dark glass, your highlight colour",
    vars: {
      "--os-font": "var(--font)",
      "--os-face": "#0b0c11",
      "--os-text": "var(--ink)",
      "--os-mute": "var(--mute)",
      "--os-accent": "var(--accent)",
      "--os-title": "rgba(255, 255, 255, 0.04)",
      "--os-title-text": "var(--accent)",
      "--os-title-idle": "var(--mute)",
      "--os-border": "1px solid rgba(230, 220, 200, 0.16)",
      "--os-edge": "0 10px 30px rgba(0, 0, 0, 0.35)",
      "--os-button": "none",
      "--os-bar": "rgba(7, 8, 11, 0.72)",
      "--os-field": "rgba(0, 0, 0, 0.3)",
      "--os-select": "rgba(255, 255, 255, 0.1)",
      "--os-icon-text": "var(--ink)",
    },
  },
  {
    id: "classic",
    name: "classic",
    note: "grey and bevelled, late nineties",
    vars: {
      "--os-font": "Tahoma, Verdana, 'Segoe UI', sans-serif",
      "--os-face": "#c3c0b8",
      "--os-text": "#16161a",
      "--os-mute": "#5a5852",
      "--os-accent": "#1f3f8a",
      "--os-title": "linear-gradient(90deg, #1f3f8a, #5a7cc0)",
      "--os-title-text": "#ffffff",
      "--os-title-idle": "#8a8880",
      "--os-border": "1px solid #16161a",
      "--os-edge": raised("#f2f0ea", "#7a7870"),
      "--os-button": raised("#f2f0ea", "#7a7870"),
      "--os-bar": "#c3c0b8",
      "--os-field": "#f7f5ef",
      "--os-select": "#1f3f8a",
      "--os-icon-text": "#ffffff",
    },
  },
  {
    id: "platinum",
    name: "platinum",
    note: "pale grey pinstripes, like the old mac desktop",
    vars: {
      "--os-font": "Geneva, Charcoal, 'Helvetica Neue', Helvetica, sans-serif",
      "--os-face": "#dddddd",
      "--os-text": "#111111",
      "--os-mute": "#5c5c5c",
      "--os-accent": "#3a3a8c",
      "--os-title": "repeating-linear-gradient(180deg, #cfcfcf 0 1px, #f2f2f2 1px 2px)",
      "--os-title-text": "#111111",
      "--os-title-idle": "#8c8c8c",
      "--os-border": "1px solid #262626",
      "--os-edge": "1px 1px 0 #262626",
      "--os-button": raised("#ffffff", "#9a9a9a"),
      "--os-bar": "#dddddd",
      "--os-field": "#ffffff",
      "--os-select": "#3a3a8c",
      "--os-icon-text": "#111111",
    },
  },
  {
    id: "blue98",
    name: "98 blue",
    note: "navy and teal, after the japanese pcs of the time",
    vars: {
      "--os-font": "'MS Gothic', Osaka, 'Courier New', monospace",
      "--os-face": "#0e1b3a",
      "--os-text": "#d8f2ee",
      "--os-mute": "#7fa9b8",
      "--os-accent": "#4fd1c5",
      "--os-title": "#1d6f8a",
      "--os-title-text": "#ffffff",
      "--os-title-idle": "#6f8ea0",
      "--os-border": "1px solid #4fd1c5",
      "--os-edge": "3px 3px 0 rgba(0, 0, 0, 0.45)",
      "--os-button": "inset 0 0 0 1px #4fd1c5",
      "--os-bar": "#091431",
      "--os-field": "#060e24",
      "--os-select": "#1d6f8a",
      "--os-icon-text": "#d8f2ee",
    },
  },
  {
    id: "paper",
    name: "paper",
    note: "cream and ink",
    vars: {
      "--os-font": "Georgia, 'Times New Roman', serif",
      "--os-face": "#f1ead9",
      "--os-text": "#22201b",
      "--os-mute": "#6e6656",
      "--os-accent": "#a2412c",
      "--os-title": "#e4dbc5",
      "--os-title-text": "#22201b",
      "--os-title-idle": "#9a917e",
      "--os-border": "1px solid #22201b",
      "--os-edge": "2px 2px 0 rgba(34, 32, 27, 0.35)",
      "--os-button": "inset 0 0 0 1px #22201b",
      "--os-bar": "#e4dbc5",
      "--os-field": "#fbf7ec",
      "--os-select": "rgba(162, 65, 44, 0.18)",
      "--os-icon-text": "#22201b",
    },
  },
  {
    id: "night",
    name: "night",
    note: "black and white, high contrast",
    vars: {
      "--os-font": "var(--font)",
      "--os-face": "#000000",
      "--os-text": "#ffffff",
      "--os-mute": "#c8c8c8",
      "--os-accent": "#ffe066",
      "--os-title": "#000000",
      "--os-title-text": "#ffe066",
      "--os-title-idle": "#9a9a9a",
      "--os-border": "2px solid #ffffff",
      "--os-edge": "none",
      "--os-button": "inset 0 0 0 1px #ffffff",
      "--os-bar": "#000000",
      "--os-field": "#000000",
      "--os-select": "#333333",
      "--os-icon-text": "#ffffff",
    },
  },
];

export const THEME_IDS = THEMES.map((t) => t.id);

export function applyTheme(el: HTMLElement, id: ThemeId) {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  for (const [k, v] of Object.entries(theme.vars)) el.style.setProperty(k, v);
  el.dataset.theme = theme.id;
}
