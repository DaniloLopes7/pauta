import { createContext, useContext } from "react";
import type { Screen } from "./academic";
import type { Preferences } from "./prefs";
import type { RadarApi } from "./useRadar";
import type { OfflineMap } from "./prefs";
import type { CompromissosApi } from "./compromissos";

export type OfflineState = {
  files: OfflineMap;
  running: boolean;
  done: number;
  total: number;
  downloadAll: () => void;
  register: (key: string, path: string) => void;
  clear: () => void;
};

export type AppContextValue = {
  now: Date;
  busy: string | null;
  updatedLabel: string | null;
  refresh: () => void;
  navigate: (screen: Screen) => void;
  prefs: Preferences;
  updatePrefs: (patch: Partial<Preferences>) => void;
  offline: OfflineState;
  openSetup: () => void;
  radar: RadarApi;
  compromissos: CompromissosApi;
};

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) {
    throw new Error("useApp fora do AppContext");
  }
  return value;
}
