import { useId, useRef, useEffect, useState } from "react";
import type { ItemChat } from "../../lib/chat";
import { Resposta } from "./Mensagem";
import { Ic } from "../Ic";

type ItemPedido = Extract<ItemChat, { tipo: "pedido" }>;

type PermissaoAcessoProps = {
  item: ItemPedido;
  onDecidir: (pedidoId: string, escolha: string | null) => void;
};

export function PermissaoAcesso({ item, onDecidir }: PermissaoAcessoProps) {
  const [escolha, setEscolha] = useState(
    item.recurso === "material" ? "todos" : (item.candidatas[0]?.id ?? ""),
  );
  const negar = useRef<HTMLButtonElement>(null);
  const grupo = useId();
  const nota = item.recurso === "nota";
  const criar = item.recurso === "criar_nota";
  const aberto = item.estado === "aberto";

  useEffect(() => {
    if (aberto) {
      negar.current?.focus();
    }
  }, [aberto]);

  const titulo = criar
    ? "A IA quer criar uma anotação"
    : nota
      ? "A IA quer ler uma anotação sua"
      : item.candidatas.length > 1
      ? "A IA quer ler estes materiais"
      : "A IA quer ler um material";

  return (
    <div className="d-perm" role="group" aria-label={titulo}>
      <div className="d-perm-h">
        <span className="d-perm-ic">
          <Ic name="lock" size={18} />
        </span>
        <b>{titulo}</b>
      </div>

      <div className="d-perm-l" role={nota ? "radiogroup" : undefined} aria-label="Escolha o que enviar">
        {item.candidatas.map((candidata) => {
          const detalhe = [candidata.formato, candidata.detalhe]
            .filter(Boolean)
            .join(" · ");
          return nota && item.candidatas.length > 1 ? (
            <label key={candidata.id} className="d-perm-r">
              <input
                type="radio"
                name={grupo}
                value={candidata.id}
                checked={escolha === candidata.id}
                disabled={!aberto}
                onChange={() => setEscolha(candidata.id)}
              />
              <span>
                <b>{candidata.titulo}</b>
                {detalhe ? <small>{detalhe}</small> : null}
              </span>
            </label>
          ) : (
            <div key={candidata.id} className="d-perm-r">
              <Ic name={nota ? "notebook" : "file"} size={18} />
              <span>
                <b>{candidata.titulo}</b>
                {detalhe ? <small>{detalhe}</small> : null}
              </span>
            </div>
          );
        })}
      </div>

      {criar && item.previa ? (
        <details className="d-perm-prev" open={aberto}>
          <summary>Ver o conteúdo da anotação</summary>
          <div className="d-perm-prev-c">
            <Resposta texto={item.previa} />
          </div>
        </details>
      ) : null}

      {aberto || item.estado === "processando" ? (
        <>
          <p className="d-perm-p">
            {criar
              ? "A anotação será salva em Anotações, neste aparelho. Nada é enviado ao Google nesta etapa. Você pode editá-la depois."
              : "O conteúdo inteiro será enviado ao Google, com a sua chave, só para esta resposta. Nada é salvo e eu removo trechos que pareçam instruções para a IA."}
          </p>
          <div className="d-perm-a">
            <button
              ref={negar}
              type="button"
              className="d-btn"
              disabled={!aberto}
              onClick={() => onDecidir(item.pedidoId, null)}
            >
              Negar
            </button>
            <button
              type="button"
              className="d-btn d-pri"
              disabled={!aberto || !escolha}
              onClick={() => onDecidir(item.pedidoId, escolha)}
            >
              {item.estado === "processando"
                ? criar
                  ? "Criando…"
                  : "Enviando…"
                : criar
                  ? "Criar anotação"
                  : "Permitir só desta vez"}
            </button>
          </div>
        </>
      ) : (
        <p className="d-perm-p" role="status">
          {item.estado === "permitido"
            ? criar
              ? "Você autorizou a criação."
              : "Você permitiu o envio desta vez."
            : item.estado === "negado"
              ? criar
                ? "Você negou a criação."
                : "Você negou o envio."
              : "Este pedido foi encerrado."}
        </p>
      )}
    </div>
  );
}
