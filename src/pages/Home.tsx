import { useCallback, useMemo, useState } from "react";
import type { StudentData } from "../types";
import {
  absenceSummary,
  agendaBlocks,
  dayKeyFromDate,
  dayLabel,
  nextClass,
  overallAverage,
  relativeDayLabel,
  shortDisciplineName,
  slotMeta,
  slotName,
  slotsForDay,
  upcomingDeadlines,
  displayWeekStart,
  weekLabel,
  weekOverview,
  type Screen,
  type WeekDay,
} from "../lib/academic";
import { absenceColor, absenceState } from "../lib/absenceState";
import { useApp } from "../lib/appContext";
import {
  addDays,
  firstName,
  formatClock,
  formatGrade,
  greeting,
  longDate,
  parseDate,
  shortDate,
  startOfDay,
  timeToMinutes,
  weekdayShort,
} from "../lib/format";
import { useDismiss } from "../lib/hooks";
import { HOME_CARDS, type HomeCardKey } from "../lib/prefs";
import { Bar, Collapse } from "../components/Bar";
import { Ic } from "../components/Ic";
import { PageHeader } from "../components/PageHeader";
import { Seg } from "../components/Seg";

type HomeProps = {
  data: StudentData;
};

type Attention = {
  tone: "urg" | "watch" | "info";
  title: string;
  text: string;
  screen: Screen;
};

function untilLabel(target: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((target.getTime() - now.getTime()) / 60000));
  if (minutes < 60) {
    return `em ${minutes} min`;
  }
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest > 0 ? `em ${hours} h ${rest} min` : `em ${hours} h`;
  }
  const days = Math.round(minutes / (24 * 60));
  return `em ${days} ${days === 1 ? "dia" : "dias"}`;
}

function daysUntil(date: Date, now: Date): number {
  return Math.round(
    (startOfDay(date).getTime() - startOfDay(now).getTime()) / 86400000,
  );
}

function dueText(days: number): string {
  if (days <= 0) {
    return "hoje";
  }
  return days === 1 ? "amanhã" : `em ${days} dias`;
}

function dueClass(days: number): string {
  return days <= 2 ? " d-urg" : days <= 7 ? " d-soon" : "";
}

function dayBlocks(data: StudentData, date: Date) {
  const key = dayKeyFromDate(date);
  return key ? agendaBlocks(slotsForDay(data.schedule, key)) : [];
}

