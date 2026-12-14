import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { limparErro, type CalendarioChat } from "../../lib/chat";
import { Ic } from "../Ic";
import { Modal } from "../Modal";

type ContextoModalProps = {
  open: boolean;
  calendario: CalendarioChat | null;
  onClose: () => void;
};

type Secao = {
  chave: string;
  titulo: string;
  linhas: Linha[];
  itens: number;
};

type Linha =
  | { tipo: "grupo"; texto: string }
  | { tipo: "rotulo"; texto: string }
  | { tipo: "item"; partes: string[] };

type Analise = {
  meta: Array<{ rotulo: string; valor: string }>;
  secoes: Secao[];
};

const ICONES: Record<string, string> = {
  HOJE: "calendar",
  NOTAS: "chart",
  FALTAS: "check",
  HORARIO: "clock",
  HISTORICO: "book",
  CONTEUDOS: "notes",
  CALENDARIO: "calendar",
  CATALOGO: "folder",
};

const NUNCA = [
  "Seu nome",
  "RA e CPF",
  "E-mail e telefone",
  "Professores",
  "Unidade escolar",
  "Links e nomes de arquivo",
];

const ENVIADO = [
  "Notas e avaliações",
  "Faltas e limite",
  "Horário",
  "Calendário do semestre",
  "Histórico",
  "Conteúdo das aulas",
  "Lista de materiais",
];

function chaveDe(titulo: string): string {
  const base = titulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase();
  return Object.keys(ICONES).find((chave) => base.startsWith(chave)) ?? "";
}

function limparTitulo(bruto: string): string {
  const minusculas = bruto.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();
  return minusculas.charAt(0).toUpperCase() + minusculas.slice(1);
}

export function analisar(texto: string): Analise {
  const meta: Analise["meta"] = [];
  const secoes: Secao[] = [];
  let atual: Secao | null = null;
  for (const bruta of texto.split("\n")) {
    const linha = bruta.trim();
    if (!linha) {
      continue;
    }
    if (linha.startsWith("# ")) {
      const titulo = linha.slice(2).trim();
      atual = {
        chave: chaveDe(titulo),
        titulo: limparTitulo(titulo),
        linhas: [],
        itens: 0,
      };
      secoes.push(atual);
      continue;
    }
    if (!atual) {
      const indice = linha.indexOf(":");
      if (indice > 0) {
        meta.push({
          rotulo: linha.slice(0, indice).trim(),
          valor: linha.slice(indice + 1).trim(),
        });
      }
      continue;
    }
    if (linha.startsWith("## ")) {
      atual.linhas.push({ tipo: "grupo", texto: linha.slice(3).trim() });
    } else if (linha.startsWith("- ")) {
      atual.linhas.push({
        tipo: "item",
        partes: linha
          .slice(2)
          .split(" | ")
          .map((parte) => parte.trim())
          .filter(Boolean),
      });
      atual.itens += 1;
    } else {
      atual.linhas.push({ tipo: "rotulo", texto: linha.replace(/:$/, "") });
    }
  }
  return { meta, secoes };
}

function NomeMeta({ rotulo }: { rotulo: string }) {
  const minusculas = rotulo.toLowerCase();
  return <>{minusculas.charAt(0).toUpperCase() + minusculas.slice(1)}</>;
}

function Itens({ secao }: { secao: Secao }) {
  return (
    <div className="d-ctx-rows">
      {secao.linhas.map((linha, indice) => {
        if (linha.tipo === "grupo") {
          return (
            <div key={indice} className="d-ctx-group">
              {linha.texto}
            </div>
          );
        }
        if (linha.tipo === "rotulo") {
          return (
            <div key={indice} className="d-ctx-label">
              {linha.texto}
            </div>
          );
        }
        const [primeira, ...resto] = linha.partes;
        return (
          <div key={indice} className="d-ctx-row">
            <b>{primeira}</b>
            {resto.length > 0 ? <span>{resto.join(" · ")}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

export function ContextoModal({ open, calendario, onClose }: ContextoModalProps) {
  const [texto, setTexto] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [bruto, setBruto] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTexto(null);
    setErro(null);
    setBruto(false);
    invoke<string>("chat_ver_contexto", { calendario })
      .then(setTexto)
      .catch((falha) => setErro(limparErro(falha)));
  }, [open, calendario]);

  const analise = useMemo(() => (texto ? analisar(texto) : null), [texto]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="O que a IA recebe"
      subtitle="É isto que vai ao Google em cada pergunta, montado só com dados escolares."
    >
      {erro ? (
        <div className="d-mut d-sm" role="alert">
          {erro}
        </div>
      ) : analise === null || texto === null ? (
        <div className="d-mut d-sm" role="status">
          Carregando…
        </div>
      ) : (
        <div className="d-ctx">
          <div className="d-ctx-priv">
            <div className="d-ctx-col d-ctx-yes">
              <div className="d-ctx-h">
                <Ic name="tick" size={16} />
                Enviado
              </div>
              <ul>
                {ENVIADO.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="d-ctx-col d-ctx-no">
              <div className="d-ctx-h">
                <Ic name="lock" size={16} />
                Nunca enviado
              </div>
              <ul>
                {NUNCA.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <p className="d-ctx-note">
            <Ic name="info" size={14} />
            Anotações e materiais só são lidos se você permitir, uma vez por
            vez.
          </p>

          {analise.meta.length > 0 ? (
            <dl className="d-ctx-meta">
              {analise.meta.map((item) => (
                <div key={item.rotulo}>
                  <dt>
                    <NomeMeta rotulo={item.rotulo} />
                  </dt>
                  <dd>{item.valor}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          <div className="d-ctx-tools">
            <button
              type="button"
              className="d-chip"
              aria-pressed={bruto}
              onClick={() => setBruto((valor) => !valor)}
            >
              <Ic name="file" size={16} />
              {bruto ? "Ver organizado" : "Ver texto exato"}
            </button>
          </div>

          {bruto ? (
            <pre className="d-chat-ctx" tabIndex={0}>
              {texto}
            </pre>
          ) : (
            <div className="d-ctx-secs">
              {analise.secoes.map((secao, indice) => (
                <details
                  key={`${secao.titulo}-${indice}`}
                  className="d-ctx-sec"
                  open={indice === 0}
                >
                  <summary>
                    <span className="d-ctx-sec-ic">
                      <Ic name={ICONES[secao.chave] ?? "file"} size={18} />
                    </span>
                    <span className="d-ctx-sec-t">{secao.titulo}</span>
                    <span className="d-ctx-count">{secao.itens}</span>
                    <span className="d-ctx-chev">
                      <Ic name="chevDown" size={16} />
                    </span>
                  </summary>
                  {secao.linhas.length > 0 ? (
                    <Itens secao={secao} />
                  ) : (
                    <div className="d-ctx-empty">Nada para enviar aqui.</div>
                  )}
                </details>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
