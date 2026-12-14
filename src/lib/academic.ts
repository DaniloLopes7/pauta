import type {
  Assessment,
  DisciplineAbsences,
  DisciplineGrades,
  LessonContent,
  ScheduleSlot,
  StudentData,
} from "../types";
import {
  addDays,
  displayName,
  monthLong,
  parseAcademicDay,
  parseDate,
  sameDay,
  startOfDay,
  timeToMinutes,
  weekdayShort,
} from "./format";

export type Screen =
  | "inicio"
  | "agenda"
  | "faltas"
  | "materiais"
  | "notas"
  | "anotacoes"
  | "chat"
  | "integracoes"
  | "configuracoes";

export const DAY_KEYS = [
  "seg",
  "ter",
  "qua",
  "qui",
  "sex",
  "sab",
  "dom",
] as const;
export type DayKey = (typeof DAY_KEYS)[number];

const DAY_LABELS: Record<DayKey, string> = {
  seg: "Seg",
  ter: "Ter",
  qua: "Qua",
  qui: "Qui",
  sex: "Sex",
  sab: "Sáb",
  dom: "Dom",
};

const WEEKDAY_KEY: Record<number, DayKey> = {
  0: "dom",
  1: "seg",
  2: "ter",
  3: "qua",
  4: "qui",
  5: "sex",
  6: "sab",
};

