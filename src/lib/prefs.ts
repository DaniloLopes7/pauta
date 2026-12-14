export type HomeCardKey =
  | "resumo"
  | "semana"
  | "entregas"
  | "faltas"
  | "recente";

export type StartScreen = "inicio" | "agenda" | "faltas" | "notas";

export type Preferences = {
  setupDone: boolean;
  hidden: Partial<Record<HomeCardKey, boolean>>;
  startScreen: StartScreen;
  autoDownload: boolean;
  wifiOnly: boolean;
  notify: boolean;
  autoRefresh: boolean;
};

export const HOME_CARDS: Array<{ key: HomeCardKey; label: string }> = [
  { key: "resumo", label: "Resumo do semestre" },
  { key: "semana", label: "Esta semana" },
  { key: "entregas", label: "Próximas entregas" },
  { key: "faltas", label: "Faltas por matéria" },
  { key: "recente", label: "Recente" },
];

export const START_SCREENS: Array<{ id: StartScreen; label: string }> = [
  { id: "inicio", label: "Início" },
  { id: "agenda", label: "Agenda" },
  { id: "faltas", label: "Faltas" },
  { id: "notas", label: "Notas" },
];

export const DEFAULT_PREFERENCES: Preferences = {
  setupDone: false,
  hidden: {},
  startScreen: "inicio",
  autoDownload: true,
  wifiOnly: true,
  notify: true,
  autoRefresh: true,
};

const PREFERENCES_KEY = "discens-preferencias";
const OFFLINE_KEY = "discens-offline";

export function loadPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(PREFERENCES_KEY);
    if (!raw) {
      return DEFAULT_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    const start = START_SCREENS.some((item) => item.id === parsed.startScreen)
      ? (parsed.startScreen as StartScreen)
      : DEFAULT_PREFERENCES.startScreen;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      startScreen: start,
      hidden: { ...(parsed.hidden ?? {}) },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(preferences: Preferences) {
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
  } catch (error) {
    void error;
  }
}

export function clearPreferences() {
  try {
    localStorage.removeItem(PREFERENCES_KEY);
    localStorage.removeItem(OFFLINE_KEY);
  } catch (error) {
    void error;
  }
}

export type OfflineMap = Record<string, string>;

export function loadOffline(): OfflineMap {
  try {
    const raw = localStorage.getItem(OFFLINE_KEY);
    return raw ? (JSON.parse(raw) as OfflineMap) : {};
  } catch {
    return {};
  }
}

export function saveOffline(map: OfflineMap) {
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify(map));
  } catch (error) {
    void error;
  }
}
