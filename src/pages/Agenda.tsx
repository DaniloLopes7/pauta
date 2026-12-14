import { useMemo, useState } from "react";
import type { StudentData } from "../types";
import {
  type AgendaBlock,
  agendaBlocks,
  localDateKey,
  agendaWeek,
  shortDisciplineName,
  slotMeta,
  upcomingDeadlines,
  weekLabel,
  weekStart,
} from "../lib/academic";
import { useApp } from "../lib/appContext";
import {
  compromissosNoDia,
  compromissosPorDia,
  type Compromisso,
} from "../lib/compromissos";
import {
  chaveDaEntrega,
  entregasDoSemestre,
  useEntregasFeitas,
} from "../lib/entregas";
import {
  addDays,
  clockFromDate,
  formatClock,
  longDate,
  startOfDay,
  timeToMinutes,
  weekdayShort,
} from "../lib/format";
import { Ic } from "../components/Ic";
import { PageHeader } from "../components/PageHeader";
import { SemesterAgenda } from "../components/SemesterAgenda";

type AgendaProps = {
  data: StudentData;
};

function durationLabel(start: string | null, end: string | null): string {
  const from = timeToMinutes(start);
  const to = timeToMinutes(end);
  if (from === null || to === null || to <= from) {
    return "";
  }
  const total = to - from;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return `${hours > 0 ? `${hours} h` : ""}${hours > 0 && rest > 0 ? " " : ""}${rest > 0 ? `${rest} min` : ""}`;
}