export function Home({ data }: HomeProps) {
  const { now, navigate, prefs, updatePrefs, radar } = useApp();
  const [tab, setTab] = useState<"materiais" | "aulas">(
    data.materials.length > 0 ? "materiais" : "aulas",
  );
  const [custOpen, setCustOpen] = useState(false);
  const closeCust = useCallback(() => setCustOpen(false), []);
  useDismiss(custOpen, closeCust, ".d-anchor");

  const summary = absenceSummary(data.absences);
  const upcoming = nextClass(data.schedule, now);
  const deadlines = upcomingDeadlines(data, now);
  const week = weekOverview(data.schedule, now);
  const todayWeek = week.find((day) => day.today) ?? null;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedDay: WeekDay | null =
    week.find((day) => day.key === selectedKey) ??
    todayWeek ??
    week.find((day) => day.blocks.length > 0) ??
    week[0] ??
    null;
  const nextWeek = week.length > 0 && week[0].date > startOfDay(now);
  const average = overallAverage(data.grades);
  const name = firstName(data.profile?.name);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const todayBlocks = dayBlocks(data, now);
  const doneToday = todayBlocks.filter(
    (block) => (timeToMinutes(block.end) ?? 0) <= nowMinutes,
  );
  const tomorrowBlocks = dayBlocks(data, addDays(now, 1));
  const heroBlock = upcoming
    ? dayBlocks(data, upcoming.date).find(
        (block) => block.start === upcoming.slot.start,
      )
    : null;

  const ranked = useMemo(
    () =>
      summary.infos
        .map((info) => ({ info, state: absenceState(info) }))
        .sort((left, right) => right.info.ratio - left.info.ratio),
    [summary.infos],
  );

  const attention = useMemo<Attention[]>(
    () =>
      radar.visible
        .filter((item) => item.kind !== "novidade")
        .slice(0, 3)
        .map((item) => ({
          tone:
            item.level === "urgente"
              ? "urg"
              : item.level === "atencao"
                ? "watch"
                : "info",
          title: item.title,
          text: item.detail.split(/(?<=\.)\s/)[0],
          screen: item.screen,
        })),
    [radar.visible],
  );

  const open = (key: HomeCardKey) => !prefs.hidden[key];
  const toggleCard = (key: HomeCardKey) =>
    updatePrefs({ hidden: { ...prefs.hidden, [key]: !prefs.hidden[key] } });
  const hiddenCount = HOME_CARDS.filter((card) => prefs.hidden[card.key]).length;

  const sub =
    attention.length > 0
      ? attention[0].tone === "urg"
        ? attention[0].title.endsWith(".")
          ? attention[0].title
          : `${attention[0].title}.`
        : "Veja o que merece atenção hoje."
      : "Tudo em dia por aqui.";

  const customize = (
    <span className="d-anchor d-only-desk">
      <button
        type="button"
        className="d-chip"
        aria-haspopup="dialog"
        aria-expanded={custOpen}
        onClick={() => setCustOpen((value) => !value)}
      >
        <Ic name="sliders" size={16} />
        Personalizar
        {hiddenCount > 0 ? <span className="d-n">{hiddenCount}</span> : null}
      </button>
      {custOpen ? (
        <div className="d-fpop d-cust" role="dialog" aria-label="Cartões do início">
          <div className="d-ph2" style={{ padding: "0 0 6px" }}>
            Cartões do início
          </div>
          {HOME_CARDS.map((card) => (
            <button
              key={card.key}
              type="button"
              className="d-switch"
              role="switch"
              aria-checked={open(card.key)}
              style={{
                width: "100%",
                justifyContent: "space-between",
                minHeight: 42,
                color: "var(--text)",
              }}
              onClick={() => toggleCard(card.key)}
            >
              {card.label}
              <span className="d-sw" />
            </button>
          ))}
          <div className="d-facts" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="d-btn d-sm2"
              onClick={() => updatePrefs({ hidden: {} })}
            >
              Mostrar todos
            </button>
          </div>
        </div>
      ) : null}
    </span>
  );

  const hero = (
    <div className="d-card d-hero">
      <div>
        <div className="d-kicker">
          Próxima aula
          {upcoming ? (
            <span className="d-cd">
              {relativeDayLabel(upcoming.date, now).toLowerCase()} ·{" "}
              {untilLabel(upcoming.date, now)}
            </span>
          ) : null}
        </div>
        <h2>{upcoming ? slotName(upcoming.slot) : "Sem aulas por perto"}</h2>
        {upcoming ? (
          <div className="d-meta">
            <div>
              <Ic name="clock" size={16} />
              {formatClock(heroBlock?.start ?? upcoming.slot.start)} às{" "}
              {formatClock(heroBlock?.end ?? upcoming.slot.end)}
            </div>
            <div>
              <Ic name="user" size={16} />
              {slotMeta(upcoming.slot)}
            </div>
          </div>
        ) : (
          <p className="d-mut">Seu horário não tem aulas nos próximos dias.</p>
        )}
        <div className="d-hero-act">
          <button
            type="button"
            className="d-btn d-sm2"
            onClick={() => navigate("agenda")}
          >
            Ver na agenda
          </button>
          <button
            type="button"
            className="d-btn d-sm2"
            onClick={() => navigate("materiais")}
          >
            Materiais
          </button>
        </div>
      </div>
      <div className="d-today-col">
        <div className="d-kicker">
          Hoje ·{" "}
          {todayBlocks.length === 0
            ? "sem aulas"
            : `${doneToday.length} de ${todayBlocks.length} concluídas`}
        </div>
        {todayBlocks.map((block) => {
          const done = (timeToMinutes(block.end) ?? 0) <= nowMinutes;
          return (
            <div className={`d-mini${done ? " d-done" : ""}`} key={block.key}>
              <span className="d-t">{formatClock(block.start)}</span>
              {done ? (
                <span className="d-ck">
                  <Ic name="tick" size={16} />
                </span>
              ) : null}
              <span className="d-nm">
                {shortDisciplineName(block.slot.name, block.slot.code)}
              </span>
            </div>
          );
        })}
        {tomorrowBlocks.length > 0 ? (
          <>
            <div className="d-kicker" style={{ marginTop: 6 }}>
              Amanhã
            </div>
            {tomorrowBlocks.map((block) => (
              <div className="d-mini" key={block.key}>
                <span className="d-t">{formatClock(block.start)}</span>
                <span className="d-nm">
                  {shortDisciplineName(block.slot.name, block.slot.code)}
                </span>
              </div>
            ))}
          </>
        ) : null}
      </div>
    </div>
  );

  const attentionCard = (
    <div className="d-card">
      <div className="d-card-h">
        <h2>Precisa de atenção</h2>
      </div>
      {attention.length > 0 ? (
        <div className="d-att">
          {attention.map((item) => (
            <button
              key={item.title}
              type="button"
              className={`d-att-i d-${item.tone}`}
              onClick={() => navigate(item.screen)}
            >
              <div>
                <b>{item.title}</b>
                <span>{item.text}</span>
              </div>
              <Ic name="chev" size={16} />
            </button>
          ))}
        </div>
      ) : (
        <p className="d-mut">
          Nenhuma entrega próxima, falta no limite ou nota abaixo de 6,0.
        </p>
      )}
    </div>
  );

  const resumoCard = (
    <div className="d-card">
      <div className="d-card-h">
        <h2>Resumo do semestre</h2>
      </div>
      <div className="d-srows">
        <button
          type="button"
          className="d-srow"
          onClick={() => navigate("faltas")}
        >
          <span className="d-lab">Faltas</span>
          <span className="d-val">
            {summary.total}
            {summary.missing === 0 ? (
              <small> de {summary.allowed}</small>
            ) : null}
          </span>
          {summary.missing === 0 ? (
            <Bar
              pct={summary.allowed > 0 ? (summary.total / summary.allowed) * 100 : 0}
            />
          ) : null}
          <span className="d-hint">
            {summary.missing > 0
              ? "Atualize os dados para calcular o limite."
              : summary.attention > 0
                ? `Restam ${summary.left}. ${summary.attention} ${summary.attention === 1 ? "matéria" : "matérias"} em atenção.`
                : `Restam ${summary.left}. Nenhuma matéria em risco.`}
          </span>
        </button>
        <button
          type="button"
          className="d-srow"
          onClick={() => navigate("notas")}
        >
          <span className="d-lab">Média geral</span>
          <span className="d-val">
            {formatGrade(average)}
            {average !== null ? <small> de 10</small> : null}
          </span>
          {average !== null ? <Bar pct={average * 10} mark={60} /> : null}
          <span className="d-hint">
            {average !== null
              ? "O traço marca a meta de 6,0."
              : "Sem notas publicadas ainda."}
          </span>
        </button>
        <button
          type="button"
          className="d-srow"
          onClick={() => navigate("agenda")}
        >
          <span className="d-lab">Entregas e provas</span>
          <span className="d-val">
            {deadlines.length}
            <small> {deadlines.length === 1 ? "prevista" : "previstas"}</small>
          </span>
          <span className="d-hint">
            {deadlines[0]
              ? `Próxima: ${shortDate(deadlines[0].date)}`
              : "Nenhuma entrega próxima."}
          </span>
        </button>
      </div>
    </div>
  );

  const semanaCard = (
    <div className="d-card">
      <div className="d-card-h">
        <div>
          <h2>{nextWeek ? "Próxima semana" : "Esta semana"}</h2>
          <div className="d-mut d-sm">
            {week.length > 0
              ? weekLabel(displayWeekStart(data.schedule, now), week[week.length - 1]?.date)
              : "Sem horário carregado"}
          </div>
        </div>
        <button type="button" className="d-link" onClick={() => navigate("agenda")}>
          Abrir agenda <Ic name="chev" size={14} />
        </button>
      </div>
      {week.length > 0 ? (
        <>
          <div className="d-week" role="group" aria-label="Dias da semana">
            {week.map((day) => (
              <button
                key={day.key}
                type="button"
                className={`d-wd${day.today ? " d-today" : ""}${day.blocks.length === 0 ? " d-none" : ""}${day.date < startOfDay(now) ? " d-past" : ""}`}
                aria-pressed={selectedDay?.key === day.key}
                aria-label={`${longDate(day.date)}, ${day.blocks.length === 0 ? "sem aula" : day.blocks.length === 1 ? "1 aula" : `${day.blocks.length} aulas`}`}
                onClick={() => setSelectedKey(day.key)}
              >
                <span className="d-dn">{dayLabel(day.key)}</span>
                <span className="d-dd">{day.date.getDate()}</span>
                <span className="d-dots">
                  {day.blocks.map((block) => (
                    <i key={block.key} />
                  ))}
                </span>
              </button>
            ))}
          </div>
          {selectedDay ? (
            <div className="d-swap d-wk-day" key={selectedDay.key}>
              <div className="d-dh" style={{ margin: "0 0 8px" }}>
                {longDate(selectedDay.date)}
              </div>
              <div className="d-rows d-wk-list">
                {selectedDay.blocks.length > 0 ? (
                  selectedDay.blocks.map((block) => {
                    const done =
                      selectedDay.date < startOfDay(now) ||
                      (selectedDay.today &&
                        (timeToMinutes(block.end) ?? 0) <= nowMinutes);
                    return (
                      <div className="d-row d-wk-item" key={block.key}>
                        <div className="d-grow">
                          <div className="d-ttl">
                            {shortDisciplineName(block.slot.name, block.slot.code)}
                          </div>
                          <div className="d-mut d-sm">{slotMeta(block.slot)}</div>
                        </div>
                        <span className="d-mut d-sm d-wk-time">
                          {done ? (
                            <span className="d-ck">
                              <Ic name="tick" size={14} />{" "}
                            </span>
                          ) : null}
                          {formatClock(block.start)} – {formatClock(block.end)}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <p className="d-mut">Sem aulas neste dia.</p>
                )}
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <p className="d-mut">Sem aulas nesta semana.</p>
      )}
    </div>
  );

  const entregasCard = (
    <div className="d-card">
      <div className="d-card-h">
        <h2>Próximas entregas</h2>
        <button type="button" className="d-link" onClick={() => navigate("agenda")}>
          Ver todas <Ic name="chev" size={14} />
        </button>
      </div>
      <div className="d-rows">
        {deadlines.length > 0 ? (
          deadlines.slice(0, 3).map((deadline) => {
            const days = daysUntil(deadline.date, now);
            return (
              <div className="d-row" key={deadline.id}>
                <div className="d-dstamp">
                  <small>{weekdayShort(deadline.date)}</small>
                  <b>{deadline.date.getDate()}</b>
                </div>
                <div className="d-grow">
                  <div className="d-ttl">{deadline.title}</div>
                  <div className="d-mut d-sm">
                    {shortDisciplineName(deadline.subject)} · {deadline.kind}
                  </div>
                </div>
                <span className={`d-due${dueClass(days)}`}>{dueText(days)}</span>
              </div>
            );
          })
        ) : (
          <p className="d-mut">Nenhuma entrega próxima.</p>
        )}
      </div>
    </div>
  );

  const faltasCard = (
    <div className="d-card">
      <div className="d-card-h">
        <h2>Faltas por matéria</h2>
        <button type="button" className="d-link" onClick={() => navigate("faltas")}>
          Ver todas <Ic name="chev" size={14} />
        </button>
      </div>
      {ranked.length > 0 ? (
        <>
          <div className="d-rows">
            {ranked.slice(0, 4).map(({ info, state }) => (
              <div
                className="d-row"
                key={info.item.code ?? info.item.name}
                style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <span className="d-ttl">
                    {shortDisciplineName(info.item.name, info.item.code)}
                  </span>
                  <span style={{ fontWeight: 600, color: absenceColor(state) }}>
                    {info.item.absences} / {info.known ? info.limit : "—"}
                  </span>
                </div>
                {info.known ? <Bar pct={info.bar} state={state} mark={80} /> : null}
              </div>
            ))}
          </div>
          <p className="d-mut d-sm" style={{ marginTop: 10 }}>
            Ordenadas pelas que estão mais perto do limite.
          </p>
        </>
      ) : (
        <p className="d-mut">Nenhum registro de faltas.</p>
      )}
    </div>
  );

  const recentItems =
    tab === "materiais"
      ? data.materials.slice(0, 3).map((material, index) => ({
          key: `${material.id ?? material.title}-${index}`,
          title: material.title ?? material.fileName ?? "Material",
          meta: `${shortDisciplineName(material.disciplineName, material.disciplineCode)}${material.kind ? ` · ${material.kind}` : ""}`,
        }))
      : data.lessons.slice(0, 3).map((lesson, index) => {
          const date = parseDate(lesson.date ?? lesson.realizedAt);
          return {
            key: `${lesson.id ?? lesson.title}-${index}`,
            title: lesson.title ?? "Aula sem título",
            meta: `${shortDisciplineName(lesson.disciplineName, lesson.disciplineCode)}${date ? ` · ${shortDate(date)}` : ""}`,
          };
        });

  const recenteCard = (
    <div className="d-card">
      <div className="d-card-h">
        <h2>Recente</h2>
        <Seg
          label="Conteúdo recente"
          value={tab}
          onChange={setTab}
          options={[
            { id: "materiais", label: "Materiais" },
            { id: "aulas", label: "Aulas" },
          ]}
        />
      </div>
      <div className="d-rows d-swap" key={tab}>
        {recentItems.length > 0 ? (
          recentItems.map((item) => (
            <div className="d-row" key={item.key}>
              <div className="d-grow">
                <div className="d-ttl">{item.title}</div>
                <div className="d-mut d-sm">{item.meta}</div>
              </div>
            </div>
          ))
        ) : (
          <p className="d-mut">
            {tab === "materiais"
              ? "Nenhum arquivo publicado. Consulte a aba Aulas."
              : "Nenhuma aula registrada."}
          </p>
        )}
      </div>
      <div style={{ marginTop: 8 }}>
        <button
          type="button"
          className="d-link"
          onClick={() => navigate("materiais")}
        >
          Abrir materiais <Ic name="chev" size={14} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="d-page">
      <PageHeader
        eyebrow={longDate(now)}
        title={`${greeting(now)}${name ? `, ${name}` : ""}`}
        sub={sub}
        extra={customize}
      />
      <section className="d-cols">
        <div className="d-col">
          <Collapse open card order={1}>{hero}</Collapse>
          <Collapse open={open("semana")} card order={4}>{semanaCard}</Collapse>
          <Collapse open={open("entregas")} card order={6}>{entregasCard}</Collapse>
        </div>
        <div className="d-col">
          <Collapse open card order={2}>{attentionCard}</Collapse>
          <Collapse open={open("resumo")} card order={3}>{resumoCard}</Collapse>
          <Collapse open={open("faltas")} card order={5}>{faltasCard}</Collapse>
          <Collapse open={open("recente")} card order={7}>{recenteCard}</Collapse>
        </div>
      </section>
    </div>
  );
}
