import type { DisciplineGrades, StudentData } from "../types";
import {
  absenceSummary,
  assessmentDate,
  assessmentLabel,
  dayKeyFromDate,
  disciplineAverage,
  isPublishedAssessment,
  localDateKey,
  shortDisciplineName,
  slotsForDay,
  upcomingDeadlines,
  type Deadline,
  type Screen,
} from "./academic";
import { absenceState } from "./absenceState";
import {
  addDays,
  formatGrade,
  parseDate,
  startOfDay,
  timeToMinutes,
  weekdayShort,
} from "./format";

export type RadarLevel = "urgente" | "atencao" | "info";
export type RadarKind = "faltas" | "projecao" | "nota" | "prazo" | "semana" | "novidade";

export type Insight = {
  id: string;
  level: RadarLevel;
  kind: RadarKind;
  title: string;
  detail: string;
  screen: Screen;
  estimate: boolean;
};

export const GOAL = 6;
const MIN_CLASSES_FOR_PROJECTION = 8;
const LEVEL_RANK: Record<RadarLevel, number> = {
  urgente: 0,
  atencao: 1,
  info: 2,
};

type RadarOptions = {
  knownGrades?: ReadonlySet<string> | null;
};

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function disciplineKey(item: { code: string | null; name: string | null }): string {
  return (item.code ?? item.name ?? "disciplina").trim().toLowerCase();
}

function nextSlotFor(
  data: StudentData,
  item: { code: string | null; name: string | null },
  now: Date,
): { date: Date; start: string } | null {
  const key = disciplineKey(item);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  for (let offset = 0; offset < 8; offset += 1) {
    const date = addDays(startOfDay(now), offset);
    const dayKey = dayKeyFromDate(date);
    if (!dayKey) {
      continue;
    }
    for (const slot of slotsForDay(data.schedule, dayKey)) {
      if (disciplineKey(slot) !== key) {
        continue;
      }
      const minutes = timeToMinutes(slot.start);
      if (minutes === null || (offset === 0 && minutes <= nowMinutes)) {
        continue;
      }
      return { date, start: slot.start ?? "" };
    }
  }
  return null;
}

function absenceInsights(data: StudentData, now: Date): Insight[] {
  const out: Insight[] = [];
  for (const info of absenceSummary(data.absences).infos) {
    if (!info.known || info.limit <= 0) {
      continue;
    }
    const item = info.item;
    const name = shortDisciplineName(item.name, item.code);
    const key = disciplineKey(item);
    const state = absenceState(info);
    const title = `${name}: ${item.absences} de ${info.limit} faltas`;

    if (state === "limit") {
      out.push({
        id: `falta:${key}:limite:${item.absences}`,
        level: "urgente",
        kind: "faltas",
        title,
        detail:
          "Você chegou ao limite de faltas. Novas faltas colocam a aprovação por frequência em risco.",
        screen: "faltas",
        estimate: false,
      });
      continue;
    }

    if (state === "risk") {
      const next = nextSlotFor(data, item, now);
      const nextText = next
        ? ` A próxima aula é ${whenLabel(next.date, now)}${next.start ? ` às ${next.start}` : ""}.`
        : "";
      out.push({
        id: `falta:${key}:risco:${item.absences}`,
        level: info.rest <= 1 ? "urgente" : "atencao",
        kind: "faltas",
        title,
        detail: `${info.rest === 1 ? "Resta 1 falta" : `Restam ${info.rest} faltas`}.${nextText}`,
        screen: "faltas",
        estimate: false,
      });
      continue;
    }

    if (state === "watch") {
      out.push({
        id: `falta:${key}:olho:${item.absences}`,
        level: "info",
        kind: "faltas",
        title,
        detail: `Metade do limite já foi usada. ${info.rest === 1 ? "Resta 1 falta" : `Restam ${info.rest} faltas`}.`,
        screen: "faltas",
        estimate: false,
      });
    }

    const workload = item.totalWorkload ?? 0;
    if (item.classesGiven >= MIN_CLASSES_FOR_PROJECTION && workload > 0) {
      const projected = Math.round((item.absences / item.classesGiven) * workload);
      if (projected > info.limit) {
        out.push({
          id: `proj:${key}:${projected}`,
          level: projected >= info.limit * 1.25 ? "urgente" : "atencao",
          kind: "projecao",
          title: `${name}: o ritmo de faltas passa do limite`,
          detail: `Mantendo o ritmo atual, você termina com cerca de ${projected} faltas, e o limite é ${info.limit}.`,
          screen: "faltas",
          estimate: true,
        });
      }
    }
  }
  return out;
}

