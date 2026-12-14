import { useEffect, useRef, useState } from "react";
import { MAX_ANEXOS, type AnexoChip } from "../../lib/chat";
import { Ic } from "../Ic";
import { SeletorArquivos } from "./SeletorArquivos";

type ComposerProps = {
  enviando: boolean;
  onEnviar: (texto: string, anexos: AnexoChip[]) => void;
};

export function Composer({ enviando, onEnviar }: ComposerProps) {
  const [texto, setTexto] = useState("");
  const [anexos, setAnexos] = useState<AnexoChip[]>([]);
  const [seletorAberto, setSeletorAberto] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const elemento = area.current;
    if (!elemento) {
      return;
    }
    elemento.style.height = "auto";
    elemento.style.height = `${Math.min(elemento.scrollHeight, 192)}px`;
  }, [texto]);

  useEffect(() => {
    area.current?.focus();
  }, []);

  const temMaterial = anexos.some((anexo) => anexo.recurso === "material");
  const pode = !enviando && (texto.trim().length > 0 || temMaterial);

  const enviar = () => {
    if (!pode) {
      return;
    }
    onEnviar(texto.trim(), anexos);
    setTexto("");
    setAnexos([]);
  };

  return (
    <div className="d-chat-box">
      {anexos.length > 0 ? (
        <ul className="d-chat-chips" aria-label="Anexos">
          {anexos.map((anexo) => (
            <li key={`${anexo.recurso}-${anexo.id}`} className="d-chat-chip">
              <span className="d-chat-chip-ic">
                <Ic name={anexo.recurso === "nota" ? "notebook" : "file"} size={16} />
              </span>
              <span className="d-chat-chip-t">
                <b>{anexo.titulo}</b>
                <small>{anexo.formato ?? ""}</small>
              </span>
              <button
                type="button"
                className="d-chat-chip-x"
                aria-label={`Remover anexo ${anexo.titulo}`}
                onClick={() =>
                  setAnexos((atual) =>
                    atual.filter(
                      (item) =>
                        !(item.recurso === anexo.recurso && item.id === anexo.id),
                    ),
                  )
                }
              >
                <Ic name="x" size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <textarea
        ref={area}
        className="d-chat-ta"
        rows={1}
        value={texto}
        placeholder="Pergunte sobre suas matérias, notas ou qualquer dúvida…"
        aria-label="Mensagem para a IA"
        onChange={(evento) => setTexto(evento.target.value)}
        onKeyDown={(evento) => {
          if (
            evento.key === "Enter" &&
            !evento.shiftKey &&
            !evento.nativeEvent.isComposing
          ) {
            evento.preventDefault();
            enviar();
          }
        }}
      />

      <div className="d-chat-bar">
        <button
          type="button"
          className="d-chat-ib"
          aria-label="Anexar anotação ou material"
          aria-haspopup="dialog"
          disabled={enviando || anexos.length >= MAX_ANEXOS}
          title={
            anexos.length >= MAX_ANEXOS
              ? `Máximo de ${MAX_ANEXOS} anexos`
              : "Anexar anotação ou material"
          }
          onClick={() => setSeletorAberto(true)}
        >
          <Ic name="clip" size={20} />
        </button>
        <span className="d-chat-sp" />
        <span className="d-chat-modelo" title="Modelo usado pelo chat">
          Gemini 3.1 Flash-Lite
        </span>
        <button
          type="button"
          className="d-chat-send"
          aria-label="Enviar mensagem"
          disabled={!pode}
          onClick={enviar}
        >
          <Ic name="arrowUp" size={18} />
        </button>
      </div>
      <SeletorArquivos
        aberto={seletorAberto}
        jaAnexados={anexos}
        limite={MAX_ANEXOS}
        onFechar={() => setSeletorAberto(false)}
        onAnexar={(novos) =>
          setAnexos((atual) =>
            [
              ...atual,
              ...novos.filter(
                (novo) =>
                  !atual.some((item) => item.recurso === novo.recurso && item.id === novo.id),
              ),
            ].slice(0, MAX_ANEXOS),
          )
        }
      />
    </div>
  );
}
