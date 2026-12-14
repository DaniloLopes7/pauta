import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localDateKey, semesterRange, type SemesterPlan } from "./academic";
import { addDays, startOfDay } from "./format";

const CACHE_KEY = "discens-compromissos";
const CALENDARIO_TURMA = "e9ea30d8dedbb775b65ccd2acdaaaec94200e7032469ad701194d745108c34de@group.calendar.google.com";
const REFRESH_MS = 30 * 60 * 1000;
export const EVENTO_GOOGLE_ATUALIZADO = "discens:google-atualizado";

type CompromissoBruto = {
  id: string;
  calendarId: string;
  calendarName: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  link: string | null;
};

type StatusGoogle = {
  connected: boolean;
  canRead: boolean;
  importCalendars: Array<{ id: string; name: string }>;
};

type GoogleAppointments = {
  items: CompromissoBruto[];
  failedCalendarIds: string[];
  error: string | null;
};

export type Compromisso = {
  id: string;
  calendarId: string;
  calendarName: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  link: string | null;
};

export type CompromissosApi = {
  items: Compromisso[];
  configured: boolean;
  needsReconnect: boolean;
  loading: boolean;
  error: string | null;
  reload: () => void;
  clear: () => void;
};

export const COMPROMISSOS_VAZIOS: CompromissosApi = {
  items: [],
  configured: false,
  needsReconnect: false,
  loading: false,
  error: null,
  reload: () => undefined,
  clear: () => undefined,
};

function parseDia(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

function converter(item: CompromissoBruto): Compromisso | null {
  const start = item.allDay ? parseDia(item.start) : new Date(item.start);
  const end = item.allDay ? parseDia(item.end) : new Date(item.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  return {
    id: `${item.calendarId}|${item.id}|${item.start}`,
    calendarId: item.calendarId,
    calendarName: item.calendarName,
    title: item.title,
    start,
    end: end > start ? end : start,
    allDay: item.allDay,
    location: item.location,
    link: item.link,
  };
}

export function compromissosNoDia(
  items: Compromisso[],
  date: Date,
): Compromisso[] {
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);
  return items
    .filter((item) =>
      item.allDay
        ? item.start < dayEnd && item.end > dayStart
        : item.start < dayEnd && (item.end > dayStart || item.start >= dayStart),
    )
    .sort(
      (left, right) =>
        Number(right.allDay) - Number(left.allDay) ||
        left.start.getTime() - right.start.getTime(),
    );
}

export function compromissosPorDia(
  items: Compromisso[],
): Map<string, Compromisso[]> {
  const map = new Map<string, Compromisso[]>();
  for (const item of items) {
    const first = startOfDay(item.start);
    const lastMoment = item.allDay
      ? addDays(item.end, -1)
      : new Date(Math.max(item.start.getTime(), item.end.getTime() - 1));
    let day = first;
    for (let index = 0; index < 62 && day <= lastMoment; index += 1) {
      const key = localDateKey(day);
      const list = map.get(key);
      if (list) {
        list.push(item);
      } else {
        map.set(key, [item]);
      }
      day = addDays(day, 1);
    }
  }
  for (const list of map.values()) {
    list.sort(
      (left, right) =>
        Number(right.allDay) - Number(left.allDay) ||
        left.start.getTime() - right.start.getTime(),
    );
  }
  return map;
}

export function resumoSemestre(plan: SemesterPlan, eventosPorDia: Map<string, Compromisso[]>) {
  const ids = new Set<string>();
  const course = new Set<string>();
  let classCount = 0;
  let classDays = 0;
  let activeDays = 0;
  let extraClasses = 0;
  for (const day of plan.days) {
    const events = eventosPorDia.get(day.key) ?? [];
    classCount += day.blocks.length;
    if (day.blocks.length) classDays++;
    if (day.blocks.length || events.length) activeDays++;
    if (day.date < plan.semester.start || day.date > plan.semester.end) {
      extraClasses += day.blocks.length;
    }
    for (const event of events) {
      ids.add(event.id);
      if (event.calendarId === CALENDARIO_TURMA) course.add(event.id);
    }
  }
  return { classCount, classDays, activeDays, extraClasses, eventCount: ids.size, courseEvents: course.size };
}

function lerCache(): CompromissoBruto[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as CompromissoBruto[]) : [];
    return Array.isArray(parsed) ? parsed.filter((item) =>
      typeof item?.title === "string" && typeof item.start === "string" &&
      typeof item.end === "string") : [];
  } catch {
    return [];
  }
}

function gravarCache(items: CompromissoBruto[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(items));
  } catch (error) {
    void error;
  }
}

function limparCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch (error) {
    void error;
  }
}

function chaveDoEvento(item: CompromissoBruto): string {
  const titulo = item.title
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const inicio = item.allDay ? NaN : Date.parse(item.start);
  return `${titulo}|${Number.isNaN(inicio) ? item.start : inicio}`;
}

