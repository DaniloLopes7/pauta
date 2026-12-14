import type { AbsenceInfo } from "./academic";

export type AbsenceState = "ok" | "watch" | "risk" | "limit" | "unknown";

export const ABSENCE_LABEL: Record<AbsenceState, string> = {
  ok: "Em dia",
  watch: "Fique de olho",
  risk: "Em risco",
  limit: "Limite atingido",
  unknown: "Sem dados",
};

export function absenceState(info: AbsenceInfo, extra = 0): AbsenceState {
  if (!info.known || info.limit <= 0) {
    return "unknown";
  }
  const ratio = (info.item.absences + extra) / info.limit;
  if (ratio >= 1) {
    return "limit";
  }
  if (ratio >= 0.8) {
    return "risk";
  }
  if (ratio >= 0.5) {
    return "watch";
  }
  return "ok";
}

export function absenceColor(state: AbsenceState): string {
  if (state === "watch") {
    return "var(--caution)";
  }
  if (state === "risk" || state === "limit") {
    return "var(--warn)";
  }
  return "var(--muted)";
}
