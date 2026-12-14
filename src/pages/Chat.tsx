import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { BrandMark } from "../components/Brand";
import { Composer } from "../components/chat/Composer";
import { ContextoModal } from "../components/chat/ContextoModal";
import {
  Digitando,
  MensagemAviso,
  MensagemIa,
  MensagemParcial,
  MensagemUsuario,
} from "../components/chat/Mensagem";
import { PermissaoAcesso } from "../components/chat/PermissaoAcesso";
import { Ic } from "../components/Ic";
import { sortearGlifoDaMensagem } from "../components/chat/Pensando";
import { useApp } from "../lib/appContext";
import {
  erroTemporario,
  limparErro,
  montarCalendario,
  montarHistorico,
  saudacao,
  type AnexoChip,
  type ItemChat,
  rolarAteFim,
} from "../lib/chat";
import type { ChatResposta, GoogleIaStatus, StudentData } from "../types";

type ChatProps = {
  firstName: string;
  data: StudentData | null;
};

type NovoItem = ItemChat extends infer T
  ? T extends ItemChat
    ? Omit<T, "id">
    : never
  : never;

const SUGESTOES: Array<{ icone: string; rotulo: string; texto: string }> = [
  { icone: "calendar", rotulo: "O que tenho hoje?", texto: "O que era planejado para hoje?" },
  { icone: "chart", rotulo: "Minhas notas", texto: "Como estão minhas notas?" },
  { icone: "check", rotulo: "Minhas faltas", texto: "Quantas faltas ainda posso ter em cada matéria?" },
  { icone: "book", rotulo: "Me ensine um assunto", texto: "Quero aprender um assunto. Quais conteúdos das minhas matérias você pode me ensinar?" },
  { icone: "folder", rotulo: "Resumir um material", texto: "Quais materiais posso resumir?" },
];

