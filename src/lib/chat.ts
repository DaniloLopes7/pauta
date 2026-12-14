import type { Anexavel, ChatTurno, StudentData } from "../types";
import { localDateKey, semesterDays } from "./academic";

export type AnexoChip = Anexavel & { recurso: "nota" | "material" };

export type EstadoPedido =
  | "aberto"
  | "processando"
  | "permitido"
  | "negado"
  | "encerrado";

export type ItemChat =
  | { id: number; tipo: "usuario"; texto: string; anexos: string[] }
  | {
      id: number;
      tipo: "ia";
      texto: string;
      avisos: string[];
      materialTitulo: string | null;
      notaCriada: string | null;
    }
  | { id: number; tipo: "recusa"; texto: string }
  | { id: number; tipo: "erro"; texto: string; repetir?: { texto: string; anexos: AnexoChip[] } }
  | {
      id: number;
      tipo: "pedido";
      pedidoId: string;
      recurso: "nota" | "material" | "criar_nota";
      candidatas: Anexavel[];
      previa: string | null;
      estado: EstadoPedido;
    };

export const CATEGORIA_IA = { codigo: "IA", nome: "Geradas pela IA" } as const;
export const SEM_CATEGORIA = "Sem categoria";

export const MAX_ANEXOS = 3;

export function saudacao(agora: Date = new Date()): string {
  const hora = agora.getHours();
  if (hora < 12) {
    return "Bom dia";
  }
  if (hora < 18) {
    return "Boa tarde";
  }
  return "Boa noite";
}

export function limparErro(error: unknown): string {
  const texto = error instanceof Error ? error.message : String(error);
  const indice = texto.indexOf(": ");
  if (indice > 0 && /^[A-Z][A-Z_]+$/.test(texto.slice(0, indice))) {
    return texto.slice(indice + 2);
  }
  return texto;
}

export function erroTemporario(error: unknown): boolean {
  const texto = error instanceof Error ? error.message : String(error);
  return /^(IA_SOBRECARREGADA|IA_SEM_REDE|IA_LIMITE):/.test(texto);
}

export function montarHistorico(itens: ItemChat[]): ChatTurno[] {
  const turnos: ChatTurno[] = [];
  for (const item of itens) {
    if (item.tipo === "usuario") {
      turnos.push({ papel: "usuario", texto: item.texto });
    } else if (item.tipo === "ia") {
      if (item.materialTitulo) {
        turnos.push({
          papel: "material",
          texto: `${item.materialTitulo}\n${item.texto}`,
        });
      } else {
        turnos.push({ papel: "ia", texto: item.texto });
      }
    }
  }
  return turnos.slice(-20);
}

export type CalendarioChat = {
  semestre: string;
  dias: Array<{
    data: string;
    aulas: Array<{ inicio: string | null; fim: string | null; disciplina: string }>;
    prazos: Array<{
      titulo: string;
      disciplina: string;
      tipo: string;
      projetado: boolean;
    }>;
    conteudos: Array<{ titulo: string; disciplina: string; projetado: boolean }>;
  }>;
  semData: Array<{ titulo: string; disciplina: string }>;
};

function tituloAula(titulo: string | null, descricao: string | null): string {
  const texto = (titulo ?? descricao ?? "").trim();
  return texto.length > 160 ? `${texto.slice(0, 160)}…` : texto;
}

export function montarCalendario(
  data: StudentData | null,
  agora: Date,
): CalendarioChat | null {
  if (!data) {
    return null;
  }
  try {
    const plano = semesterDays(data, agora);
    const dias: CalendarioChat["dias"] = [];
    for (const dia of plano.days) {
      const aulas = dia.blocks.map((bloco) => ({
        inicio: bloco.start,
        fim: bloco.end,
        disciplina: bloco.slot.name ?? bloco.slot.code ?? "",
      }));
      const prazos = dia.deadlines.map((prazo) => ({
        titulo: prazo.title,
        disciplina: prazo.subject,
        tipo: prazo.kind,
        projetado: prazo.projected,
      }));
      const conteudos = dia.lessons.map((item) => ({
        titulo: tituloAula(item.lesson.title, item.lesson.description),
        disciplina: item.lesson.disciplineName ?? item.lesson.disciplineCode ?? "",
        projetado: item.projected,
      }));
      if (aulas.length + prazos.length + conteudos.length === 0) {
        continue;
      }
      dias.push({ data: localDateKey(dia.date), aulas, prazos, conteudos });
    }
    const semData = plano.undated.map((item) => ({
      titulo: tituloAula(item.lesson.title, item.lesson.description),
      disciplina: item.lesson.disciplineName ?? item.lesson.disciplineCode ?? "",
    }));
    return { semestre: plano.semester.label, dias, semData };
  } catch {
    return null;
  }
}

export function rolarAteFim(alvo: HTMLElement | null, suave: boolean) {
  if (!alvo) {
    return;
  }
  const log = alvo.closest<HTMLElement>(".d-chat-log");
  if (log) {
    log.scrollTo({ top: log.scrollHeight, behavior: suave ? "smooth" : "auto" });
  }
  const pagina = document.scrollingElement;
  if (pagina && pagina.scrollTop !== 0) {
    pagina.scrollTop = 0;
  }
}
