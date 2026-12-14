import { useCallback, useState } from "react";
import { allDeadlines, semesterRange, type Deadline } from "./academic";
import type { StudentData } from "../types";

const STORAGE_KEY = "discens-entregas-feitas";

function normalizar(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function chaveDaEntrega(deadline: Deadline): string {
  return `${normalizar(deadline.subject)}|${normalizar(deadline.title)}`;
}

export function entregasDoSemestre(data: StudentData, now: Date): Deadline[] {
  const { start, end } = semesterRange(now);
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59);
  return allDeadlines(data, now).filter(
    (deadline) =>
      deadline.kind === "Entrega" && deadline.date >= start && deadline.date <= last,
  );
}

function ler(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

function gravar(keys: Set<string>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...keys]));
  } catch (error) {
    void error;
  }
}

export function useEntregasFeitas() {
  const [feitas, setFeitas] = useState<Set<string>>(ler);

  const alternar = useCallback((key: string) => {
    setFeitas((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      gravar(next);
      return next;
    });
  }, []);

  return { feitas, alternar };
}