export function Chat({ firstName, data }: ChatProps) {
  const { navigate, now } = useApp();
  const [status, setStatus] = useState<GoogleIaStatus | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [itens, setItens] = useState<ItemChat[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [contextoAberto, setContextoAberto] = useState(false);
  const [parcial, setParcial] = useState<{
    texto: string;
    final: boolean;
    resposta: ChatResposta | null;
  } | null>(null);
  const [retentativa, setRetentativa] = useState<{ tentativa: number; total: number } | null>(
    null,
  );
  const proximoId = useRef(1);
  const transmissaoAtual = useRef<string | null>(null);
  const contadorTransmissao = useRef(0);
  const fim = useRef<HTMLDivElement>(null);
  const itensRef = useRef<ItemChat[]>([]);
  itensRef.current = itens;
  const diaAtual = now.toDateString();
  const calendario = useMemo(
    () => montarCalendario(data, new Date()),
    [data, diaAtual],
  );

  useEffect(() => {
    invoke<GoogleIaStatus>("get_google_ia_status")
      .then(setStatus)
      .catch(() => setStatus(null))
      .finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    let ativo = true;
    const desfazer: Array<() => void> = [];
    const guardar = (fn: () => void) => {
      if (ativo) {
        desfazer.push(fn);
      } else {
        fn();
      }
    };
    void listen<{ id: string; texto: string }>("chat://trecho", (evento) => {
      if (evento.payload.id === transmissaoAtual.current) {
        setRetentativa(null);
        setParcial((atual) =>
          atual?.final ? atual : { texto: evento.payload.texto, final: false, resposta: null },
        );
      }
    }).then(guardar);
    void listen<{ id: string; tentativa: number; total: number }>(
      "chat://retentativa",
      (evento) => {
        if (evento.payload.id === transmissaoAtual.current) {
          setRetentativa({ tentativa: evento.payload.tentativa, total: evento.payload.total });
        }
      },
    ).then(guardar);
    return () => {
      ativo = false;
      desfazer.forEach((fn) => fn());
    };
  }, []);

  const transmitindo = parcial !== null;
  useEffect(() => {
    if (transmitindo) {
      return;
    }
    rolarAteFim(fim.current, true);
  }, [itens, enviando, transmitindo]);

  const iniciarTransmissao = useCallback(() => {
    contadorTransmissao.current += 1;
    const id = `t${contadorTransmissao.current}`;
    transmissaoAtual.current = id;
    sortearGlifoDaMensagem();
    setParcial(null);
    setRetentativa(null);
    return id;
  }, []);

  const encerrarTransmissao = useCallback(() => {
    transmissaoAtual.current = null;
    setParcial(null);
    setRetentativa(null);
  }, []);


  const adicionar = useCallback((item: NovoItem) => {
    const id = proximoId.current++;
    setItens((atual) => [...atual, { ...item, id } as ItemChat]);
  }, []);

  const aplicar = useCallback(
    (resposta: ChatResposta) => {
      if (resposta.tipo === "resposta") {
        adicionar({
          tipo: "ia",
          texto: resposta.texto,
          avisos: resposta.avisos,
          materialTitulo: resposta.materialTitulo,
          notaCriada: resposta.notaCriada,
        });
      } else if (resposta.tipo === "recusa") {
        adicionar({ tipo: "recusa", texto: resposta.texto });
      } else {
        adicionar({
          tipo: "pedido",
          pedidoId: resposta.pedidoId,
          recurso: resposta.recurso,
          candidatas: resposta.candidatas,
          previa: resposta.previa,
          estado: "aberto",
        });
      }
    },
    [adicionar],
  );

  const entregar = useCallback(
    (resposta: ChatResposta): boolean => {
      if (resposta.tipo === "resposta") {
        setParcial({ texto: resposta.texto, final: true, resposta });
        return true;
      }
      encerrarTransmissao();
      aplicar(resposta);
      return false;
    },
    [aplicar, encerrarTransmissao],
  );

  const concluirResposta = useCallback(
    (resposta: ChatResposta | null) => {
      encerrarTransmissao();
      if (resposta) {
        aplicar(resposta);
      }
      setEnviando(false);
    },
    [aplicar, encerrarTransmissao],
  );

  const enviar = useCallback(
    async (texto: string, anexos: AnexoChip[], repetirErroId?: number) => {
      let base = itensRef.current;
      if (repetirErroId !== undefined) {
        base = base.filter((item) => item.id !== repetirErroId);
        setItens(base);
        if (base[base.length - 1]?.tipo === "usuario") {
          base = base.slice(0, -1);
        }
      }
      const historico = montarHistorico(base);
      if (repetirErroId === undefined) {
        adicionar({
          tipo: "usuario",
          texto: texto || "Resumir o material anexado",
          anexos: anexos.map((anexo) => anexo.titulo),
        });
      }
      setEnviando(true);
      const transmissao = iniciarTransmissao();
      let entregue = false;
      try {
        const resposta = await invoke<ChatResposta>("chat_enviar", {
          historico,
          mensagem: texto,
          anexos: anexos.map((anexo) => ({
            recurso: anexo.recurso,
            id: anexo.id,
          })),
          calendario,
          transmissao,
        });
        entregue = entregar(resposta);
      } catch (falha) {
        encerrarTransmissao();
        adicionar({
          tipo: "erro",
          texto: limparErro(falha),
          repetir: erroTemporario(falha) ? { texto, anexos } : undefined,
        });
      } finally {
        if (!entregue) {
          setEnviando(false);
        }
      }
    },
    [adicionar, calendario, encerrarTransmissao, entregar, iniciarTransmissao],
  );

  const marcarPedido = useCallback(
    (pedidoId: string, estado: "processando" | "permitido" | "negado" | "encerrado") => {
      setItens((atual) =>
        atual.map((item) =>
          item.tipo === "pedido" && item.pedidoId === pedidoId
            ? { ...item, estado }
            : item,
        ),
      );
    },
    [],
  );

  const decidir = useCallback(
    async (pedidoId: string, escolha: string | null) => {
      marcarPedido(pedidoId, escolha ? "processando" : "negado");
      setEnviando(true);
      const transmissao = iniciarTransmissao();
      let entregue = false;
      try {
        const resposta = await invoke<ChatResposta>("chat_decidir_acesso", {
          pedidoId,
          escolhaId: escolha,
          transmissao,
        });
        marcarPedido(pedidoId, escolha ? "permitido" : "negado");
        entregue = entregar(resposta);
      } catch (falha) {
        encerrarTransmissao();
        marcarPedido(pedidoId, "encerrado");
        adicionar({ tipo: "erro", texto: limparErro(falha) });
      } finally {
        if (!entregue) {
          setEnviando(false);
        }
      }
    },
    [adicionar, encerrarTransmissao, entregar, iniciarTransmissao, marcarPedido],
  );

  const novaConversa = () => {
    void invoke("chat_nova_conversa");
    setItens([]);
    setEnviando(false);
    encerrarTransmissao();
  };

  if (carregando) {
    return (
      <div className="d-page">
        <div className="d-card d-mut d-sm" role="status">
          Verificando a IA…
        </div>
      </div>
    );
  }

  if (!status || !status.conectado || !status.recursoChat) {
    return (
      <div className="d-page">
        <div className="d-card d-chat-off">
          <span className="d-chat-off-ic">
            <Ic name="chat" size={26} />
          </span>
          <h1>Chat com a IA</h1>
          <p className="d-mut">
            Converse sobre suas notas, faltas, horários, aulas e materiais. Para
            usar, conecte sua chave do Google e ligue o Chat em Integrações.
          </p>
          <button
            type="button"
            className="d-btn d-pri"
            onClick={() => navigate("integracoes")}
          >
            Ir para Integrações
          </button>
        </div>
      </div>
    );
  }

  const vazio = itens.length === 0;

  return (
    <div className="d-chat" data-vazio={vazio}>
      {vazio ? (
        <div className="d-chat-hero">
          <BrandMark size={56} />
          <h1 className="d-chat-hello">
            {saudacao()}
            {firstName ? (
              <>
                ,{" "}
                <span className="d-chat-name">
                  {firstName}
                  <svg
                    viewBox="0 0 140 24"
                    fill="none"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M6 16 Q 70 24, 134 14"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </>
            ) : null}
          </h1>
        </div>
      ) : (
        <div className="d-chat-top">
          <button
            type="button"
            className="d-link"
            onClick={() => setContextoAberto(true)}
          >
            <Ic name="lock" size={14} />
            Ver o que é enviado
          </button>
          <button type="button" className="d-chip" onClick={novaConversa}>
            <Ic name="plus" size={16} />
            Nova conversa
          </button>
        </div>
      )}

      {!vazio ? (
        <div className="d-chat-log" role="log" aria-live="polite" aria-label="Conversa com a IA">
          {itens.map((item) => {
            switch (item.tipo) {
              case "usuario":
                return <MensagemUsuario key={item.id} item={item} />;
              case "ia":
                return <MensagemIa key={item.id} item={item} />;
              case "pedido":
                return (
                  <PermissaoAcesso key={item.id} item={item} onDecidir={decidir} />
                );
              default: {
                const repetir = item.tipo === "erro" ? item.repetir : undefined;
                const ultimo = item.id === itens[itens.length - 1]?.id;
                return (
                  <MensagemAviso
                    key={item.id}
                    item={item}
                    onRepetir={
                      repetir && ultimo && !enviando
                        ? () => void enviar(repetir.texto, repetir.anexos, item.id)
                        : undefined
                    }
                  />
                );
              }
            }
          })}
          {parcial ? (
            <MensagemParcial
              alvo={parcial.texto}
              finalizando={parcial.final}
              onTerminou={() => concluirResposta(parcial.resposta)}
            />
          ) : enviando ? (
            <Digitando
              aviso={
                retentativa
                  ? `O Google está ocupado. Tentando de novo (${retentativa.tentativa} de ${retentativa.total})…`
                  : null
              }
            />
          ) : null}
          <div ref={fim} />
        </div>
      ) : null}

      <div className="d-chat-dock">
        <Composer
          enviando={enviando}
          onEnviar={(texto, anexos) => void enviar(texto, anexos)}
        />

        {vazio ? (
          <div className="d-chat-sug">
            {SUGESTOES.map((sugestao) => (
              <button
                key={sugestao.rotulo}
                type="button"
                className="d-chip"
                disabled={enviando}
                onClick={() => void enviar(sugestao.texto, [])}
              >
                <Ic name={sugestao.icone} size={16} />
                {sugestao.rotulo}
              </button>
            ))}
          </div>
        ) : null}

        {vazio ? (
        <p className="d-chat-foot">
          <Ic name="lock" size={14} />
          A IA vê notas, faltas, horários e conteúdos, nunca seu nome, RA ou
          CPF. Ela pode errar: confira o que for importante.{" "}
          <button
            type="button"
            className="d-link"
            onClick={() => setContextoAberto(true)}
          >
            Ver o que é enviado
          </button>
        </p>
        ) : null}
      </div>

      <ContextoModal
        open={contextoAberto}
        calendario={calendario}
        onClose={() => setContextoAberto(false)}
      />
    </div>
  );
}