function normalizeDay(value?: string | null): string {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function dayKeyFromName(value?: string | null): DayKey | null {
  const normalized = normalizeDay(value);
  for (const key of DAY_KEYS) {
    if (normalized.startsWith(key)) {
      return key;
    }
  }
  return null;
}

export function dayKeyFromDate(date: Date): DayKey | null {
  return WEEKDAY_KEY[date.getDay()] ?? null;
}

export function dayLabel(key: DayKey): string {
  return DAY_LABELS[key];
}

export function weekStart(date: Date): Date {
  const result = startOfDay(date);
  const offset = result.getDay() === 0 ? -6 : 1 - result.getDay();
  return addDays(result, offset);
}

export function weekLabel(monday: Date, lastDay?: Date): string {
  const end = lastDay ?? addDays(monday, 4);
  if (monday.getMonth() === end.getMonth()) {
    return `Semana de ${monday.getDate()} a ${end.getDate()} de ${monthLong(monday)}`;
  }
  return `Semana de ${monday.getDate()} de ${monthLong(monday)} a ${end.getDate()} de ${monthLong(end)}`;
}

export type AbsenceInfo = {
  item: DisciplineAbsences;
  known: boolean;
  limit: number;
  rest: number;
  ratio: number;
  bar: number;
  status: "Em dia" | "Atenção" | "Limite atingido" | "Sem dados";
  attention: boolean;
};

export function absenceInfo(item: DisciplineAbsences): AbsenceInfo {
  const known = typeof item.totalWorkload === "number";
  const workload = known ? item.totalWorkload ?? 0 : 0;
  const limit = workload > 0 ? Math.floor(workload * 0.25) : 0;
  const count = item.absences;
  const reached = known && limit > 0 && count >= limit;
  const near = known && limit > 0 && count >= limit * 0.8;
  const ratio = limit > 0 ? count / limit : 0;
  return {
    item,
    known,
    limit,
    rest: Math.max(0, limit - count),
    ratio,
    bar: Math.min(100, ratio * 100),
    status: !known
      ? "Sem dados"
      : reached
        ? "Limite atingido"
        : near
          ? "Atenção"
          : "Em dia",
    attention: reached || near,
  };
}

export type AbsenceSummary = {
  infos: AbsenceInfo[];
  total: number;
  attention: number;
  missing: number;
  closest: AbsenceInfo | null;
};

export function absenceSummary(items: DisciplineAbsences[]): AbsenceSummary {
  const infos = items.map(absenceInfo);
  const total = infos.reduce((sum, info) => sum + info.item.absences, 0);
  let closest: AbsenceInfo | null = null;
  for (const info of infos) {
    if (info.known && info.limit > 0 && (!closest || info.ratio > closest.ratio)) {
      closest = info;
    }
  }
  return {
    infos,
    total,
    attention: infos.filter((info) => info.attention).length,
    missing: infos.filter((info) => !info.known).length,
    closest,
  };
}

export function disciplineName(
  item: DisciplineAbsences | DisciplineGrades,
): string {
  return item.name ?? item.code ?? "Disciplina";
}

const NAME_CONNECTORS = new Set([
  "a",
  "as",
  "ao",
  "aos",
  "com",
  "como",
  "da",
  "das",
  "de",
  "do",
  "dos",
  "e",
  "em",
  "na",
  "nas",
  "no",
  "nos",
  "ou",
  "para",
  "por",
  "sobre",
]);

const SHORT_NAME_BUDGET = 24;

export function shortDisciplineName(
  name?: string | null,
  code?: string | null,
): string {
  const raw = (name ?? code ?? "Disciplina").trim();
  if (!raw) {
    return "Disciplina";
  }
  const head = raw.split(/[,;:–—]|\s-\s/)[0]?.trim() || raw;
  const words = head.split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  for (const word of words) {
    if (kept.length === 0) {
      kept.push(word);
      continue;
    }
    if ((kept.join(" ") + " " + word).length > SHORT_NAME_BUDGET) {
      break;
    }
    kept.push(word);
  }
  while (
    kept.length > 1 &&
    NAME_CONNECTORS.has(normalizeDay(kept[kept.length - 1]))
  ) {
    kept.pop();
  }
  return displayName(kept.join(" ") || words[0] || raw);
}

export function shortDiscipline(
  item: DisciplineAbsences | DisciplineGrades,
): string {
  return shortDisciplineName(item.name, item.code);
}

export function slotsForDay(
  schedule: ScheduleSlot[],
  key: DayKey,
): ScheduleSlot[] {
  return schedule
    .filter((slot) => dayKeyFromName(slot.day) === key)
    .sort(
      (left, right) =>
        (timeToMinutes(left.start) ?? 0) - (timeToMinutes(right.start) ?? 0),
    );
}

export type NextClass = {
  slot: ScheduleSlot;
  date: Date;
};

export function nextClass(
  schedule: ScheduleSlot[],
  now: Date,
): NextClass | null {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  for (let offset = 0; offset < 8; offset += 1) {
    const date = addDays(startOfDay(now), offset);
    const key = dayKeyFromDate(date);
    if (!key) {
      continue;
    }
    for (const slot of slotsForDay(schedule, key)) {
      const minutes = timeToMinutes(slot.start);
      if (minutes === null) {
        continue;
      }
      if (offset === 0 && minutes <= nowMinutes) {
        continue;
      }
      const at = new Date(date);
      at.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
      return { slot, date: at };
    }
  }
  return null;
}

export function relativeDayLabel(date: Date, now: Date): string {
  if (sameDay(date, now)) {
    return "Hoje";
  }
  if (sameDay(date, addDays(now, 1))) {
    return "Amanhã";
  }
  return weekdayShort(date);
}

export function slotProfessor(slot: ScheduleSlot): string | null {
  const professor = displayName(slot.professor);
  return professor.trim() ? professor : null;
}

export function slotMeta(slot: ScheduleSlot): string {
  return slotProfessor(slot) ?? slot.unit ?? "—";
}

export function slotName(slot: ScheduleSlot): string {
  return slot.name ?? slot.code ?? "Aula";
}

export type WeekDay = {
  key: DayKey;
  date: Date;
  blocks: AgendaBlock[];
  today: boolean;
};

export function displayWeekStart(schedule: ScheduleSlot[], now: Date): Date {
  const monday = weekStart(now);
  const day = now.getDay();
  if (day !== 0 && day !== 6) {
    return monday;
  }
  const key = dayKeyFromDate(now);
  const hasClassToday = key !== null && slotsForDay(schedule, key).length > 0;
  return hasClassToday ? monday : addDays(monday, 7);
}

function visibleWeekKeys(
  schedule: ScheduleSlot[],
  now: Date,
  monday: Date = weekStart(now),
): DayKey[] {
  return DAY_KEYS.filter((key, index) => {
    const date = addDays(monday, index);
    const weekday = date.getDay();
    if (weekday >= 1 && weekday <= 5) {
      return true;
    }
    return (
      sameDay(date, now) || slotsForDay(schedule, key).length > 0
    );
  });
}

export function weekOverview(
  schedule: ScheduleSlot[],
  now: Date,
): WeekDay[] {
  const monday = displayWeekStart(schedule, now);
  return visibleWeekKeys(schedule, now, monday).map((key) => {
    const index = DAY_KEYS.indexOf(key);
    const date = addDays(monday, index);
    return {
      key,
      date,
      blocks: agendaBlocks(slotsForDay(schedule, key)),
      today: sameDay(date, now),
    };
  });
}

export type AgendaDay = {
  key: DayKey;
  date: Date;
  slots: ScheduleSlot[];
  today: boolean;
};

export function agendaWeek(
  schedule: ScheduleSlot[],
  now: Date,
): AgendaDay[] {
  const monday = weekStart(now);
  return visibleWeekKeys(schedule, now).map((key) => {
    const index = DAY_KEYS.indexOf(key);
    const date = addDays(monday, index);
    return {
      key,
      date,
      slots: slotsForDay(schedule, key),
      today: sameDay(date, now),
    };
  });
}

export type AgendaBlock = {
  key: string;
  slot: ScheduleSlot;
  start: string | null;
  end: string | null;
};

export function agendaBlocks(slots: ScheduleSlot[]): AgendaBlock[] {
  const blocks: AgendaBlock[] = [];
  for (const slot of slots) {
    const last = blocks[blocks.length - 1];
    const lastEnd = last ? timeToMinutes(last.end) : null;
    const slotStart = timeToMinutes(slot.start);
    const continuous =
      last &&
      last.slot.code === slot.code &&
      last.slot.name === slot.name &&
      lastEnd !== null &&
      slotStart !== null &&
      slotStart >= lastEnd &&
      slotStart - lastEnd <= 30;
    if (continuous) {
      last.end = slot.end;
    } else {
      blocks.push({
        key: `${slot.code ?? slot.name}-${slot.start}`,
        slot,
        start: slot.start,
        end: slot.end,
      });
    }
  }
  return blocks;
}

export function localDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export type Semester = {
  year: number;
  term: 1 | 2;
  label: string;
  start: Date;
  end: Date;
};

export function semesterRange(now: Date): Semester {
  const month = now.getMonth();
  let year = now.getFullYear();
  let term: 1 | 2;
  if (month === 0) {
    year -= 1;
    term = 2;
  } else if (month <= 6) {
    term = 1;
  } else {
    term = 2;
  }
  const start = new Date(year, term === 1 ? 1 : 7, 1);
  const end = new Date(year, term === 1 ? 5 : 11, term === 1 ? 30 : 22);
  return {
    year,
    term,
    label: `${year} · ${term}º semestre`,
    start,
    end,
  };
}

export type PlannedLesson = {
  lesson: LessonContent;
  date: Date | null;
  projected: boolean;
  anchored: boolean;
};

export function lessonDate(lesson: LessonContent): Date | null {
  return parseAcademicDay(lesson.date) ?? parseAcademicDay(lesson.realizedAt);
}

export type SemesterDay = {
  key: string;
  date: Date;
  blocks: AgendaBlock[];
  deadlines: Deadline[];
  lessons: PlannedLesson[];
  today: boolean;
};

export type SemesterPlan = {
  semester: Semester;
  days: SemesterDay[];
  undated: PlannedLesson[];
};

export function semesterDays(
  data: StudentData,
  now: Date,
): SemesterPlan {
  const semester = semesterRange(now);
  const plan = buildAgendaPlan(data, now);
  const blocksByDay = new Map<DayKey, AgendaBlock[]>();
  for (const key of DAY_KEYS) {
    blocksByDay.set(key, agendaBlocks(slotsForDay(data.schedule, key)));
  }
  const deadlinesByDay = new Map<string, Deadline[]>();
  for (const deadline of plan.deadlines) {
    const key = localDateKey(deadline.date);
    const list = deadlinesByDay.get(key);
    if (list) {
      list.push(deadline);
    } else {
      deadlinesByDay.set(key, [deadline]);
    }
  }
  const semesterStart = startOfDay(semester.start).getTime();
  const semesterEnd = startOfDay(semester.end).getTime();
  const lessonsInRange = plan.lessons.filter(
    (lesson) =>
      !lesson.projected ||
      !lesson.date ||
      startOfDay(lesson.date).getTime() <= semesterEnd,
  );
  const lessonsByDay = new Map<string, PlannedLesson[]>();
  for (const lesson of lessonsInRange) {
    if (!lesson.date || lesson.anchored) {
      continue;
    }
    const key = localDateKey(lesson.date);
    const list = lessonsByDay.get(key);
    if (list) {
      list.push(lesson);
    } else {
      lessonsByDay.set(key, [lesson]);
    }
  }
  const dates = [
    semester.start,
    semester.end,
    ...lessonsInRange
      .map((lesson) => lesson.date)
      .filter((date): date is Date => date !== null),
    ...plan.deadlines.map((deadline) => deadline.date),
  ];
  const first = Math.min(...dates.map((date) => date.getTime()));
  const last = Math.max(...dates.map((date) => date.getTime()));
  const start = startOfDay(new Date(first));
  const end = startOfDay(new Date(last));
  const realStarts = plan.lessons
    .filter((lesson) => !lesson.projected && lesson.date)
    .map((lesson) => startOfDay(lesson.date as Date).getTime())
    .filter((time) => time >= semesterStart && time <= semesterEnd);
  const classStart = realStarts.length
    ? Math.min(...realStarts)
    : plan.lessons.length
      ? startOfDay(now).getTime()
      : semesterStart;
  const days: SemesterDay[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const key = localDateKey(date);
    const weekday = dayKeyFromDate(date);
    const lessons = lessonsByDay.get(key) ?? [];
    let blocks =
      weekday && date.getTime() >= classStart
        ? blocksByDay.get(weekday) ?? []
        : [];
    const outsideSemester =
      date.getTime() < semesterStart || date.getTime() > semesterEnd;
    if (outsideSemester) {
      const subjects = new Set(
        lessons.map((item) =>
          subjectKey(
            item.lesson.disciplineCode,
            item.lesson.disciplineName,
          ),
        ),
      );
      blocks = blocks.filter((block) =>
        subjects.has(subjectKey(block.slot.code, block.slot.name)),
      );
    }
    days.push({
      key,
      date,
      blocks,
      deadlines: deadlinesByDay.get(key) ?? [],
      lessons,
      today: sameDay(date, now),
    });
  }
  return { semester, days, undated: plan.undated };
}

export function assessmentDate(assessment: Assessment): Date | null {
  return parseDate(assessment.examAt) ?? parseDate(assessment.expectedAt);
}

export function assessmentLabel(assessment: Assessment): string {
  return assessment.suffix?.trim() || assessment.title?.trim() || "Avaliação";
}

export function isPublishedAssessment(assessment: Assessment): boolean {
  return assessment.grade !== null && assessment.grade !== undefined;
}

export function publishedAssessments(
  discipline: DisciplineGrades,
): Assessment[] {
  return discipline.assessments
    .filter(isPublishedAssessment)
    .sort(compareAssessments);
}

export function compareAssessments(a: Assessment, b: Assessment): number {
  const left = assessmentLabel(a);
  const right = assessmentLabel(b);
  const leftNumbered = /\d/.test(left);
  const rightNumbered = /\d/.test(right);
  if (leftNumbered !== rightNumbered) return leftNumbered ? -1 : 1;
  return left.localeCompare(right, "pt-BR", {
    numeric: true,
    sensitivity: "base",
  });
}

export type DeadlineKind = "Prova" | "Entrega" | "Avaliação";

function deadlineKindFromText(value: string): DeadlineKind {
  const text = normalizeDay(value);
  if (
    /\b(prova|provas|exame|exames|avaliacao|avaliacoes|av[1-9]|ai[1-9]|p[1-9]|a[1-9])\b/.test(
      text,
    )
  ) {
    return "Prova";
  }
  if (
    /\b(entrega|entregas|trabalho|trabalhos|seminario|seminarios|apresentacao|apresentacoes|atividade|atividades|relatorio|relatorios|tarefa|tarefas)\b/.test(
      text,
    )
  ) {
    return "Entrega";
  }
  return "Avaliação";
}

export function deadlineKind(assessment: Assessment): DeadlineKind {
  return deadlineKindFromText(
    `${assessment.suffix ?? ""} ${assessment.title ?? ""}`,
  );
}

export type Deadline = {
  id: string;
  date: Date;
  title: string;
  subject: string;
  kind: DeadlineKind;
  projected: boolean;
  source: "grade" | "lesson";
};

type SubjectRef = {
  code?: string | null;
  name?: string | null;
};

type OfficialDeadline = Deadline & {
  keys: string[];
  code: string | null;
  name: string | null;
};

function subjectKey(
  code?: string | null,
  name?: string | null,
): string {
  return (
    normalizeDay(code ?? "").replace(/\s+/g, "") ||
    normalizeDay(name ?? "").replace(/\s+/g, "")
  );
}

function sameSubject(left: SubjectRef, right: SubjectRef): boolean {
  const leftCode = normalizeDay(left.code ?? "").replace(/\s+/g, "");
  const rightCode = normalizeDay(right.code ?? "").replace(/\s+/g, "");
  if (leftCode && rightCode) {
    return leftCode === rightCode;
  }
  const leftName = normalizeDay(left.name ?? "").replace(/\s+/g, "");
  const rightName = normalizeDay(right.name ?? "").replace(/\s+/g, "");
  return Boolean(leftName && rightName && leftName === rightName);
}

const ASSESSMENT_TITLE =
  /\b(?:prova|provas|exame|exames|avaliacao|avaliacoes|a[1-9]|p[1-9]|t[1-9]|av[1-9]|ai[1-9]|entrega|entregas|seminario|seminarios|apresentacao|apresentacoes|atividade|atividades)\b|\btrabalhos?\b[^,.;]*(?:\b(?:nota|grupo|final|[1-9])\b)|\brelatorios?\b[^,.;]*(?:\b(?:final|parcial|entrega)\b)|\btarefas?\b[^,.;]*(?:\b(?:nota|[1-9])\b)/;

const EXCLUDED_TITLE =
  /\b(revisao|correcao|vista|devolutiva|fechamento|apoio|simposio|feriado|recesso)\b/;

const EXCLUDED_PRESENTATION =
  /^apresentacao\s+(?:da|do|das|dos)\s+(?:disciplina|curso|professor|professora|alunos|alunas)\b/;

const GENERIC_TITLE =
  /^(?:aula|conteudo|conteudo programatico|atividade|avaliacao|prova|entrega|trabalho|seminario|apresentacao)?$/;

function isAssessmentLesson(lesson: LessonContent): boolean {
  const title = normalizeDay(lesson.title);
  if (
    EXCLUDED_TITLE.test(title) ||
    EXCLUDED_PRESENTATION.test(title)
  ) {
    return false;
  }
  if (ASSESSMENT_TITLE.test(title)) {
    return true;
  }
  if (!GENERIC_TITLE.test(title)) {
    return false;
  }
  const body = normalizeDay(
    `${lesson.summary ?? ""} ${lesson.objective ?? ""} ${lesson.description ?? ""}`,
  );
  return /^(?:avaliacao|prova|entrega)\b/.test(body);
}

function assessmentKeys(value: string): Set<string> {
  const text = normalizeDay(value);
  const keys = new Set<string>();
  if (/\bsubstitutiv[ao]s?\b/.test(text) || /\bsub\b/.test(text)) {
    keys.add("sub");
  }
  if (/\brecuperacao\b/.test(text) || /\brec\b/.test(text)) {
    keys.add("rec");
  }
  if (/\bseminarios?\b/.test(text)) {
    keys.add("seminario");
  }
  for (const match of text.matchAll(/\b(p|a|t|av|ai)([1-9])\b/g)) {
    keys.add(`${match[1]}${match[2]}`.toUpperCase());
  }
  const ordinal = /\b([1-9])\s*a?\s+avaliacao\b/.exec(text);
  if (ordinal) {
    keys.add(`A${ordinal[1]}`);
    keys.add(`P${ordinal[1]}`);
  }
  if (/\bprimeira avaliacao\b/.test(text)) {
    keys.add("A1");
  }
  if (/\bsegunda avaliacao\b/.test(text)) {
    keys.add("A2");
  }
  if (/\bterceira avaliacao\b/.test(text)) {
    keys.add("A3");
  }
  for (let number = 1; number <= 3; number += 1) {
    if (new RegExp(`\\bprova ${number}\\b`).test(text)) {
      keys.add(`P${number}`);
    }
  }
  return keys;
}

function lessonAssessmentKeys(lesson: LessonContent): Set<string> {
  const titleKeys = assessmentKeys(lesson.title ?? "");
  if (titleKeys.size > 0) {
    return titleKeys;
  }
  return assessmentKeys(
    `${lesson.summary ?? ""} ${lesson.objective ?? ""} ${lesson.description ?? ""}`,
  );
}

const NUMBERED_KEY = /^(?:P|A|T|AV|AI)[1-9]$/;

function findOfficialMatch(
  keys: Set<string>,
  officials: OfficialDeadline[],
): OfficialDeadline | null {
  let best: OfficialDeadline | null = null;
  let bestScore = 0;
  for (const official of officials) {
    let score = 0;
    for (const key of keys) {
      if (!official.keys.includes(key)) {
        continue;
      }
      score = Math.max(score, key === "sub" || key === "seminario" || key === "rec" ? 3 : 4);
    }
    if (
      score > bestScore ||
      (score > 0 &&
        score === bestScore &&
        best &&
        official.date.getTime() < best.date.getTime())
    ) {
      best = official;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
}

function officialDeadlines(data: StudentData): OfficialDeadline[] {
  const deadlines: OfficialDeadline[] = [];
  const seen = new Set<string>();
  for (const discipline of data.grades) {
    for (const assessment of discipline.assessments) {
      const date = assessmentDate(assessment);
      if (!date) {
        continue;
      }
      const title = assessmentLabel(assessment);
      const subject =
        discipline.name ?? discipline.code ?? "Disciplina";
      const id = `grade|${subjectKey(
        discipline.code,
        discipline.name,
      )}|${normalizeDay(title)}|${localDateKey(date)}`;
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);
      deadlines.push({
        id,
        date,
        title,
        subject,
        kind: deadlineKind(assessment),
        projected: false,
        source: "grade",
        keys: [
          ...assessmentKeys(
            `${assessment.suffix ?? ""} ${assessment.title ?? ""}`,
          ),
        ],
        code: discipline.code,
        name: discipline.name,
      });
    }
  }
  return deadlines.sort(
    (left, right) => left.date.getTime() - right.date.getTime(),
  );
}

function nextMeetingDate(
  reference: Date | null,
  days: DayKey[],
  now: Date,
): Date | null {
  if (days.length === 0) {
    return null;
  }
  const minimum = startOfDay(now);
  const base = reference && reference >= minimum
    ? addDays(startOfDay(reference), 1)
    : minimum;
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addDays(base, offset);
    const key = dayKeyFromDate(date);
    if (key && days.includes(key)) {
      return date;
    }
  }
  return null;
}

type LessonGroup = {
  subject: SubjectRef;
  lessons: LessonContent[];
};

function groupLessons(lessons: LessonContent[]): LessonGroup[] {
  const groups = new Map<string, LessonGroup>();
  for (const lesson of lessons) {
    const key =
      subjectKey(lesson.disciplineCode, lesson.disciplineName) ||
      normalizeDay(lesson.disciplineName ?? "disciplina");
    const current = groups.get(key);
    if (current) {
      current.lessons.push(lesson);
    } else {
      groups.set(key, {
        subject: {
          code: lesson.disciplineCode,
          name: lesson.disciplineName,
        },
        lessons: [lesson],
      });
    }
  }
  return [...groups.values()];
}

export type AgendaPlan = {
  lessons: PlannedLesson[];
  deadlines: Deadline[];
  undated: PlannedLesson[];
};

const agendaCache = new WeakMap<StudentData, { day: string; plan: AgendaPlan }>();

export function buildAgendaPlan(data: StudentData, now: Date): AgendaPlan {
  const day = `${localDateKey(now)}|${now.getTimezoneOffset()}`;
  const cached = agendaCache.get(data);
  if (cached?.day === day) {
    return cached.plan;
  }
  const plan = calculateAgendaPlan(data, now);
  agendaCache.set(data, { day, plan });
  return plan;
}

function calculateAgendaPlan(
  data: StudentData,
  now: Date,
): AgendaPlan {
  const officials = officialDeadlines(data);
  const lessons: PlannedLesson[] = [];
  const undated: PlannedLesson[] = [];
  const projectedDeadlines: Deadline[] = [];
  const seenProjected = new Set<string>();
  const semesterEnd = startOfDay(semesterRange(now).end).getTime();

  for (const group of groupLessons(data.lessons)) {
    const actual: PlannedLesson[] = [];
    const future: LessonContent[] = [];
    for (const lesson of group.lessons) {
      const date = lessonDate(lesson);
      if (date) {
        actual.push({
          lesson,
          date,
          projected: false,
          anchored: false,
        });
      } else {
        future.push(lesson);
      }
    }
    actual.sort(
      (left, right) =>
        (left.date?.getTime() ?? 0) - (right.date?.getTime() ?? 0),
    );
    lessons.push(...actual);

    const scheduleDays = new Set<DayKey>();
    for (const slot of data.schedule) {
      if (!sameSubject(slot, group.subject)) {
        continue;
      }
      const key = dayKeyFromName(slot.day);
      if (key) {
        scheduleDays.add(key);
      }
    }
    let cursor = actual[actual.length - 1]?.date ?? null;
    const fallbackDays = [...scheduleDays];
    if (fallbackDays.length === 0 && cursor) {
      const key = dayKeyFromDate(cursor);
      if (key) {
        fallbackDays.push(key);
      }
    }
    const today = startOfDay(now);
    const subjectOfficials = officials.filter(
      (official) =>
        sameSubject(official, group.subject) &&
        official.date.getTime() >= today.getTime(),
    );
    const usedOfficials = new Set<string>();
    const futurePlanned: PlannedLesson[] = [];

    for (const lesson of future) {
      const projectedDate = nextMeetingDate(
        cursor,
        fallbackDays,
        now,
      );
      if (projectedDate) {
        cursor = projectedDate;
      }
      const assessment = isAssessmentLesson(lesson);
      const keys = assessment
        ? lessonAssessmentKeys(lesson)
        : new Set<string>();
      const numbered = [...keys].some((key) => NUMBERED_KEY.test(key));
      const official =
        assessment && numbered
          ? findOfficialMatch(keys, subjectOfficials)
          : null;
      let date = projectedDate && projectedDate.getTime() <= semesterEnd ? projectedDate : null;
      let anchored = false;
      if (official && !usedOfficials.has(official.id)) {
        date = startOfDay(official.date);
        anchored = true;
        usedOfficials.add(official.id);
      }
      const planned: PlannedLesson = {
        lesson,
        date,
        projected: true,
        anchored,
      };
      lessons.push(planned);
      futurePlanned.push(planned);
      if (!date) {
        undated.push(planned);
      }
    }

    for (const planned of futurePlanned) {
      if (!planned.projected || !planned.date) {
        continue;
      }
      if (planned.date.getTime() > semesterEnd) {
        continue;
      }
      const lesson = planned.lesson;
      if (!isAssessmentLesson(lesson)) {
        continue;
      }
      const keys = lessonAssessmentKeys(lesson);
      if (findOfficialMatch(keys, subjectOfficials)) {
        continue;
      }
      const subject =
        lesson.disciplineName ??
        lesson.disciplineCode ??
        "Disciplina";
      const title = lesson.title?.trim() || "Avaliação";
      const key =
        [...keys].sort().join("+") ||
        normalizeDay(title).replace(/\s+/g, "") ||
        "avaliacao";
      const id = `lesson|${subjectKey(
        lesson.disciplineCode,
        lesson.disciplineName,
      )}|${key}|${localDateKey(planned.date)}`;
      if (seenProjected.has(id)) {
        continue;
      }
      seenProjected.add(id);
      projectedDeadlines.push({
        id,
        date: planned.date,
        title,
        subject,
        kind: deadlineKindFromText(title),
        projected: true,
        source: "lesson",
      });
    }
  }

  lessons.sort((left, right) => {
    if (!left.date && !right.date) {
      return 0;
    }
    if (!left.date) {
      return 1;
    }
    if (!right.date) {
      return -1;
    }
    return left.date.getTime() - right.date.getTime();
  });

  const seen = new Set<string>();
  const deadlines = [...officials, ...projectedDeadlines].filter(
    (deadline) => {
      const key = `${subjectKey(deadline.subject)}|${normalizeDay(
        deadline.title,
      )}|${localDateKey(deadline.date)}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    },
  );
  deadlines.sort(
    (left, right) =>
      left.date.getTime() - right.date.getTime() ||
      Number(left.projected) - Number(right.projected) ||
      left.title.localeCompare(right.title),
  );

  return { lessons, deadlines, undated };
}

export function allDeadlines(
  data: StudentData,
  now: Date = new Date(),
): Deadline[] {
  return buildAgendaPlan(data, now).deadlines;
}

export function upcomingDeadlines(
  data: StudentData,
  now: Date,
): Deadline[] {
  const start = startOfDay(now);
  return allDeadlines(data, now).filter(
    (deadline) => deadline.date >= start,
  );
}

export function disciplineAverage(
  discipline: DisciplineGrades,
): number | null {
  if (discipline.finalGrade !== null && discipline.finalGrade !== undefined) {
    return discipline.finalGrade;
  }
  const grades = publishedAssessments(discipline)
    .map((assessment) => assessment.grade)
    .filter((grade): grade is number => grade !== null && grade !== undefined);
  if (grades.length === 0) {
    return null;
  }
  return grades.reduce((sum, grade) => sum + grade, 0) / grades.length;
}

export function overallAverage(grades: DisciplineGrades[]): number | null {
  return currentSemesterAverage(grades)?.average ?? null;
}

export type CurrentSemesterAverage = {
  average: number;
  disciplines: number;
};

export function currentSemesterAverage(
  grades: DisciplineGrades[],
): CurrentSemesterAverage | null {
  const values = grades
    .map(disciplineAverage)
    .filter((value): value is number => value !== null);
  if (values.length === 0) {
    return null;
  }
  return {
    average: values.reduce((sum, value) => sum + value, 0) / values.length,
    disciplines: values.length,
  };
}

export function bestDiscipline(
  grades: DisciplineGrades[],
): DisciplineGrades | null {
  let best: DisciplineGrades | null = null;
  let bestValue = Number.NEGATIVE_INFINITY;
  for (const discipline of grades) {
    const value = disciplineAverage(discipline);
    if (value !== null && value > bestValue) {
      best = discipline;
      bestValue = value;
    }
  }
  return best;
}

export type Situation = {
  label: string;
  color: string;
};

export function situation(value: number | null): Situation {
  if (value === null) {
    return { label: "Em andamento", color: "var(--muted)" };
  }
  return value < 6
    ? { label: "Atenção", color: "var(--warn)" }
    : { label: "No caminho", color: "var(--muted)" };
}

export function historyStatus(entry: {
  approved: boolean | null;
  observation: string | null;
}): Situation {
  const observation = normalizeDay(entry.observation);
  if (observation.includes("em curso")) {
    return { label: "Em andamento", color: "var(--muted)" };
  }
  if (entry.approved === true) {
    return { label: "Aprovado", color: "var(--accent)" };
  }
  if (entry.approved === false) {
    return { label: "Reprovado", color: "var(--warn)" };
  }
  if (entry.observation?.trim()) {
    return { label: entry.observation.trim(), color: "var(--muted)" };
  }
  return { label: "—", color: "var(--muted)" };
}

const DISCIPLINAS_CD_1S = [
  "principios de ciencia de dados",
  "algoritmos e introducao a computacao",
  "matematica basica",
  "portugues",
  "ingles",
  "metodologia",
  "gestao agil",
  "economia da informacao",
];

export function ehPrimeiroSemestreCienciaDeDados(data: StudentData): boolean {
  const curso = normalizeDay(data.profile?.course ?? "").trim();
  if (!curso.includes("ciencia de dados")) {
    return false;
  }
  const rotulo = data.profile?.indexes.find((pair) =>
    /semestre|periodo|modulo|termo|serie/.test(normalizeDay(pair.label)),
  );
  if (rotulo) {
    const numero = Number(/\d+/.exec(rotulo.value)?.[0]);
    if (Number.isFinite(numero)) {
      return numero === 1;
    }
  }
  const encerradas = data.history.filter(
    (entry) => !normalizeDay(entry.observation ?? "").includes("em curso"),
  );
  if (encerradas.length > 0) {
    return false;
  }
  const nomes = new Set(
    [...data.grades, ...data.absences, ...data.schedule].map((item) =>
      normalizeDay(item.name).trim(),
    ),
  );
  let encontradas = 0;
  for (const disciplina of DISCIPLINAS_CD_1S) {
    for (const nome of nomes) {
      if (nome.includes(disciplina)) {
        encontradas += 1;
        break;
      }
    }
  }
  return encontradas >= 3;
}
