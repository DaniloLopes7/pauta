import type { Pasta } from "../types";

export type CaminhoDePasta = { id: string; caminho: string; nivel: number; nome: string };

export function chaveDeNome(nome: string): string {
  return nome
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function caminhosDePastas(pastas: Pasta[]): CaminhoDePasta[] {
  const porId = new Map(pastas.map((pasta) => [pasta.id, pasta]));
  const resultado: CaminhoDePasta[] = pastas.map((pasta) => {
    const partes: string[] = [];
    let atual: Pasta | undefined = pasta;
    let guarda = 0;
    while (atual && guarda < 12) {
      partes.unshift(atual.nome);
      atual = atual.paiId ? porId.get(atual.paiId) : undefined;
      guarda += 1;
    }
    return { id: pasta.id, caminho: partes.join(" / "), nivel: partes.length - 1, nome: pasta.nome };
  });
  return resultado.sort((a, b) => a.caminho.localeCompare(b.caminho, "pt-BR", { numeric: true }));
}

export function descendentesDe(pastas: Pasta[], id: string): Set<string> {
  const achados = new Set<string>([id]);
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const pasta of pastas) {
      if (pasta.paiId && achados.has(pasta.paiId) && !achados.has(pasta.id)) {
        achados.add(pasta.id);
        mudou = true;
      }
    }
  }
  return achados;
}

export function mensagemAmigavel(erro: unknown): string {
  const texto = erro instanceof Error ? erro.message : String(erro);
  const indice = texto.indexOf(": ");
  if (indice > 0 && /^[A-Z][A-Z_]+$/.test(texto.slice(0, indice))) {
    return texto.slice(indice + 2);
  }
  return texto;
}

export function formatarQuando(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function trechoDeConteudo(conteudo: string, limit = 150): string {
  const text = conteudo
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && !line.startsWith("```"))
    .join(" ")
    .replace(/[#>*`_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= limit) {
    return text;
  }
  return `${text.slice(0, limit).trimEnd()}…`;
}

export function rotuloLousa(status: string): string {
  switch (status) {
    case "na_fila":
      return "Lousa na fila";
    case "processando":
      return "Transcrevendo lousa";
    case "pronta":
      return "Lousa transcrita";
    case "erro":
      return "Falha na lousa";
    default:
      return status;
  }
}
