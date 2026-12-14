export type ThemeId =
  | "auto"
  | "claro"
  | "escuro";

export type ResolvedTheme = Exclude<ThemeId, "auto">;

export const DEFAULT_THEME: ThemeId = "claro";

const THEME_IDS: ThemeId[] = ["auto", "claro", "escuro"];

const DARK_THEMES: ResolvedTheme[] = [
  "escuro",
];

export const THEME_STORAGE_KEY = "meu-siga-theme";

const RETIRED_THEMES: Record<string, ResolvedTheme> = {
  okabe: "claro",
  grafite: "escuro",
  monoclaro: "claro",
  nevoa: "claro",
  floresta: "claro",
  oceano: "claro",
  lavanda: "claro",
  rose: "claro",
  ceu: "claro",
  menta: "claro",
  aco: "claro",
  areia: "claro",
  damasco: "claro",
  cafe: "claro",
  monoescuro: "escuro",
  musgo: "escuro",
  vinho: "escuro",
  ardosia: "escuro",
  esmeralda: "escuro",
  carvao: "escuro",
  cobre: "escuro",
  cobalto: "escuro",
  abismo: "escuro",
  ametista: "escuro",
  aurora: "escuro",
  pessego: "claro",
  ambar: "escuro",
  meianoite: "escuro",
  precisao: "claro",
};

export const CONTRAST_STORAGE_KEY = "discens-alto-contraste";

const HIGH_CONTRAST_THEMES = ["precisao", "monoclaro", "monoescuro"];

export function storedContrast(): boolean {
  try {
    const saved = localStorage.getItem(CONTRAST_STORAGE_KEY);
    if (saved !== null) {
      return saved === "1";
    }
    return HIGH_CONTRAST_THEMES.includes(
      localStorage.getItem(THEME_STORAGE_KEY) ?? "",
    );
  } catch {
    return false;
  }
}

export function isThemeId(value: unknown): value is ThemeId {
  return THEME_IDS.includes(value as ThemeId);
}

export function storedTheme(): ThemeId {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    if (value && Object.prototype.hasOwnProperty.call(RETIRED_THEMES, value)) {
      return RETIRED_THEMES[value];
    }
    if (isThemeId(value)) {
      return value;
    }
  } catch {
    return DEFAULT_THEME;
  }
  return DEFAULT_THEME;
}

export function resolveTheme(theme: ThemeId): ResolvedTheme {
  if (theme !== "auto") {
    return theme;
  }
  const dark =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  return dark ? "escuro" : "claro";
}

export function isDarkTheme(theme: ResolvedTheme): boolean {
  return DARK_THEMES.includes(theme);
}
