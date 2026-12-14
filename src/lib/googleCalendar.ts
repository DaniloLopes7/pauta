import type { StudentData } from "../types";
import {
  DAY_KEYS,
  agendaBlocks,
  localDateKey,
  semesterDays,
  semesterRange,
  slotName,
  slotProfessor,
  slotsForDay,
  type DayKey,
} from "./academic";
import { addDays, startOfDay, timeToMinutes } from "./format";

export type GoogleCalendarEvent = {
  summary: string;
  description?: string;
  location?: string;
  start: string;
  end: string;
  allDay: boolean;
  recurrence: string[];
};

const DAY_INDEX: Record<DayKey, number> = {
  seg: 1,
  ter: 2,
  qua: 3,
  qui: 4,
  sex: 5,
  sab: 6,
  dom: 0,
};

const RRULE_DAY: Record<DayKey, string> = {
  seg: "MO",
  ter: "TU",
  qua: "WE",
  qui: "TH",
  sex: "FR",
  sab: "SA",
  dom: "SU",
};

const DAY = 24 * 60 * 60 * 1000;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function localDateTime(date: Date, minutes: number): string {
  const value = new Date(date);
  value.setHours(0, minutes, 0, 0);
  const offset = -value.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  const absolute = Math.abs(offset);
  return `${localDateKey(value)}T${pad(value.getHours())}:${pad(value.getMinutes())}:00${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
}

function firstWeekdayOnOrAfter(start: Date, weekday: number): Date {
  const date = startOfDay(start);
  while (date.getDay() !== weekday) {
    date.setDate(date.getDate() + 1);
  }
  return date;
}

function joinDescription(parts: Array<string | null | undefined>): string | undefined {
  const text = parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join("\n");
  return text || undefined;
}

export function defaultCalendarName(now: Date): string {
  return `Pauta · ${semesterRange(now).label}`;
}

export function buildGoogleCalendarEvents(
  data: StudentData,
  now: Date,
): GoogleCalendarEvent[] {
  const semester = semesterRange(now);
  const semesterStart = startOfDay(semester.start);
  const semesterEnd = startOfDay(semester.end);
  const events: GoogleCalendarEvent[] = [];

  for (const key of DAY_KEYS) {
    const blocks = agendaBlocks(slotsForDay(data.schedule, key));
    for (const block of blocks) {
      const startMinutes = timeToMinutes(block.start);
      const endMinutes = timeToMinutes(block.end);
      if (
        startMinutes === null ||
        endMinutes === null ||
        endMinutes <= startMinutes
      ) {
        continue;
      }
      const first = firstWeekdayOnOrAfter(
        semesterStart,
        DAY_INDEX[key],
      );
      if (first.getTime() > semesterEnd.getTime()) {
        continue;
      }
      const weeks =
        Math.floor((semesterEnd.getTime() - first.getTime()) / DAY / 7) + 1;
      const slot = block.slot;
      const professor = slotProfessor(slot);
      events.push({
        summary: `Aula · ${slotName(slot)}`,
        description: joinDescription([
          slot.code ? `Código: ${slot.code}` : null,
          slot.classLetter ? `Turma: ${slot.classLetter}` : null,
          professor ? `Professor: ${professor}` : null,
          "Exportado pela Pauta",
        ]),
        location: slot.unit ?? undefined,
        start: localDateTime(first, startMinutes),
        end: localDateTime(first, endMinutes),
        allDay: false,
        recurrence: [
          `RRULE:FREQ=WEEKLY;BYDAY=${RRULE_DAY[key]};COUNT=${weeks}`,
        ],
      });
    }
  }

  for (const day of semesterDays(data, now).days) {
    for (const deadline of day.deadlines) {
      const minutes = deadline.date.getHours() * 60 + deadline.date.getMinutes();
      const allDay = minutes === 0;
      events.push({
        summary: `${deadline.kind} · ${deadline.title}`,
        description: joinDescription([
          deadline.subject,
          deadline.projected ? "Data projetada pela Pauta." : null,
        ]),
        start: allDay
          ? localDateKey(deadline.date)
          : localDateTime(deadline.date, minutes),
        end: allDay
          ? localDateKey(addDays(deadline.date, 1))
          : localDateTime(deadline.date, minutes + 60),
        allDay,
        recurrence: [],
      });
    }
  }

  return events;
}
