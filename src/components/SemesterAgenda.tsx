import { useMemo, useState } from "react";
import type { AgendaBlock, SemesterDay } from "../lib/academic";
import type { StudentData } from "../types";
import { Modal } from "./Modal";
import { Ic } from "./Ic";
import { useApp } from "../lib/appContext";
import { compromissosPorDia, resumoSemestre, type Compromisso } from "../lib/compromissos";
import { hashString } from "../lib/hash";
import {
  ehPrimeiroSemestreCienciaDeDados,
  localDateKey,
  semesterDays,
  shortDisciplineName,
  slotMeta,
  slotName,
} from "../lib/academic";
import { clockFromDate, formatClock, longDate, monthLong } from "../lib/format";

type SemesterAgendaProps = {
  data: StudentData;
  now: Date;
};

type MonthGroup = {
  key: string;
  label: string;
  days: SemesterDay[];
};

const WEEKDAY_HEADERS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function blockTime(block: AgendaBlock): string {
  const start = formatClock(block.start);
  const end = formatClock(block.end);
  if (start === "—") {
    return "—";
  }
  return end === "—" ? start : `${start}–${end}`;
}

function hasProgram(day: SemesterDay, events: Compromisso[]): boolean {
  return day.blocks.length > 0 || events.length > 0;
}

function eventTime(event: Compromisso): string {
  return event.allDay
    ? "Dia todo"
    : `${clockFromDate(event.start)}–${clockFromDate(event.end)}`;
}

function plural(value: number, one: string, many: string): string {
  return value === 1 ? one : many;
}

function dayAriaLabel(day: SemesterDay, events: Compromisso[]): string {
  const parts = [longDate(day.date)];
  if (!hasProgram(day, events)) parts.push("Sem aulas nem compromissos");
  if (day.blocks.length > 0) {
    parts.push(
      `${day.blocks.length} ${plural(day.blocks.length, "aula", "aulas")}`,
    );
  }
  if (events.length > 0) {
    parts.push(
      `${events.length} ${plural(events.length, "compromisso", "compromissos")}`,
    );
  }
  if (day.today) {
    parts.push("Hoje");
  }
  return `${parts.join(". ")}.`;
}

type Tom = "aula" | "compromisso";

type Item = {
  id: string;
  tom: Tom;
  at: number;
  chip: string;
  hora: string;
  titulo: string;
  dica?: string;
  nota?: string;
};