export function Agenda({ data }: AgendaProps) {
  const { now, compromissos, navigate } = useApp();
  const week = agendaWeek(data.schedule, now);
  const today = week.find((day) => day.today) ?? null;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected =
    week.find((day) => day.key === selectedKey) ?? today ?? week[0] ?? null;
  const [expanded, setExpanded] = useState(false);
  const { feitas, alternar } = useEntregasFeitas();

  const deadlines = useMemo(() => upcomingDeadlines(data, now), [data, now]);
  const entregas = useMemo(() => {
    const list = entregasDoSemestre(data, now).map((item) => ({
      item,
      key: chaveDaEntrega(item),
    }));
    return [
      ...list.filter((entry) => !feitas.has(entry.key)),
      ...list.filter((entry) => feitas.has(entry.key)),
    ];
  }, [data, now, feitas]);
  const feitasCount = entregas.filter((entry) => feitas.has(entry.key)).length;
  const visible = expanded ? entregas : entregas.slice(0, 8);

  const eventosPorDia = useMemo(
    () => compromissosPorDia(compromissos.items),
    [compromissos.items],
  );
  const proximos = useMemo(() => {
    const today = startOfDay(now);
    return compromissos.items
      .filter((item) =>
        item.allDay ? item.end > today : item.end > now || item.start >= now,
      )
      .sort((left, right) => left.start.getTime() - right.start.getTime());
  }, [compromissos.items, now]);
  const [verTodos, setVerTodos] = useState(false);
  const proximosVisiveis = verTodos ? proximos : proximos.slice(0, 6);

  const monday = weekStart(now);

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const weekBlocks = week.flatMap((day) => agendaBlocks(day.slots));
  const weekMinutes = weekBlocks.reduce((sum, block) => {
    const from = timeToMinutes(block.start);
    const to = timeToMinutes(block.end);
    return from !== null && to !== null && to > from ? sum + (to - from) : sum;
  }, 0);
  const weekEnd = addDays(monday, 7);
  const weekDeadlines = deadlines.filter((item) => item.date < weekEnd).length;

  const selectedBlocks = selected ? agendaBlocks(selected.slots) : [];
  const dayEvents = selected
    ? compromissosNoDia(compromissos.items, selected.date)
    : [];
  const allDayEvents = dayEvents.filter((item) => item.allDay);
  const timedEvents = dayEvents.filter((item) => !item.allDay);
  const dayStartMs = selected ? startOfDay(selected.date).getTime() : 0;
  const entries: Array<
    | { kind: "aula"; at: number; block: AgendaBlock }
    | { kind: "evento"; at: number; event: Compromisso }
  > = [
    ...selectedBlocks.map((block) => ({
      kind: "aula" as const,
      at: timeToMinutes(block.start) ?? 0,
      block,
    })),
    ...timedEvents.map((event) => ({
      kind: "evento" as const,
      at:
        event.start.getTime() <= dayStartMs
          ? 0
          : event.start.getHours() * 60 + event.start.getMinutes(),
      event,
    })),
  ].sort((left, right) => left.at - right.at);
  const isPast = (date: Date) => date < startOfDay(now);
  const lastBlock = selectedBlocks[selectedBlocks.length - 1];
  const dayEnd = lastBlock ? timeToMinutes(lastBlock.end) : null;
  const showDayEnd =
    Boolean(selected?.today) && dayEnd !== null && dayEnd <= nowMinutes;

  return (
    <div className="d-page">
      <PageHeader
        eyebrow={weekLabel(monday, week[week.length - 1]?.date)}
        title="Agenda"
        sub="Aulas e compromissos do dia escolhido, os próximos agendamentos e as entregas do semestre."
      />
      <section className="d-cols d-even">
        <div className="d-col">
          <div className="d-cw" style={{ order: 1 }}>
            <div className="d-card">
              <div className="d-card-h">
                <h2>{selected ? longDate(selected.date) : "Sem horário"}</h2>
                <span className="d-mut">
                  {selectedBlocks.length}{" "}
                  {selectedBlocks.length === 1 ? "aula" : "aulas"}
                  {dayEvents.length > 0
                    ? ` · ${dayEvents.length} ${dayEvents.length === 1 ? "compromisso" : "compromissos"}`
                    : ""}
                </span>
              </div>
              {week.length > 0 ? (
                <div
                  className="d-week"
                  style={{ marginBottom: 18 }}
                  role="group"
                  aria-label="Dias da semana"
                >
                  {week.map((day) => {
                    const blocks = agendaBlocks(day.slots);
                    const eventos = eventosPorDia.get(localDateKey(day.date)) ?? [];
                    return (
                      <button
                        key={day.key}
                        type="button"
                        className={`d-wd${isPast(day.date) ? " d-past" : ""}${day.today ? " d-today" : ""}${blocks.length === 0 && eventos.length === 0 ? " d-none" : ""}`}
                        aria-pressed={selected?.key === day.key}
                        aria-label={`${longDate(day.date)}${day.today ? ", hoje" : ""}`}
                        onClick={() => setSelectedKey(day.key)}
                      >
                        <span className="d-dn">
                          {day.today ? "Hoje" : weekdayShort(day.date)}
                        </span>
                        <span className="d-dd">{day.date.getDate()}</span>
                        <span className="d-dots">
                          {blocks.map((block) => (
                            <i key={block.key} />
                          ))}
                          {eventos.length > 0 ? <i className="d-ev-dot" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <div className="d-tl d-swap" key={selected?.key ?? "vazio"}>
                {entries.length === 0 && allDayEvents.length === 0 ? (
                  <p className="d-mut">Sem aulas ou compromissos neste dia.</p>
                ) : null}
                {allDayEvents.length > 0 ? (
                  <div className="d-allday">
                    {allDayEvents.map((event) => (
                      <span
                        className="d-pill d-watch"
                        key={event.id}
                        title={event.calendarName}
                      >
                        Dia todo · {event.title}
                      </span>
                    ))}
                  </div>
                ) : null}
                {selected
                  ? entries.map((entry) => {
                      if (entry.kind === "evento") {
                        const event = entry.event;
                        const finished =
                          isPast(selected.date) ||
                          (selected.today && event.end.getTime() <= now.getTime());
                        return (
                          <div key={`ev-${event.id}`}>
                            <div className={`d-tl-i d-tl-ev${finished ? " d-done" : ""}`}>
                              <div className="d-tl-t">
                                {clockFromDate(event.start)}
                                <small>{clockFromDate(event.end)}</small>
                              </div>
                              <div className="d-tl-l">
                                <i />
                              </div>
                              <div className="d-tl-c">
                                <b>{event.title}</b>
                                <span>
                                  {event.calendarName}
                                  {event.location ? ` · ${event.location}` : ""}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      }
                      const block = entry.block;
                      const start = timeToMinutes(block.start) ?? 0;
                      const end = timeToMinutes(block.end) ?? 0;
                      let state = "";
                      let status: "done" | "live" | null = null;
                      if (isPast(selected.date)) {
                        state = " d-done";
                        status = "done";
                      } else if (selected.today) {
                        if (end <= nowMinutes) {
                          state = " d-done";
                          status = "done";
                        } else if (start <= nowMinutes) {
                          state = " d-live";
                          status = "live";
                        }
                      }
                      return (
                        <div key={block.key}>
                          <div className={`d-tl-i${state}`}>
                            <div className="d-tl-t">
                              {formatClock(block.start)}
                              <small>{formatClock(block.end)}</small>
                            </div>
                            <div className="d-tl-l">
                              <i />
                            </div>
                            <div className="d-tl-c">
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  gap: 8,
                                  alignItems: "flex-start",
                                }}
                              >
                                <b>
                                  {shortDisciplineName(block.slot.name, block.slot.code)}
                                </b>
                                {status === "done" ? (
                                  <span className="d-pill d-ok">
                                    <Ic name="tick" size={12} />
                                    Concluída
                                  </span>
                                ) : status === "live" ? (
                                  <span className="d-pill d-acc d-live">
                                    Em andamento
                                  </span>
                                ) : null}
                              </div>
                              <span>
                                {slotMeta(block.slot)}
                                {durationLabel(block.start, block.end)
                                  ? ` · ${durationLabel(block.start, block.end)}`
                                  : ""}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  : null}
                {showDayEnd && lastBlock?.end ? (
                  <DayEndRow time={lastBlock.end} />
                ) : null}
              </div>
            </div>
          </div>
          <div className="d-cw" style={{ order: 3 }}>
            <div className="d-card d-stats3">
              <div className="d-stat">
                <span className="d-lab">Aulas na semana</span>
                <b>{weekBlocks.length}</b>
              </div>
              <div className="d-stat">
                <span className="d-lab">Horas em aula</span>
                <b>{Math.round(weekMinutes / 60)} h</b>
              </div>
              <div className="d-stat">
                <span className="d-lab">Entregas e provas</span>
                <b>{weekDeadlines}</b>
              </div>
            </div>
          </div>
          <div className="d-cw" style={{ order: 4 }}>
            <SemesterAgenda data={data} now={now} />
          </div>
        </div>

        <div className="d-col">
          <div className="d-cw" style={{ order: 1 }}>
            <div className="d-card">
              <div className="d-card-h">
                <h2>Próximos agendamentos</h2>
                {compromissos.configured ? (
                  <span className="d-mut d-sm">{proximos.length}</span>
                ) : null}
              </div>
              {compromissos.needsReconnect && compromissos.items.length === 0 ? (
                <>
                  <p className="d-mut">
                    Conecte o Google de novo em Integrações para liberar a
                    leitura dos seus calendários.
                  </p>
                  <button
                    type="button"
                    className="d-btn d-pri"
                    onClick={() => navigate("integracoes")}
                  >
                    Ir para Integrações
                  </button>
                </>
              ) : !compromissos.configured && compromissos.items.length === 0 ? (
                <>
                  <p className="d-mut">
                    Conecte um calendário do Google em Integrações para ver
                    seus compromissos aqui.
                  </p>
                  <button
                    type="button"
                    className="d-btn d-pri"
                    onClick={() => navigate("integracoes")}
                  >
                    Ir para Integrações
                  </button>
                </>
              ) : proximos.length === 0 ? (
                <p className="d-mut">Nenhum compromisso nos próximos dias.</p>
              ) : (
                <div className="d-rows">
                  {proximosVisiveis.map((item) => {
                    const stamp = item.start < startOfDay(now) ? startOfDay(now) : item.start;
                    return (
                      <div className="d-row" key={item.id}>
                        <div className="d-dstamp">
                          <small>{weekdayShort(stamp)}</small>
                          <b>{stamp.getDate()}</b>
                        </div>
                        <div className="d-grow">
                          <div className="d-ttl">{item.title}</div>
                          <div className="d-mut d-sm">
                            {item.allDay
                              ? "Dia todo"
                              : `${clockFromDate(item.start)}–${clockFromDate(item.end)}`}
                            {" · "}
                            {item.calendarName}
                            {item.location ? ` · ${item.location}` : ""}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {proximos.length > 6 ? (
                <button
                  type="button"
                  className="d-link"
                  aria-expanded={verTodos}
                  style={{ marginTop: 8 }}
                  onClick={() => setVerTodos((value) => !value)}
                >
                  {verTodos ? "Mostrar menos" : `Ver todos os ${proximos.length} agendamentos`}
                </button>
              ) : null}
              {compromissos.error ? (
                <div className="d-notice" role="alert" style={{ marginTop: 12 }}>
                  <span className="d-grow">{compromissos.error}</span>
                </div>
              ) : null}
            </div>
          </div>
          <div className="d-cw" style={{ order: 2 }}>
            <div className="d-card">
              <div className="d-card-h">
                <h2>Entregas previstas para o semestre</h2>
                <span className="d-mut d-sm">
                  {feitasCount} de {entregas.length} feitas
                </span>
              </div>
              {entregas.length === 0 ? (
                <p className="d-mut">Nenhuma entrega prevista para o semestre.</p>
              ) : (
                <div className="d-rows">
                  {visible.map(({ item, key }) => {
                    const feita = feitas.has(key);
                    return (
                      <label
                        className={`d-row d-todo${feita ? " d-done" : ""}`}
                        key={key}
                      >
                        <input
                          type="checkbox"
                          checked={feita}
                          onChange={() => alternar(key)}
                        />
                        <div className="d-grow">
                          <div className="d-ttl">{item.title}</div>
                          <div className="d-mut d-sm">
                            {shortDisciplineName(item.subject)}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
              {entregas.length > 8 ? (
                <button
                  type="button"
                  className="d-link"
                  aria-expanded={expanded}
                  style={{ marginTop: 8 }}
                  onClick={() => setExpanded((value) => !value)}
                >
                  {expanded ? "Mostrar menos" : `Ver todas as ${entregas.length} entregas`}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function DayEndRow({ time }: { time: string }) {
  const label = formatClock(time);
  return (
    <div className="d-now" aria-label={`Fim das aulas, ${label}`}>
      <div>{label}</div>
      <div />
      <div className="d-ln" />
    </div>
  );
}
