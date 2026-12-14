import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    const local = context.parentURL?.endsWith(".ts") && specifier.startsWith("./");
    return next(local && !specifier.endsWith(".ts") ? specifier + ".ts" : specifier, context);
  },
});

const { lessonDate, localDateKey, semesterDays } = await import("../src/lib/academic.ts");
const { compromissosPorDia, resumoSemestre } = await import("../src/lib/compromissos.ts");

const schedule = ["Seg", "Ter", "Qua", "Qui", "Sex", "Ter", "Qui"].map((day, i) => ({
  day, code: "M" + i, start: i < 5 ? "08:00" : "10:00", end: i < 5 ? "09:00" : "11:00",
}));
const lessons = schedule.map(({ code }, i) => ({
  disciplineCode: code,
  date: `2026-12-${[21, 22, 23, 24, 25, 22, 24][i]}T00:00:00Z`,
  title: "Aula",
}));
const first = { disciplineCode: "M0", date: "2026-08-03", title: "Início" };
const data = { schedule, lessons: [first, ...lessons], grades: [] };

test("as datas do SIGA mantêm o dia letivo em fusos diferentes", () => {
  const original = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/Sao_Paulo", "America/Manaus", "Europe/Lisbon", "Asia/Tokyo"]) {
      process.env.TZ = zone;
      const plan = semesterDays(data, new Date(2026, 10, 24, 12));
      const summary = resumoSemestre(plan, new Map());
      assert.equal(summary.classCount, 147, zone);
      assert.equal(summary.extraClasses, plan.semester.end.getDate() === 22 ? 4 : 7, zone);
      assert.equal(summary.activeDays, 105, zone);
      for (const date of ["2026-12-21", "2026-12-21T00:00:00.0", "2026-12-21 00:00:00", "2026-12-21T23:00:00-03:00"]) {
        assert.equal(localDateKey(lessonDate({ date })), "2026-12-21", zone);
      }
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test("data inválida usa a data de realização quando disponível", () => {
  assert.equal(lessonDate({ date: "0001-01-01" }), null);
  assert.equal(lessonDate({ date: "2026-02-29" }), null);
  assert.equal(localDateKey(lessonDate({ date: "", realizedAt: "2026-12-21" })), "2026-12-21");
});

test("conteúdos sem data não criam aulas depois do semestre", () => {
  const undated = lessons.map((lesson) => ({ ...lesson, date: null }));
  const snapshot = { ...data, lessons: [first, ...undated] };
  for (const day of [14, 23]) {
    const plan = semesterDays(snapshot, new Date(2026, 11, day));
    assert.equal(resumoSemestre(plan, new Map()).classCount, plan.semester.end.getDate() === 22 ? 143 : 140);
    assert.equal(plan.undated.length, day === 14 ? 0 : 7);
  }
});

test("compromissos só acrescentam dias ativos onde não há aula", () => {
  const plan = semesterDays(data, new Date(2026, 10, 24));
  const events = compromissosPorDia([{
    id: "evento", calendarId: "teste", allDay: true,
    start: new Date(2026, 11, 4), end: new Date(2026, 11, 6),
  }]);
  const summary = resumoSemestre(plan, events);
  assert.equal(summary.classCount, 147);
  assert.equal(summary.activeDays, 106);
  assert.equal(summary.eventCount, 1);
});
