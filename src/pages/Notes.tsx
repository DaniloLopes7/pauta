import { useCallback, useState } from "react";
import type { Assessment, DisciplineGrades, StudentData } from "../types";
import { Modal } from "../components/Modal";
import {
  assessmentDate,
  assessmentLabel,
  bestDiscipline,
  currentSemesterAverage,
  disciplineAverage,
  disciplineName,
  historyStatus,
  overallAverage,
  publishedAssessments,
  shortDiscipline,
  shortDisciplineName,
  situation,
  upcomingDeadlines,
} from "../lib/academic";
import { useApp } from "../lib/appContext";
import { formatGrade, parseDate, shortDate } from "../lib/format";
import { gradeProgress } from "../lib/radar";
import { Ic } from "../components/Ic";
import { PageHeader } from "../components/PageHeader";

type NotesProps = {
  data: StudentData;
};

function assessmentWhen(assessment: Assessment): string {
  const date =
    assessmentDate(assessment) ?? parseDate(assessment.publishedAt);
  return date ? shortDate(date) : "Sem data";
}

export function Notes({ data }: NotesProps) {
  const { now, navigate } = useApp();
  const [selected, setSelected] = useState<DisciplineGrades | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  const average = overallAverage(data.grades);
  const current = currentSemesterAverage(data.grades);
  const currentLabel = current
    ? `Média de ${current.disciplines} ${current.disciplines === 1 ? "matéria" : "matérias"} com notas publicadas`
    : "";
  const best = bestDiscipline(data.grades);
  const nextDeadline = upcomingDeadlines(data, now)[0] ?? null;

  const closeSelected = useCallback(() => setSelected(null), []);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);

  const selectedPublished = selected ? publishedAssessments(selected) : [];
  const selectedProgress = selected ? gradeProgress(selected) : null;
  const selectedSituation = situation(
    selectedProgress ? selectedProgress.average : null,
  );

  const below = data.grades.filter((discipline) => {
    const value = gradeProgress(discipline).average;
    return value !== null && value < 6;
  }).length;

  return (
    <div className="d-page">
      <PageHeader
        eyebrow="Semestre atual"
        title="Notas"
        sub="Avaliações publicadas e quanto falta para a meta de 6,0."
      />

      <section className="d-card d-stats3" aria-label="Resumo das notas">
        <div className="d-stat">
          <span className="d-lab">Média geral</span>
          <b>{formatGrade(average)}</b>
          <span className="d-hint">Média das matérias com notas publicadas.</span>
        </div>
        <div className="d-stat">
          <span className="d-lab">Melhor desempenho</span>
          <b className="d-t" title={best ? disciplineName(best) : undefined}>
            {best ? shortDiscipline(best) : "—"}
          </b>
          <span className="d-hint">
            {best
              ? `Média ${formatGrade(disciplineAverage(best))}`
              : "Sem notas publicadas"}
          </span>
        </div>
        <button type="button" className="d-stat" onClick={() => navigate("agenda")}>
          <span className="d-lab">Próxima avaliação</span>
          <b className="d-t">{nextDeadline ? nextDeadline.title : "Nenhuma prevista"}</b>
          <span className="d-hint">
            {nextDeadline
              ? `${shortDisciplineName(nextDeadline.subject)} · ${shortDate(nextDeadline.date)}${nextDeadline.projected ? " · prevista" : ""}`
              : "—"}
          </span>
        </button>
      </section>

      {data.grades.length > 0 ? (
        <section className="d-card" style={{ padding: 0, overflow: "hidden" }}>
          <div
            style={{
              padding: "16px 20px",
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <div>
              <h2 style={{ fontSize: 15, fontWeight: 600 }}>Matérias</h2>
              <div className="d-mut d-sm">
                {below > 0
                  ? `${below} ${below === 1 ? "matéria pede" : "matérias pedem"} atenção`
                  : "Todas no caminho"}
              </div>
            </div>
          </div>
          <div className="d-nrow d-nhead" role="presentation">
            <div>Matéria</div>
            <div>Avaliações</div>
          </div>
          {data.grades.map((discipline) => {
            const published = publishedAssessments(discipline);
            return (
              <article
                key={discipline.code ?? discipline.name}
                className="d-nrow d-nrow-btn"
                role="button"
                tabIndex={0}
                aria-label={`Ver avaliações de ${disciplineName(discipline)}`}
                onClick={() => setSelected(discipline)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelected(discipline);
                  }
                }}
              >
                <div>
                  <h3 title={disciplineName(discipline)}>{shortDiscipline(discipline)}</h3>
                  {discipline.professor ? (
                    <div className="d-prof">{discipline.professor.toLowerCase()}</div>
                  ) : null}
                </div>
                <div className="d-evs">
                  {published.length === 0 ? (
                    <span className="d-mut d-sm">Nenhuma nota publicada ainda</span>
                  ) : null}
                  {published.map((assessment, index) => (
                    <span
                      key={`${assessment.suffix ?? assessment.title}-${index}`}
                      className={`d-ev ${(assessment.grade ?? 0) >= 6 ? "d-hi" : "d-lo"}`}
                      title={assessmentLabel(assessment)}
                    >
                      <span>{assessmentLabel(assessment)}</span>
                      <b>{formatGrade(assessment.grade)}</b>
                    </span>
                  ))}
                </div>
              </article>
            );
          })}
        </section>
      ) : (
        <div className="d-card">
          <span className="d-mut d-sm">Nenhuma nota disponível.</span>
        </div>
      )}

      {data.history.length > 0 || current ? (
        <section className="d-card">
          <div className="d-card-h">
            <div>
              <h2>Histórico</h2>
              <div className="d-mut d-sm">
                {data.history.length > 0
                  ? `${data.history.length} ${data.history.length === 1 ? "disciplina" : "disciplinas"}`
                  : "Semestre atual em andamento"}
              </div>
            </div>
            <button
              type="button"
              className="d-link"
              onClick={() => setHistoryOpen(true)}
            >
              Ver histórico completo <Ic name="chev" size={14} />
            </button>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="d-tbl">
              <thead>
                <tr>
                  <th>Disciplina</th>
                  <th>Nota final</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {current ? (
                  <tr title={currentLabel}>
                    <td>
                      <b>Semestre atual · média geral</b>
                    </td>
                    <td className="d-num">
                      <b>{formatGrade(current.average)}</b>
                    </td>
                    <td>
                      <span className="d-pill">Em andamento</span>
                    </td>
                  </tr>
                ) : null}
                {data.history.slice(0, 3).map((entry, index) => {
                  const status = historyStatus(entry);
                  return (
                    <tr key={`${entry.code ?? entry.name}-${index}`}>
                      <td>{shortDisciplineName(entry.name, entry.code)}</td>
                      <td className="d-num">{formatGrade(entry.finalGrade)}</td>
                      <td>
                        <span
                          className={`d-pill${status.label === "Aprovado" ? " d-ok" : ""}`}
                          style={status.label === "Aprovado" ? undefined : { color: status.color }}
                        >
                          {status.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <Modal
        open={selected !== null}
        title={selected ? disciplineName(selected) : ""}
        subtitle={selected?.professor ?? undefined}
        onClose={closeSelected}
      >
        {selected ? (
          <>
            <div className="modal-summary">
              <div>
                <div className="mut sm">Situação</div>
                <div
                  className="modal-value"
                  style={{ color: selectedSituation.color, fontSize: 15, marginTop: 6 }}
                >
                  {selectedSituation.label}
                </div>
              </div>
              <div>
                <div className="mut sm">Publicadas</div>
                <div className="modal-value" style={{ fontSize: 15 }}>
                  {selectedPublished.length} de {selected.assessments.length}
                </div>
              </div>
            </div>
            {selectedPublished.length > 0 ? (
              <div className="assessment-list">
                {selectedPublished.map((assessment, index) => (
                  <div
                    className="assessment-line"
                    key={`${assessmentLabel(assessment)}-${index}`}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 500 }}>{assessmentLabel(assessment)}</div>
                      {assessment.title && assessment.title !== assessment.suffix ? (
                        <div className="mut sm">{assessment.title}</div>
                      ) : null}
                      <div className="mut sm">
                        {assessmentWhen(assessment)}
                        {assessment.weight ? ` · peso ${assessment.weight}` : ""}
                      </div>
                    </div>
                    <div className="assessment-grade" style={{ flex: "none" }}>
                      {formatGrade(assessment.grade)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <span className="mut sm">Nenhuma nota publicada ainda.</span>
            )}
          </>
        ) : null}
      </Modal>

      <Modal
        open={historyOpen}
        title="Histórico"
        subtitle={`${data.history.length} disciplinas no histórico`}
        onClose={closeHistory}
      >
        <div className="assessment-list">
          {current ? (
            <div className="assessment-line">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 500 }}>Semestre atual · média geral</div>
                <div className="mut sm">{currentLabel}</div>
              </div>
              <div style={{ textAlign: "right", flex: "none" }}>
                <div className="assessment-grade">{formatGrade(current.average)}</div>
                <div className="sm" style={{ color: "var(--muted)" }}>
                  Em andamento
                </div>
              </div>
            </div>
          ) : null}
          {data.history.map((entry, index) => {
            const status = historyStatus(entry);
            return (
              <div
                className="assessment-line"
                key={`${entry.code ?? entry.name}-${index}`}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 500 }}>
                    {entry.name ?? entry.code ?? "Disciplina"}
                  </div>
                  <div className="mut sm">
                    {entry.code ?? "—"}
                    {entry.frequency !== null && entry.frequency > 0
                      ? ` · frequência ${formatGrade(entry.frequency)}%`
                      : ""}
                  </div>
                </div>
                <div style={{ textAlign: "right", flex: "none" }}>
                  <div className="assessment-grade">{formatGrade(entry.finalGrade)}</div>
                  <div className="sm" style={{ color: status.color }}>
                    {status.label}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
