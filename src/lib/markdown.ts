import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

export const REMARK_PLUGINS = [remarkGfm, remarkMath];

export const REHYPE_PLUGINS: [typeof rehypeKatex, { throwOnError: boolean; strict: string; trust: boolean }][] = [
  [rehypeKatex, { throwOnError: false, strict: "ignore", trust: false }],
];

const AMBIENTE = /\\begin\{([a-zA-Z]+\*?)\}[\s\S]*?\\end\{\1\}/g;
const AMBIENTE_SOLTO = /\\begin\{([a-zA-Z]+\*?)\}[\s\S]*?\\end\{\1\}[ \t]*(?:\$\$)?/g;
const MATEMATICA = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g;
const FECHAMENTO_QUEBRADO = /(\\end\{[a-zA-Z]+\*?\})[ \t]*\$\|/g;

function repararQuebras(bloco: string): string {
  return bloco.replace(
    /(\\+)([ \t]*\r?\n|[ \t]+)/g,
    (inteiro, barras: string, resto: string) =>
      barras.length === 1 ? `\\\\${resto}` : inteiro,
  );
}

function repararAmbientes(texto: string): string {
  return texto.replace(AMBIENTE, (ambiente) => repararQuebras(ambiente));
}

function emBloco(conteudo: string): string {
  return `\n\n$$\n${conteudo}\n$$\n\n`;
}

function tratarTexto(texto: string): string {
  return texto.replace(AMBIENTE_SOLTO, (ambiente) =>
    emBloco(repararQuebras(ambiente.replace(/[ \t]*\$\$$/, ""))),
  );
}

export function prepararMarkdown(texto: string): string {
  const base = texto
    .replace(/\u0008/g, "\\b")
    .replace(/\u000c/g, "\\f")
    .replace(FECHAMENTO_QUEBRADO, (_inteiro, fim: string) => `${fim}$$`);
  let saida = "";
  let ultimo = 0;
  for (const trecho of base.matchAll(MATEMATICA)) {
    const inicio = trecho.index ?? 0;
    saida += tratarTexto(base.slice(ultimo, inicio));
    const bruto = trecho[0];
    saida += bruto.startsWith("$$")
      ? emBloco(repararAmbientes(bruto.slice(2, -2).trim()))
      : `$${repararAmbientes(bruto.slice(1, -1))}$`;
    ultimo = inicio + bruto.length;
  }
  return saida + tratarTexto(base.slice(ultimo));
}
