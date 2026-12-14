import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localDateKey, semesterRange } from "./academic";
import { addDays, startOfDay } from "./format";

const CACHE_KEY = "discens-compromissos";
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
};

export const COMPROMISSOS_VAZIOS: CompromissosApi = {
  items: [],
  configured: false,
  needsReconnect: false,
  loading: false,
  error: null,
  reload: () => undefined,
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

function lerCache(): Compromisso[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as CompromissoBruto[]) : [];
    return Array.isArray(parsed)
      ? parsed
          .map(converter)
          .filter((item): item is Compromisso => item !== null)
      : [];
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
  return `${titulo}|${item.start}`;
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
  cursoElegivel: boolean,
): CompromissosApi {
  const [items, setItems] = useState<Compromisso[]>(lerCache);
  const [configured, setConfigured] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nowRef = useRef(now);
  nowRef.current = now;
  const running = useRef(false);

  const reload = useCallback(async () => {
    if (running.current) {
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

      const status = await invoke<StatusGoogle>("get_google_calendar_status");
      const googleAtivo =
        status.connected && status.canRead && status.importCalendars.length > 0;
      setNeedsReconnect(status.connected && !status.canRead);

      let bruto: CompromissoBruto[] = [];
      let falhaGoogle: string | null = null;
      if (googleAtivo) {
        try {
          bruto = await invoke<CompromissoBruto[]>(
            "buscar_compromissos_google",
            { timeMin, timeMax },
          );
        } catch (failure) {
          falhaGoogle = mensagem(failure);
        }
      }

      let falhaCurso: string | null = null;
      if (cursoElegivel) {
        try {
          const curso = await invoke<CompromissoBruto[]>(
            "buscar_compromissos_curso",
            { timeMin, timeMax },
          );
          bruto = mesclarCompromissos(bruto, curso);
        } catch (failure) {
          falhaCurso = mensagem(failure);
        }
      }

      const ativo = googleAtivo || cursoElegivel;
      setConfigured(ativo);
      if (!ativo) {
        setItems([]);
        setError(null);
        limparCache();
        return;
      }
      gravarCache(bruto);
      setItems(
        bruto
          .map(converter)
          .filter((item): item is Compromisso => item !== null),
      );
      setError(falhaGoogle ?? falhaCurso);
    } catch (failure) {
      const text = mensagem(failure);
      setError(text);
      if (String(failure).includes("GOOGLE_SEM_LEITURA")) {
        setNeedsReconnect(true);
        setConfigured(false);
        setItems([]);
        limparCache();
      }
    } finally {
      running.current = false;
      setLoading(false);
    }
  }, [cursoElegivel]);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), REFRESH_MS);
    const onChange = () => void reload();
    window.addEventListener(EVENTO_GOOGLE_ATUALIZADO, onChange);
    return () => {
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
      reload: () => void reload(),
    }),
    [items, configured, needsReconnect, loading, error, reload],
  );
}