function mesclarCompromissos(
  base: CompromissoBruto[],
  extras: CompromissoBruto[],
): CompromissoBruto[] {
  const vistos = new Set(base.map(chaveDoEvento));
  const saida = [...base];
  for (const item of extras) {
    const chave = chaveDoEvento(item);
    if (vistos.has(chave)) {
      continue;
    }
    vistos.add(chave);
    saida.push(item);
  }
  return saida;
}

function mensagem(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const index = text.indexOf(": ");
  return text.startsWith("GOOGLE_") && index >= 0 ? text.slice(index + 2) : text;
}

export function useCompromissos(
  now: Date,
  cursoElegivel: boolean | null,
): CompromissosApi {
  const [items, setItems] = useState(() => lerCache().map(converter)
    .filter((item): item is Compromisso => item !== null));
  const [configured, setConfigured] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nowRef = useRef(now);
  nowRef.current = now;
  const running = useRef(false);
  const pending = useRef(false);
  const reloadRef = useRef<() => Promise<void>>(async () => undefined);

  const generation = useRef(0);
  const clear = useCallback(() => {
    generation.current++;
    pending.current = false;
    setItems([]);
    limparCache();
    setError(null);
    setConfigured(false);
    setNeedsReconnect(false);
  }, []);

  const reload = useCallback(async () => {
    if (cursoElegivel === null) return;
    const pedido = ++generation.current;
    if (running.current) {
      pending.current = true;
      return;
    }
    running.current = true;
    setLoading(true);
    try {
      const reference = nowRef.current;
      const semester = semesterRange(reference);
      const from = startOfDay(
        semester.start < addDays(reference, -30)
          ? semester.start
          : addDays(reference, -30),
      );
      const limit = addDays(reference, 90);
      const to = addDays(
        startOfDay(semester.end > limit ? semester.end : limit),
        1,
      );
      const timeMin = from.toISOString();
      const timeMax = to.toISOString();

      let selecionados: Set<string> | undefined;
      const buscarGoogle = async (): Promise<GoogleAppointments> => {
        const vazio = { items: [], failedCalendarIds: [], error: null };
        const status = await invoke<StatusGoogle>("get_google_calendar_status");
        if (pedido !== generation.current) return vazio;
        setNeedsReconnect(status.connected && !status.canRead);
        const calendarios = status.connected && status.canRead ? status.importCalendars : [];
        selecionados = new Set(calendarios.map((cal) => cal.id));
        return selecionados.size
          ? invoke<GoogleAppointments>("buscar_compromissos_google", { timeMin, timeMax })
          : vazio;
      };
      const [google, curso] = await Promise.allSettled([
        buscarGoogle(),
        cursoElegivel
          ? invoke<CompromissoBruto[]>("buscar_compromissos_curso", { timeMin, timeMax })
          : Promise.resolve([] as CompromissoBruto[]),
      ]);
      if (pedido !== generation.current) return;
      const falha = [google, curso].find((result) => result.status === "rejected");
      const parcial = google.status === "fulfilled" ? google.value.error : null;
      const anterior = falha || parcial ? lerCache() : [];
      if (google.status === "rejected" && String(google.reason).includes("GOOGLE_SEM_LEITURA")) {
        selecionados = new Set();
        setNeedsReconnect(true);
      }
      const manter = google.status === "fulfilled" ? new Set(google.value.failedCalendarIds) : selecionados;
      const anteriores = anterior.filter((item) =>
        manter?.has(item.calendarId) ?? item.calendarId !== CALENDARIO_TURMA,
      );
      setConfigured(cursoElegivel || Boolean(selecionados?.size) || anteriores.length > 0);
      const bruto = mesclarCompromissos(
        google.status === "fulfilled" ? [...google.value.items, ...anteriores] : anteriores,
        curso.status === "fulfilled" ? curso.value
          : anterior.filter((item) => item.calendarId === CALENDARIO_TURMA),
      );
      if (bruto.length) gravarCache(bruto);
      else limparCache();
      setItems(
        bruto
          .map(converter)
          .filter((item): item is Compromisso => item !== null),
      );
      setError(falha ? mensagem(falha.reason) : parcial);
    } catch (failure) {
      if (pedido !== generation.current) return;
      const text = mensagem(failure);
      setError(text);
    } finally {
      running.current = false;
      setLoading(false);
      if (pending.current) {
        pending.current = false;
        void reloadRef.current();
      }
    }
  }, [cursoElegivel]);
  reloadRef.current = reload;

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), REFRESH_MS);
    const onChange = () => void reload();
    window.addEventListener(EVENTO_GOOGLE_ATUALIZADO, onChange);
    return () => {
      generation.current++;
      pending.current = false;
      window.clearInterval(timer);
      window.removeEventListener(EVENTO_GOOGLE_ATUALIZADO, onChange);
    };
  }, [reload]);

  return useMemo(
    () => ({
      items,
      configured,
      needsReconnect,
      loading,
      error,
      clear,
      reload: () => void reload(),
    }),
    [items, configured, needsReconnect, loading, error, reload, clear],
  );
}
