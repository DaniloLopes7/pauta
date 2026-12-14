import { useCallback, useEffect, useMemo, useState } from "react";
import type { StudentData } from "../types";
import { addDays, startOfDay } from "./format";
import { buildRadar, gradeKeys, type Insight } from "./radar";

const STATE_KEY = "discens-radar-estado";
const GRADES_KEY = "discens-radar-notas";
const DISMISSED = -1;

type Hidden = Record<string, number>;

export type RadarApi = {
  visible: Insight[];
  attentionCount: number;
  hiddenCount: number;
  dismiss: (id: string) => void;
  snooze: (id: string) => void;
  restore: () => void;
  markGradesSeen: () => void;
};

function readHidden(): Hidden {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Hidden) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeHidden(value: Hidden) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(value));
  } catch (error) {
    void error;
  }
}

function readGrades(): Set<string> | null {
  try {
    const raw = localStorage.getItem(GRADES_KEY);
    if (raw === null) {
      return null;
    }
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? new Set(parsed) : null;
  } catch {
    return null;
  }
}

function writeGrades(keys: Iterable<string>) {
  try {
    localStorage.setItem(GRADES_KEY, JSON.stringify([...keys]));
  } catch (error) {
    void error;
  }
}

export function useRadar(data: StudentData | null, now: Date): RadarApi {
  const [hidden, setHidden] = useState<Hidden>(readHidden);
  const [known, setKnown] = useState<Set<string> | null>(readGrades);

  useEffect(() => {
    if (data && known === null) {
      const baseline = new Set(gradeKeys(data));
      writeGrades(baseline);
      setKnown(baseline);
    }
  }, [data, known]);

  const minute = Math.floor(now.getTime() / 60_000);
  const all = useMemo(
    () => (data ? buildRadar(data, new Date(minute * 60_000), { knownGrades: known }) : []),
    [data, known, minute],
  );

  const visible = useMemo(
    () =>
      all.filter((item) => {
        const state = hidden[item.id];
        if (state === undefined) {
          return true;
        }
        return state !== DISMISSED && state <= now.getTime();
      }),
    [all, hidden, now],
  );

  const hiddenCount = all.length - visible.length;
  const attentionCount = visible.filter((item) => item.level !== "info").length;

  const update = useCallback((next: Hidden) => {
    setHidden(next);
    writeHidden(next);
  }, []);

  const dismiss = useCallback(
    (id: string) => update({ ...hidden, [id]: DISMISSED }),
    [hidden, update],
  );

  const snooze = useCallback(
    (id: string) =>
      update({ ...hidden, [id]: addDays(startOfDay(new Date()), 1).getTime() }),
    [hidden, update],
  );

  const restore = useCallback(() => update({}), [update]);

  const markGradesSeen = useCallback(() => {
    if (!data) {
      return;
    }
    const next = new Set([...(known ?? []), ...gradeKeys(data)]);
    if (known && next.size === known.size) {
      return;
    }
    writeGrades(next);
    setKnown(next);
  }, [data, known]);

  return {
    visible,
    attentionCount,
    hiddenCount,
    dismiss,
    snooze,
    restore,
    markGradesSeen,
  };
}
