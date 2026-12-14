import { useState } from "react";
import type { StudentData } from "../types";
import {
  absenceSummary,
  disciplineName,
  shortDisciplineName,
  type AbsenceInfo,
} from "../lib/academic";
import {
  ABSENCE_LABEL,
  absenceColor,
  absenceState,
  type AbsenceState,
} from "../lib/absenceState";
import { Bar } from "../components/Bar";
import { PageHeader } from "../components/PageHeader";
import { Seg } from "../components/Seg";

type AbsencesProps = {
  data: StudentData;
};

type Row = {
  key: string;
  info: AbsenceInfo;
  count: number;
  state: AbsenceState;
  left: number;
  pct: number;
};

export function Absences({ data }: AbsencesProps) {
  const summary = absenceSummary(data.absences);
  const [view, setView] = useState<"cartoes" | "lista">("cartoes");

  const rows: Row[] = summary.infos
    .map((info, index) => {
      const key = `${info.item.code ?? info.item.name ?? "disciplina"}-${index}`;
      const count = info.item.absences;
      return {
        key,
        info,
        count,
        state: absenceState(info),
        left: Math.max(0, info.limit - count),
        pct: info.limit > 0 ? (count / info.limit) * 100 : 0,
      };
    })
    .sort((left, right) => right.pct - left.pct);

  const used = rows.reduce((sum, row) => sum + row.count, 0);
  const counts = { ok: 0, watch: 0, risk: 0 };
  for (const row of rows) {
    if (row.state === "ok" || row.state === "unknown") counts.ok += 1;
    else if (row.state === "watch") counts.watch += 1;
    else counts.risk += 1;
  }
  const known = summary.missing === 0;
  const closest = summary.closest;

  const percent = (value: number | null) =>
    value === null ? "—" : `${value.toFixed(1).replace(".", ",")}%`;

  const urgent = rows.filter((row) => row.state === "risk" || row.state === "limit");

  const restText = (row: Row) =>
    row.state === "limit"
      ? "Sem faltas restantes"
      : row.info.known
        ? `Restam ${row.left}`
        : "Limite indisponível";

  return (
    <div className="d-page">
      <PageHeader
        eyebrow="Semestre atual"
        title="Faltas"
        sub="Limite de 25% da carga horária de cada matéria."
      />

      {summary.missing > 0 ? (
        <div className="d-banner" role="status">
          <span style={{ color: "var(--caution)" }}>!</span>
          <div className="d-grow">
            Carga horária ainda não sincronizada. Atualize os dados para
            calcular o limite.
          </div>
        </div>
      ) : null}

      <section className="d-card d-fsum" aria-label="Total de faltas">
        <div className="d-fsum-main">
          <div className="d-fsum-lab">Total no semestre</div>
          <div className="d-big">
            {used}
            <small> {used === 1 ? "falta" : "faltas"}</small>
          </div>
          {known ? (
            <>
              {closest ? (
                <>
                  <Bar pct={closest.bar} />
                  <div className="d-fsum-cap">
                    <span>
                      Mais perto do limite:{" "}
                      {shortDisciplineName(closest.item.name, closest.item.code)}
                    </span>
                    <span>
                      <b>{closest.item.absences}</b> de {closest.limit}
                    </span>
                  </div>
                </>
              ) : null}
              <div className="d-mut d-sm" style={{ marginTop: 8 }}>
                Não existe limite para o total: cada matéria tem o seu, de 25%
                da carga horária. Veja cada uma abaixo.
              </div>
            </>
          ) : (
            <div className="d-mut d-sm">O limite aparece depois da próxima atualização.</div>
          )}
        </div>
        <dl className="d-fsum-stats">
          <div>
            <dt>
              <i className="d-dot d-ok" />
              Em dia
            </dt>
            <dd>{counts.ok}</dd>
          </div>
          <div>
            <dt>
              <i className="d-dot d-watch" />
              Fique de olho
            </dt>
            <dd>{counts.watch}</dd>
          </div>
          <div>
            <dt>
              <i className="d-dot d-risk" />
              Em risco
            </dt>
            <dd>{counts.risk}</dd>
          </div>
        </dl>
      </section>

      {urgent.map((row) => (
        <div className="d-banner d-banner-warn" role="status" key={row.key}>
          <span>
            <b>{disciplineName(row.info.item)}:</b>{" "}
            {row.state === "limit"
              ? `limite atingido, ${row.count} de ${row.info.limit} faltas.`
              : `${row.count} de ${row.info.limit} faltas. ${
                  row.left === 1 ? "Resta 1." : `Restam ${row.left}.`
                }`}
          </span>
        </div>
      ))}

      <div className="d-sechead">
        <h2>
          Por matéria <span className="d-mut d-sm">{rows.length}</span>
        </h2>
        <Seg
          label="Modo de exibição"
          value={view}
          onChange={setView}
          options={[
            { id: "cartoes", label: "Cartões" },
            { id: "lista", label: "Lista" },
          ]}
        />
      </div>

      {rows.length === 0 ? (
        <div className="d-card">
          <span className="d-mut d-sm">Nenhum registro de faltas.</span>
        </div>
      ) : (
        <div className="d-swap" key={view}>
          {view === "cartoes" ? (
            <section className="d-grid d-g-2" aria-label="Faltas por matéria">
              {rows.map((row) => (
                <article className="d-card d-fcard" key={row.key}>
                  <div className="d-top">
                    <div className="d-fname">
                      <h3>{disciplineName(row.info.item)}</h3>
                      {row.info.item.professor ? (
                        <span className="d-prof">{row.info.item.professor.toLowerCase()}</span>
                      ) : null}
                    </div>
                    <span className={`d-pill d-${row.state}`}>
                      {ABSENCE_LABEL[row.state]}
                    </span>
                  </div>
                  <div className="d-fnum">
                    <b>{row.count}</b>
                    <span>de {row.info.known ? row.info.limit : "—"} faltas</span>
                    <span
                      className="d-rest"
                      style={{ color: absenceColor(row.state) }}
                    >
                      {restText(row)}
                    </span>
                  </div>
                  {row.info.known ? (
                    <Bar pct={row.pct} state={row.state} mark={80} />
                  ) : null}
                  <dl className="d-ffacts">
                    <div>
                      <dt>Frequência</dt>
                      <dd>{percent(row.info.item.presenceRate)}</dd>
                    </div>
                    <div>
                      <dt>Presenças</dt>
                      <dd>{row.info.item.presences}</dd>
                    </div>
                    <div>
                      <dt>Aulas dadas</dt>
                      <dd>
                        {row.info.item.classesGiven}
                        {(row.info.item.totalWorkload ?? 0) > 0 ? (
                          <small> de {row.info.item.totalWorkload}</small>
                        ) : null}
                      </dd>
                    </div>
                  </dl>
                </article>
              ))}
            </section>
          ) : (
            <section
              className="d-card"
              style={{ padding: 0, overflow: "hidden" }}
              aria-label="Faltas por matéria"
            >
              <div className="d-frow d-fhead" role="presentation">
                <div>Matéria</div>
                <div>Uso do limite</div>
                <div>Faltas</div>
                <div>Frequência</div>
                <div>Situação</div>
              </div>
              {rows.map((row) => (
                <article className="d-frow" key={row.key}>
                  <div className="d-fname">
                    <b>{disciplineName(row.info.item)}</b>
                    {row.info.item.professor ? (
                      <span className="d-prof">{row.info.item.professor.toLowerCase()}</span>
                    ) : null}
                  </div>
                  <div>
                    {row.info.known ? (
                      <Bar pct={row.pct} state={row.state} mark={80} />
                    ) : (
                      <span className="d-mut d-sm">Limite indisponível</span>
                    )}
                  </div>
                  <div style={{ fontWeight: 600, color: absenceColor(row.state) }}>
                    {row.count} / {row.info.known ? row.info.limit : "—"}
                    <div className="d-mut d-sm" style={{ fontWeight: 400 }}>
                      {row.state === "limit"
                        ? "sem faltas"
                        : row.info.known
                          ? `restam ${row.left}`
                          : ""}
                    </div>
                  </div>
                  <div style={{ fontWeight: 600 }}>{percent(row.info.item.presenceRate)}</div>
                  <div>
                    <span className={`d-pill d-${row.state}`}>
                      {ABSENCE_LABEL[row.state]}
                    </span>
                  </div>
                </article>
              ))}
            </section>
          )}
          {rows.some((row) => row.info.known) ? (
            <div className="d-legend" style={{ marginTop: 12 }}>
              <u />
              Traço: onde o risco começa (80% do limite). Amarelo a partir de 50%.
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