function minutesOf(value: string | null): number {
  const match = value?.match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

function chaveData(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function itensDoDia(day: SemesterDay, events: Compromisso[]): Item[] {
  const dayStart = new Date(
    day.date.getFullYear(),
    day.date.getMonth(),
    day.date.getDate(),
  ).getTime();
  const aulas: Item[] = day.blocks.map((block) => {
    const inicio = formatClock(block.start);
    return {
      id: `a-${block.key}`,
      tom: "aula",
      at: minutesOf(block.start),
      chip: inicio === "—" ? "" : inicio,
      hora: blockTime(block),
      titulo: shortDisciplineName(block.slot.name, block.slot.code),
      dica: slotName(block.slot),
      nota: slotMeta(block.slot),
    };
  });
  const compromissos: Item[] = events.map((event) => {
    const comecouAntes = event.start.getTime() <= dayStart;
    return {
      id: `e-${event.id}`,
      tom: "compromisso",
      at: event.allDay
        ? -1
        : comecouAntes
          ? 0
          : event.start.getHours() * 60 + event.start.getMinutes(),
      chip: event.allDay || comecouAntes ? "" : clockFromDate(event.start),
      hora: eventTime(event),
      titulo: event.title,
      nota: `${event.calendarName}${event.location ? ` · ${event.location}` : ""}`,
    };
  });
  return [...aulas, ...compromissos].sort(
    (left, right) =>
      left.at - right.at || left.titulo.localeCompare(right.titulo),
  );
}

function contagem(itens: Item[]): string {
  if (itens.length === 0) {
    return "Sem aulas nem compromissos";
  }
  const aulas = itens.filter((item) => item.tom === "aula").length;
  const outros = itens.length - aulas;
  const partes: string[] = [];
  if (aulas > 0) {
    partes.push(`${aulas} ${plural(aulas, "aula", "aulas")}`);
  }
  if (outros > 0) {
    partes.push(`${outros} ${plural(outros, "compromisso", "compromissos")}`);
  }
  return partes.join(" e ");
}

function codigoDeComparacao(items: object[]): string {
  const rows = items.map((item) => JSON.stringify(item, Object.keys(item).sort()));
  return hashString(JSON.stringify(rows)).toString(16).padStart(8, "0");
}

function DadosDoSemestre({ data, now }: SemesterAgendaProps) {
  const horarios = useMemo(() => codigoDeComparacao(data.schedule), [data.schedule]);
  const aulas = useMemo(() => codigoDeComparacao(data.lessons), [data.lessons]);
  return (
    <>
      <div>Atualização do SIGA (UTC) · {data.fetchedAt}</div>
      <div>Dia local · {localDateKey(now)} · {Intl.DateTimeFormat().resolvedOptions().timeZone}</div>
      <div>Horários · {data.schedule.length} registros · código {horarios}</div>
      <div>Conteúdos · {data.lessons.length} registros · código {aulas}</div>
      {data.errors.length > 0 && <div>Falhas na atualização do SIGA · {data.errors.length}</div>}
    </>
  );
}

export function SemesterAgenda({ data, now }: SemesterAgendaProps) {
  const [open, setOpen] = useState(false);
  const plan = useMemo(() => semesterDays(data, now), [data, now]);
  const { compromissos } = useApp();
  const eventosPorDia = useMemo(
    () => compromissosPorDia(compromissos.items),
    [compromissos.items],
  );
  const eventsOf = (day: SemesterDay) => eventosPorDia.get(day.key) ?? [];

  const { classCount, activeDays, eventCount, courseEvents, classDays, extraClasses } =
    useMemo(() => resumoSemestre(plan, eventosPorDia), [plan, eventosPorDia]);
  const months = useMemo(() => {
    const groups: MonthGroup[] = [];
    for (const day of plan.days) {
      const key = `${day.date.getFullYear()}-${day.date.getMonth()}`;
      const last = groups[groups.length - 1];
      if (last?.key === key) {
        last.days.push(day);
      } else {
        groups.push({
          key,
          label: `${monthLong(day.date)} ${day.date.getFullYear()}`,
          days: [day],
        });
      }
    }
    return groups;
  }, [plan]);

  const todayIndex = useMemo(
    () =>
      months.findIndex((month) => month.days.some((day) => day.today)),
    [months],
  );

  const initialIndex = useMemo(() => {
    if (todayIndex >= 0) {
      return todayIndex;
    }
    const first = plan.days[0];
    if (first && now < first.date) {
      return 0;
    }
    return Math.max(0, months.length - 1);
  }, [todayIndex, months.length, plan.days, now]);

  const [monthIndex, setMonthIndex] = useState(initialIndex);
  const [selectedKey, setSelectedKey] = useState(() => {
    const today = plan.days.find((day) => day.today);
    return today?.key ?? months[initialIndex]?.days[0]?.key ?? "";
  });

  const activeIndex = Math.max(
    0,
    Math.min(monthIndex, months.length - 1),
  );
  const activeMonth = months[activeIndex];
  const selectedDay =
    plan.days.find((day) => day.key === selectedKey) ?? activeMonth?.days[0];

  const start = plan.semester.start.getTime();
  const end = plan.semester.end.getTime();
  const progress =
    end > start
      ? Math.min(100, Math.max(0, ((now.getTime() - start) / (end - start)) * 100))
      : 0;

  const diaPorData = useMemo(
    () => new Map(plan.days.map((day) => [chaveData(day.date), day])),
    [plan.days],
  );
  const cells: Array<{ date: Date; day: SemesterDay | null; fora: boolean }> =
    [];
  if (activeMonth) {
    const firstDate = activeMonth.days[0].date;
    const year = firstDate.getFullYear();
    const month = firstDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const leading = (new Date(year, month, 1).getDay() + 6) % 7;
    const total = Math.ceil((leading + daysInMonth) / 7) * 7;
    for (let index = 0; index < total; index += 1) {
      const date = new Date(year, month, 1 - leading + index);
      cells.push({
        date,
        day: diaPorData.get(chaveData(date)) ?? null,
        fora: date.getMonth() !== month,
      });
    }
  }
  const itensSelecionados = selectedDay
    ? itensDoDia(selectedDay, eventsOf(selectedDay))
    : [];

  function changeMonth(delta: number) {
    const next = Math.max(
      0,
      Math.min(months.length - 1, activeIndex + delta),
    );
    const month = months[next];
    if (!month) {
      return;
    }
    setMonthIndex(next);
    if (!month.days.some((day) => day.key === selectedKey)) {
      const first = month.days[0];
      if (first) {
        setSelectedKey(first.key);
      }
    }
  }

  function goToday() {
    if (todayIndex < 0) {
      return;
    }
    const month = months[todayIndex];
    const today = month?.days.find((day) => day.today);
    if (!month || !today) {
      return;
    }
    setMonthIndex(todayIndex);
    setSelectedKey(today.key);
  }

  return (
    <>
      <div className="card agenda-card semester-card">
        <div className="home-card-head">
          <div>
            <div className="section-title">Agenda do semestre</div>
            <div className="mut sm">{plan.semester.label}</div>
          </div>
          <button
            className="text-link"
            type="button"
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
          >
            Abrir →
          </button>
        </div>
        <div className="semester-facts">
          <div className="semester-fact">
            <div className="semester-fact-value">{classCount}</div>
            <div className="mut sm">{plural(classCount, "aula", "aulas")}</div>
          </div>
          <div className="semester-fact">
            <div className="semester-fact-value">{eventCount}</div>
            <div className="mut sm">
              {plural(eventCount, "compromisso", "compromissos")}
            </div>
          </div>
          <div className="semester-fact">
            <div className="semester-fact-value">{activeDays}</div>
            <div className="mut sm">
              {plural(activeDays, "dia ativo", "dias ativos")}
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        wide
        title="Agenda do semestre"
        subtitle={`${plan.semester.label} · ${activeDays} ${plural(
          activeDays,
          "dia com programação",
          "dias com programação",
        )}`}
      >
        <div className="semester-progress">
          <div className="semester-progress-head">
            <span className="mut sm">{plan.semester.label}</span>
            <span className="mut sm">{Math.round(progress)}%</span>
          </div>
          <div
            className="semester-track"
            role="progressbar"
            aria-label="Progresso do semestre"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress)}
          >
            <div
              className="semester-track-fill"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
        <div className="evc">
          <div className="evc-toolbar">
            <button
              className="evc-icon"
              type="button"
              aria-label="Mês anterior"
              disabled={activeIndex <= 0}
              onClick={() => changeMonth(-1)}
            >
              <Ic name="back" size={18} />
            </button>
            <h3 className="evc-title">
              {activeMonth?.label ?? plan.semester.label}
            </h3>
            <button
              className="evc-icon"
              type="button"
              aria-label="Próximo mês"
              disabled={activeIndex >= months.length - 1}
              onClick={() => changeMonth(1)}
            >
              <Ic name="chev" size={18} />
            </button>
            <button
              className="evc-today"
              type="button"
              disabled={todayIndex < 0}
              onClick={goToday}
            >
              Hoje
            </button>
          </div>

          <div className="evc-layout">
            <div className="evc-month">
              <div className="evc-weekdays" aria-hidden="true">
                {WEEKDAY_HEADERS.map((label) => (
                  <span key={label}>{label}</span>
                ))}
              </div>
              <div
                className="evc-grid"
                role="group"
                aria-label={`Calendário de ${
                  activeMonth?.label ?? plan.semester.label
                }`}
              >
                {cells.map(({ date, day, fora }) => {
                  const classe = `evc-cell${fora ? " is-outside" : ""}${
                    day?.today ? " is-today" : ""
                  }${day && day.key === selectedDay?.key ? " is-selected" : ""}`;
                  if (!day) {
                    return (
                      <span
                        className={`${classe} is-off`}
                        key={chaveData(date)}
                        aria-hidden="true"
                      >
                        <span className="evc-date">{date.getDate()}</span>
                      </span>
                    );
                  }
                  const dayEvents = eventsOf(day);
                  const itens = itensDoDia(day, dayEvents);
                  const sobra = Math.max(0, itens.length - 3);
                  const visiveis = itens.slice(0, sobra > 0 ? 2 : 3);
                  const temAula = itens.some((item) => item.tom === "aula");
                  const temCompromisso = itens.some(
                    (item) => item.tom === "compromisso",
                  );
                  return (
                    <button
                      className={classe}
                      type="button"
                      key={day.key}
                      aria-label={dayAriaLabel(day, dayEvents)}
                      aria-pressed={day.key === selectedDay?.key}
                      aria-current={day.today ? "date" : undefined}
                      onClick={() => {
                        setSelectedKey(day.key);
                        if (fora) {
                          const destino = months.findIndex((month) =>
                            month.days.some((item) => item.key === day.key),
                          );
                          if (destino >= 0) {
                            setMonthIndex(destino);
                          }
                        }
                      }}
                    >
                      <span className="evc-date">{date.getDate()}</span>
                      <span className="evc-chips" aria-hidden="true">
                        {visiveis.map((item) => (
                          <span
                            className={`evc-chip is-${item.tom}`}
                            key={item.id}
                          >
                            {item.chip ? `${item.chip} ` : ""}
                            {item.titulo}
                          </span>
                        ))}
                        {sobra > 0 ? (
                          <span className="evc-more">+{sobra + 1} mais</span>
                        ) : null}
                      </span>
                      <span className="evc-dots" aria-hidden="true">
                        {temAula ? <span className="evc-dot is-aula" /> : null}
                        {temCompromisso ? (
                          <span className="evc-dot is-compromisso" />
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="evc-legend" aria-hidden="true">
                <span>
                  <span className="evc-dot is-aula" />
                  Aulas
                </span>
                <span>
                  <span className="evc-dot is-compromisso" />
                  Compromissos
                </span>
              </div>
            </div>

            <section
              className="evc-panel"
              aria-live="polite"
              aria-label="Programação do dia selecionado"
            >
              {selectedDay ? (
                <>
                  <header className="evc-panel-head">
                    <div className="evc-panel-row">
                      <h3 className="evc-panel-title">
                        {longDate(selectedDay.date)}
                      </h3>
                      {selectedDay.today ? (
                        <span className="evc-pill">Hoje</span>
                      ) : null}
                    </div>
                    <p className="evc-panel-count">
                      {contagem(itensSelecionados)}
                    </p>
                  </header>
                  {itensSelecionados.length > 0 ? (
                    <ul className="evc-list">
                      {itensSelecionados.map((item) => (
                        <li className="evc-item" key={item.id}>
                          <span
                            className={`evc-swatch is-${item.tom}`}
                            aria-hidden="true"
                          />
                          <div className="evc-item-body">
                            <span className="evc-time">{item.hora}</span>
                            <span className="evc-item-title" title={item.dica}>
                              {item.titulo}
                            </span>
                            {item.nota ? (
                              <span className="evc-item-note">{item.nota}</span>
                            ) : null}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="evc-empty">
                      Nada marcado para este dia.
                    </div>
                  )}
                </>
              ) : (
                <div className="evc-empty">Nenhum dia selecionado.</div>
              )}
            </section>
          </div>
        </div>
        <details className="mut sm">
          <summary>Conferir contagem entre aparelhos</summary>
          <DadosDoSemestre data={data} now={now} />
          <div>Dias com aula · {classDays} · Dias só com compromissos · {activeDays - classDays}</div>
          <div>Aulas fora do período regular · {extraClasses}</div>
          <div>Agenda da turma · {ehPrimeiroSemestreCienciaDeDados(data) ? "habilitada" : "desabilitada"} · {courseEvents} compromissos exibidos</div>
          {compromissos.loading && <div>Atualizando compromissos…</div>}
          {compromissos.error && <div>Falha ao atualizar compromissos. Alguns dados podem vir do cache.</div>}
        </details>
      </Modal>
    </>
  );
}
