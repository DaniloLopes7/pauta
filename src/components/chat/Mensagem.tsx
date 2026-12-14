import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import ReactMarkdown from "react-markdown";
import "katex/dist/katex.min.css";
import { prepararMarkdown, REHYPE_PLUGINS, REMARK_PLUGINS } from "../../lib/markdown";
import { useApp } from "../../lib/appContext";
import { CATEGORIA_IA, limparErro, rolarAteFim, type ItemChat } from "../../lib/chat";
import type { Nota } from "../../types";
import { BrandMark } from "../Brand";
import { Ic } from "../Ic";
import { MarcaViva, Pensando } from "./Pensando";

type ItemUsuario = Extract<ItemChat, { tipo: "usuario" }>;
type ItemIa = Extract<ItemChat, { tipo: "ia" }>;
type ItemAviso = Extract<ItemChat, { tipo: "recusa" | "erro" }>;

export function MensagemUsuario({ item }: { item: ItemUsuario }) {
  return (
    <div className="d-msg-u">
      {item.anexos.length > 0 ? (
        <div className="d-msg-anx">
          {item.anexos.map((titulo, indice) => (
            <span key={`${titulo}-${indice}`} className="d-msg-anx-i">
              <Ic name="file" size={14} />
              {titulo}
            </span>
          ))}
        </div>
      ) : null}
      {item.texto}
    </div>
  );
}

export function Resposta({ texto }: { texto: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={REHYPE_PLUGINS}
      skipHtml
      components={{
        a: ({ children }) => <span>{children}</span>,
        img: () => null,
      }}
    >
      {prepararMarkdown(texto)}
    </ReactMarkdown>
  );
}

type EstadoSalvar = "ocioso" | "salvando" | "salva" | "erro";

function conteudoParaSalvar(item: ItemIa): { titulo: string | null; conteudo: string } {
  const data = new Date().toLocaleDateString("pt-BR");
  const rodape = `\n\n---\n_Gerado pela IA da Pauta em ${data}. Confira as informações._`;
  if (item.materialTitulo) {
    const titulo = `Resumo: ${item.materialTitulo}`;
    return { titulo, conteudo: `# ${titulo}\n\n${item.texto}${rodape}` };
  }
  return { titulo: null, conteudo: `${item.texto}${rodape}` };
}

function SalvarComoAnotacao({ item }: { item: ItemIa }) {
  const { navigate } = useApp();
  const [estado, setEstado] = useState<EstadoSalvar>("ocioso");
  const [erro, setErro] = useState<string | null>(null);

  const salvar = async () => {
    if (estado === "salvando" || estado === "salva") {
      return;
    }
    setEstado("salvando");
    setErro(null);
    try {
      const { titulo, conteudo } = conteudoParaSalvar(item);
      const pasta = await invoke<{ id: string }>("garantir_pasta", {
        nome: CATEGORIA_IA.nome,
        paiId: null,
      });
      await invoke<Nota>("criar_nota", { titulo, conteudo, pastaId: pasta.id });
      setEstado("salva");
    } catch (falha) {
      setErro(limparErro(falha));
      setEstado("erro");
    }
  };

  if (estado === "salva") {
    return (
      <div className="d-msg-act" role="status">
        <span className="d-msg-saved">
          <Ic name="tick" size={14} />
          Salva em Anotações
        </span>
        <button type="button" className="d-link" onClick={() => navigate("anotacoes")}>
          Abrir
        </button>
      </div>
    );
  }

  return (
    <div className="d-msg-act">
      <button
        type="button"
        className="d-msg-btn"
        disabled={estado === "salvando"}
        onClick={() => void salvar()}
      >
        <Ic name="notebook" size={14} />
        {estado === "salvando" ? "Salvando…" : "Salvar como anotação"}
      </button>
      {erro ? (
        <span className="d-msg-err" role="alert">
          {erro}
        </span>
      ) : null}
    </div>
  );
}

function AbrirAnotacao() {
  const { navigate } = useApp();
  return (
    <div className="d-msg-act">
      <span className="d-msg-saved">
        <Ic name="tick" size={14} />
        Anotação criada
      </span>
      <button type="button" className="d-link" onClick={() => navigate("anotacoes")}>
        Abrir em Anotações
      </button>
    </div>
  );
}