function assessmentWeight(weight: string | null): number | null {
  const raw = weight?.replace(",", ".").replace(/[^0-9.]/g, "");
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function weightsFor(discipline: DisciplineGrades): number[] | null {
  const parsed = discipline.assessments.map((item) =>
    assessmentWeight(item.weight),
  );
  const known = parsed.filter((value) => value !== null).length;
  if (known === 0) {
    return parsed.map(() => 1);
  }
  if (known !== parsed.length) {
    return null;
  }
  return parsed as number[];
}

function whenLabel(date: Date, now: Date): string {
  const days = Math.round(
    (startOfDay(date).getTime() - startOfDay(now).getTime()) / 86_400_000,
  );
  if (days <= 0) {
    return "hoje";
  }
  if (days === 1) {
    return "amanhã";
  }
  return `na ${date.toLocaleDateString("pt-BR", { weekday: "long" })}`;
}

export type GradeProgress = {
  average: number | null;
  projected: number | null;
  needed: number | null;
  pending: number;
  official: boolean;
};

export function gradeProgress(discipline: DisciplineGrades): GradeProgress {
  const sigaAverage = disciplineAverage(discipline);
  const official =
    discipline.finalGrade !== null && discipline.finalGrade !== undefined;
  const weights = weightsFor(discipline);
  const entries = discipline.assessments.map((assessment, index) => ({
    assessment,
    weight: weights ? weights[index] : 1,
    published: isPublishedAssessment(assessment),
  }));
  const published = entries.filter((entry) => entry.published);
  const pendingEntries = entries.filter((entry) => !entry.published);
  if (pendingEntries.length === 0 || published.length === 0) {
    return { average: sigaAverage, projected: null, needed: null, pending: 0, official };
  }
  const publishedWeight = published.reduce((total, entry) => total + entry.weight, 0);
  const pendingWeight = pendingEntries.reduce((total, entry) => total + entry.weight, 0);
  const earned = published.reduce(
    (total, entry) => total + (entry.assessment.grade ?? 0) * entry.weight,
    0,
  );
  const weighted = publishedWeight > 0 ? earned / publishedWeight : null;
  const needed =
    pendingWeight > 0
      ? (GOAL * (publishedWeight + pendingWeight) - earned) / pendingWeight
      : null;
  const average = official ? sigaAverage : weighted;
  const differs =
    official &&
    weighted !== null &&
    sigaAverage !== null &&
    Math.abs(sigaAverage - weighted) >= 0.05;
  return {
    average,
    projected: differs ? weighted : null,
    needed: needed !== null && needed > 0 && needed <= 10 ? needed : null,
    pending: pendingEntries.length,
    official,
  };
}

function gradeInsights(data: StudentData, now: Date): Insight[] {
  const out: Insight[] = [];
  const horizon = addDays(startOfDay(now), 14);
  for (const discipline of data.grades) {
    if (
      discipline.finalGrade !== null &&
      discipline.finalGrade !== undefined &&
      discipline.finalGrade >= GOAL
    ) {
      continue;
    }
    const weights = weightsFor(discipline);
    if (!weights) {
      continue;
    }
    const entries = discipline.assessments.map((assessment, index) => ({
      assessment,
      weight: weights[index],
      published: isPublishedAssessment(assessment),
    }));
    const published = entries.filter((entry) => entry.published);
    const pendingEntries = entries.filter((entry) => !entry.published);
    if (published.length === 0 || pendingEntries.length === 0) {
      continue;
    }
    const pending = pendingEntries.map((entry) => entry.assessment);
    const totalWeight = entries.reduce((total, entry) => total + entry.weight, 0);
    const pendingWeight = pendingEntries.reduce(
      (total, entry) => total + entry.weight,
      0,
    );
    const earned = published.reduce(
      (total, entry) => total + (entry.assessment.grade ?? 0) * entry.weight,
      0,
    );
    const publishedWeight = totalWeight - pendingWeight;
    const needed = (GOAL * totalWeight - earned) / pendingWeight;
    if (needed <= 0) {
      continue;
    }
    const weighted = earned / publishedWeight;

    const name = shortDisciplineName(discipline.name, discipline.code);
    const key = disciplineKey(discipline);
    const nextPending = pending
      .map((assessment) => ({ assessment, date: assessmentDate(assessment) }))
      .filter((item): item is { assessment: typeof item.assessment; date: Date } => item.date !== null)
      .sort((left, right) => left.date.getTime() - right.date.getTime())[0];
    const base = `Com ${published.length} ${plural(published.length, "nota publicada", "notas publicadas")}, a média ponderada pelos pesos do SIGA é ${formatGrade(weighted)}. Meta de ${formatGrade(GOAL)}.`;

    if (needed > 10) {
      out.push({
        id: `nota:${key}:fora`,
        level: "urgente",
        kind: "nota",
        title: `${name}: a meta de ${formatGrade(GOAL)} está fora de alcance`,
        detail: `Mesmo com 10 ${plural(pending.length, "na avaliação restante", `nas ${pending.length} avaliações restantes`)}, a média fica abaixo de ${formatGrade(GOAL)}. Procure o professor para ver as opções, como recuperação.`,
        screen: "notas",
        estimate: true,
      });
      continue;
    }

    const soon = nextPending !== undefined && nextPending.date <= horizon;
    if (needed < 5 || (needed < 7 && !soon)) {
      continue;
    }
    const target =
      pending.length === 1
        ? `na ${assessmentLabel(pending[0])}`
        : `nas ${pending.length} avaliações restantes`;
    out.push({
      id: `nota:${key}:${needed.toFixed(1)}`,
      level: needed >= 9 ? "urgente" : needed >= 7 ? "atencao" : "info",
      kind: "nota",
      title: `${name}: precisa de ${formatGrade(needed)} ${target}`,
      detail: base,
      screen: "notas",
      estimate: true,
    });
  }
  return out;
}

function deadlineLabel(deadline: Deadline): string {
  return deadline.kind === "Prova" ? "Prova" : "Entrega";
}

function daysBetween(date: Date, now: Date): number {
  return Math.round(
    (startOfDay(date).getTime() - startOfDay(now).getTime()) / 86_400_000,
  );
}

function deadlineInsights(data: StudentData, now: Date): Insight[] {
  const out: Insight[] = [];
  const items = upcomingDeadlines(data, now).filter((item) => !item.projected);

  let shown = 0;
  for (const item of items) {
    const days = daysBetween(item.date, now);
    if (days > 3 || shown >= 3) {
      break;
    }
    const subject = shortDisciplineName(item.subject);
    if (days <= 1) {
      out.push({
        id: `prazo:${item.id}`,
        level: "urgente",
        kind: "prazo",
        title: `${deadlineLabel(item)} ${days <= 0 ? "hoje" : "amanhã"}: ${item.title}`,
        detail: subject,
        screen: "agenda",
        estimate: false,
      });
      shown += 1;
    } else if (item.kind === "Prova") {
      out.push({
        id: `prazo:${item.id}`,
        level: "atencao",
        kind: "prazo",
        title: `Prova em ${days} dias: ${item.title}`,
        detail: subject,
        screen: "agenda",
        estimate: false,
      });
      shown += 1;
    }
  }

  const week = items.filter((item) => daysBetween(item.date, now) <= 6);
  const byDay = new Map<string, Deadline[]>();
  for (const item of week) {
    const key = localDateKey(item.date);
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }
  let best: { start: Date; list: Deadline[] } | null = null;
  for (let offset = 0; offset <= 6; offset += 1) {
    const start = addDays(startOfDay(now), offset);
    const list: Deadline[] = [];
    for (let step = 0; step < 3; step += 1) {
      list.push(...(byDay.get(localDateKey(addDays(start, step))) ?? []));
    }
    if (list.length >= 3 && (!best || list.length > best.list.length)) {
      best = { start, list };
    }
  }
  if (best) {
    const names = best.list
      .slice(0, 3)
      .map(
        (item) =>
          `${weekdayShort(item.date)}: ${item.title} (${shortDisciplineName(item.subject)})`,
      )
      .join(" · ");
    out.push({
      id: `semana:${localDateKey(best.start)}:${best.list.length}`,
      level: "atencao",
      kind: "semana",
      title: `${best.list.length} avaliações em 3 dias`,
      detail: names,
      screen: "agenda",
      estimate: false,
    });
  } else {
    for (const [key, list] of byDay) {
      if (list.length >= 2) {
        const date = parseDate(key) ?? list[0].date;
        out.push({
          id: `semana:${key}:${list.length}`,
          level: "atencao",
          kind: "semana",
          title: `${list.length} avaliações ${whenLabel(date, now)}`,
          detail: list
            .map((item) => `${item.title} (${shortDisciplineName(item.subject)})`)
            .join(" · "),
          screen: "agenda",
          estimate: false,
        });
        break;
      }
    }
  }
  return out;
}

export function gradeKeys(data: StudentData): string[] {
  const keys: string[] = [];
  for (const discipline of data.grades) {
    for (const assessment of discipline.assessments) {
      if (isPublishedAssessment(assessment)) {
        keys.push(
          `${disciplineKey(discipline)}|${assessmentLabel(assessment)}|${assessment.grade}`,
        );
      }
    }
  }
  return keys;
}

function newGradeInsights(
  data: StudentData,
  known: ReadonlySet<string> | null | undefined,
): Insight[] {
  if (!known) {
    return [];
  }
  const out: Insight[] = [];
  for (const discipline of data.grades) {
    const name = shortDisciplineName(discipline.name, discipline.code);
    for (const assessment of discipline.assessments) {
      if (!isPublishedAssessment(assessment)) {
        continue;
      }
      const key = `${disciplineKey(discipline)}|${assessmentLabel(assessment)}|${assessment.grade}`;
      if (known.has(key)) {
        continue;
      }
      out.push({
        id: `nova:${key}`,
        level: "info",
        kind: "novidade",
        title: `Saiu a nota da ${assessmentLabel(assessment)} em ${name}: ${formatGrade(assessment.grade)}`,
        detail: `Média da matéria agora: ${formatGrade(disciplineAverage(discipline))}.`,
        screen: "notas",
        estimate: false,
      });
    }
  }
  return out;
}

export function buildRadar(
  data: StudentData,
  now: Date,
  options: RadarOptions = {},
): Insight[] {
  const all = [
    ...deadlineInsights(data, now),
    ...absenceInsights(data, now),
    ...gradeInsights(data, now),
    ...newGradeInsights(data, options.knownGrades),
  ];
  const seen = new Set<string>();
  return all
    .filter((item) => {
      if (seen.has(item.id)) {
        return false;
      }
      seen.add(item.id);
      return true;
    })
    .map((item, index) => ({ item, index }))
    .sort(
      (left, right) =>
        LEVEL_RANK[left.item.level] - LEVEL_RANK[right.item.level] ||
        left.index - right.index,
    )
    .map(({ item }) => item);
}