export function MensagemIa({ item }: { item: ItemIa }) {
  return (
    <div className="d-msg-a">
      <span className="d-msg-av">
        <BrandMark size={26} />
      </span>
      <div className="d-msg-body">
        {item.materialTitulo ? (
          <div className="d-msg-tag">
            <Ic name="file" size={14} />
            Resumo de {item.materialTitulo}
          </div>
        ) : null}
        <Resposta texto={item.texto} />
        {item.avisos.map((aviso) => (
          <div key={aviso} className="d-msg-note" role="status">
            <Ic name="info" size={14} />
            {aviso}
          </div>
        ))}
        {item.notaCriada ? <AbrirAnotacao /> : <SalvarComoAnotacao item={item} />}
      </div>
    </div>
  );
}

type MensagemParcialProps = {
  alvo: string;
  finalizando: boolean;
  onTerminou: () => void;
};

export function MensagemParcial({ alvo, finalizando, onTerminou }: MensagemParcialProps) {
  const [mostrado, setMostrado] = useState(0);
  const alvoRef = useRef(alvo);
  const finalRef = useRef(finalizando);
  const terminouRef = useRef(onTerminou);
  const fim = useRef<HTMLSpanElement>(null);
  alvoRef.current = alvo;
  finalRef.current = finalizando;
  terminouRef.current = onTerminou;

  useEffect(() => {
    const semMovimento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let posicao = 0;
    let fracao = 0;
    let anterior = 0;
    let ultimaTela = 0;
    let avisou = false;
    let quadro = 0;
    const passo = (agora: number) => {
      const intervalo = anterior ? Math.min(agora - anterior, 500) : 16;
      anterior = agora;
      const total = alvoRef.current.length;
      if (semMovimento) {
        posicao = total;
      } else if (posicao < total) {
        const atraso = total - posicao;
        let taxa = Math.max(300, atraso * 8);
        if (finalRef.current) {
          taxa = Math.max(taxa, 4000);
        }
        fracao += (taxa * intervalo) / 1000;
        const inteiros = Math.floor(fracao);
        if (inteiros > 0) {
          fracao -= inteiros;
          posicao = Math.min(total, posicao + inteiros);
        }
      } else if (posicao > total) {
        posicao = total;
      }
      if (agora - ultimaTela > Math.min(120, 32 + total / 60) || posicao >= total) {
        ultimaTela = agora;
        setMostrado(posicao);
      }
      if (finalRef.current && posicao >= alvoRef.current.length && !avisou) {
        avisou = true;
        terminouRef.current();
        return;
      }
      quadro = requestAnimationFrame(passo);
    };
    quadro = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, []);

  useLayoutEffect(() => {
    rolarAteFim(fim.current, false);
  }, [mostrado]);

  let visivel = alvo.slice(0, mostrado);
  if (/[\uD800-\uDBFF]$/.test(visivel)) {
    visivel = visivel.slice(0, -1);
  }

  return (
    <div className="d-msg-a">
      <span className="d-msg-av">
        <MarcaViva />
      </span>
      <div className="d-msg-body d-msg-live" aria-busy="true">
        <Resposta texto={visivel} />
        <span className="d-caret" aria-hidden="true" />
        {finalizando ? null : (
          <div className="d-msg-pensa">
            <Pensando semMarca />
          </div>
        )}
        <span ref={fim} className="d-msg-fim" aria-hidden="true" />
      </div>
    </div>
  );
}

export function MensagemAviso({
  item,
  onRepetir,
}: {
  item: ItemAviso;
  onRepetir?: () => void;
}) {
  const erro = item.tipo === "erro";
  return (
    <div className="d-msg-a">
      <span className="d-msg-av">
        <BrandMark size={26} />
      </span>
      <div
        className={`d-msg-body d-msg-alert${erro ? " d-err" : ""}`}
        role={erro ? "alert" : "status"}
      >
        <Ic name={erro ? "info" : "shield"} size={16} />
        <span>
          {item.texto}
          {onRepetir ? (
            <>
              {" "}
              <button type="button" className="d-link" onClick={onRepetir}>
                Tentar de novo
              </button>
            </>
          ) : null}
        </span>
      </div>
    </div>
  );
}

export function Digitando({ aviso }: { aviso?: string | null }) {
  return (
    <div className="d-msg-a d-msg-espera">
      <Pensando />
      {aviso ? (
        <span className="d-mut d-sm" role="status">
          {aviso}
        </span>
      ) : null}
    </div>
  );
}
