import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { CameraIcon } from "../Icons";
import { Ic } from "../Ic";
import { Modal } from "../Modal";
import { Seg } from "../Seg";
import type {
  Lousa,
  Nota,
  NotaResumo,
  ValidacaoLousa,
} from "../../types";

type LousaImportProps = {
  notaAtual: Nota | null;
  onConcluido: (mensagem: string) => void;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function LousaImport({ notaAtual, onConcluido }: LousaImportProps) {
  const [aberto, setAberto] = useState(false);
  const [caminho, setCaminho] = useState<string | null>(null);
  const [validacao, setValidacao] = useState<ValidacaoLousa | null>(null);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [modo, setModo] = useState<"areas" | "recorte" | "cantos">("areas");
  const [cantos, setCantos] = useState<Array<[number, number]>>([]);
  const [destino, setDestino] = useState<"nova" | "atual" | "outra">(
    notaAtual ? "atual" : "nova",
  );
  const [outraNota, setOutraNota] = useState<NotaResumo | null>(null);
  const [seletorAberto, setSeletorAberto] = useState(false);
  const [listaNotas, setListaNotas] = useState<NotaResumo[]>([]);
  const [buscaNota, setBuscaNota] = useState("");
  const [aceitarMesmoAssim, setAceitarMesmoAssim] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const escolher = useCallback(async () => {
    setErro(null);
    setBusy(true);
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Escolher foto da lousa",
        filters: [{ name: "Imagens", extensions: ["jpg", "jpeg", "png"] }],
      });
      if (!selected || Array.isArray(selected)) {
        return;
      }
      setCaminho(selected);
      setAberto(true);
      setAceitarMesmoAssim(false);
      setModo("areas");
      setOutraNota(null);
      setDestino(notaAtual ? "atual" : "nova");
      const next = await invoke<ValidacaoLousa>("validar_foto_lousa", {
        caminho: selected,
        cantos: null,
      });
      setValidacao(next);
      setCantos(next.cantos);
    } catch (error) {
      setErro(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [notaAtual]);

  const revalidar = useCallback(
    async (points?: Array<[number, number]>) => {
      if (!caminho) {
        return;
      }
      setBusy(true);
      setErro(null);
      try {
        const next = await invoke<ValidacaoLousa>("validar_foto_lousa", {
          caminho,
          cantos: points ?? cantos,
        });
        setValidacao(next);
        setCantos(next.cantos);
      } catch (error) {
        setErro(errorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [caminho, cantos],
  );

  const confirmar = useCallback(async () => {
    if (!validacao || !caminho) {
      return;
    }
    setBusy(true);
    setErro(null);
    try {
      const notaId =
        destino === "atual"
          ? notaAtual?.id ?? null
          : destino === "outra"
            ? outraNota?.id ?? null
            : null;
      const saved = await invoke<Lousa>("salvar_foto_lousa", {
        caminho,
        aceitar: validacao.estado !== "recusada" || aceitarMesmoAssim,
        cantos,
        aulaChave: null,
        notaId,
      });
      if (saved.status === "pronta") {
        onConcluido("Foto salva. A transcrição está pronta nas anotações.");
      } else if (saved.status === "erro") {
        onConcluido(
          "Esta foto já está registrada, mas a transcrição falhou. Abra a foto para tentar de novo.",
        );
      } else {
        onConcluido(
          notaId
            ? "Foto na fila. O conteúdo será anexado a esta anotação quando a transcrição terminar."
            : "Foto na fila. A transcrição vai criar uma anotação nova quando terminar.",
        );
      }
      setAberto(false);
      setValidacao(null);
      setCaminho(null);
    } catch (error) {
      setErro(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [
    aceitarMesmoAssim,
    caminho,
    cantos,
    destino,
    notaAtual,
    onConcluido,
    outraNota,
    validacao,
  ]);

  useEffect(() => {
    if (drag === null) {
      return;
    }
    const move = (event: PointerEvent) => {
      const box = boxRef.current;
      if (!box) {
        return;
      }
      const rect = box.getBoundingClientRect();
      const x = clamp((event.clientX - rect.left) / rect.width);
      const y = clamp((event.clientY - rect.top) / rect.height);
      setCantos((current) =>
        current.map((point, index) =>
          index === drag ? ([x, y] as [number, number]) : point,
        ),
      );
    };
    const up = () => setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [drag]);

  const carregarNotas = useCallback(async () => {
    try {
      setListaNotas(await invoke<NotaResumo[]>("listar_notas"));
    } catch (error) {
      setErro(errorMessage(error));
    }
  }, []);

  const abrirSeletor = () => {
    setSeletorAberto(true);
    void carregarNotas();
  };

  const recusada = validacao?.estado === "recusada";
  const podeConfirmar =
    Boolean(validacao) && (!recusada || aceitarMesmoAssim) && !busy;
  const notasFiltradas = listaNotas.filter((item) =>
    item.titulo.toLowerCase().includes(buscaNota.trim().toLowerCase()),
  );

  return (
    <>
      <button
        type="button"
        className="integration-secondary"
        onClick={() => void escolher()}
        disabled={busy}
      >
        <CameraIcon />
        {busy && !aberto ? "Abrindo…" : "Foto da lousa"}
      </button>

      <Modal
        open={aberto}
        title="Foto da lousa"
        onClose={() => {
          if (!busy) {
            setAberto(false);
          }
        }}
      >
        {validacao ? (
          <div className="d-lv">
            <div className="d-lv-stage">
              {modo === "cantos" ? (
                <div
                  ref={boxRef}
                  className="corner-editor"
                  style={{ touchAction: "none" }}
                >
                  <img src={validacao.original} alt="Lousa para ajuste" draggable={false} />
                  {cantos.map((point, index) => (
                    <button
                      key={index}
                      type="button"
                      className="corner-handle"
                      aria-label={`Canto ${index + 1}`}
                      style={{
                        left: `${point[0] * 100}%`,
                        top: `${point[1] * 100}%`,
                      }}
                      onPointerDown={(event) => {
                        event.preventDefault();
                        setDrag(index);
                      }}
                    />
                  ))}
                </div>
              ) : (
                <img
                  src={modo === "areas" ? validacao.mascara : validacao.previa}
                  alt="Prévia da lousa"
                />
              )}
              {modo !== "cantos" ? (
                <div className="d-lv-badges">
                  <span
                    className={`d-pill ${
                      validacao.estado === "aceita"
                        ? "d-ok"
                        : validacao.estado === "aviso"
                          ? "d-watch"
                          : "d-risk"
                    }`}
                  >
                    <Ic name={validacao.estado === "aceita" ? "tick" : "info"} size={13} />
                    {validacao.estado === "aceita"
                      ? "Aceita"
                      : validacao.estado === "aviso"
                        ? "Com aviso"
                        : "Recusada"}
                    {" · "}
                    {validacao.porcentagemCoberta.toFixed(0)}%
                  </span>
                  {validacao.precisaAjuste ? (
                    <button
                      type="button"
                      className="d-pill d-watch d-lv-hint"
                      onClick={() => setModo("cantos")}
                    >
                      Ajustar cantos
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="d-lv-bar">
              <Seg
                label="Visualização"
                value={modo}
                onChange={setModo}
                options={[
                  { id: "areas", label: "Áreas" },
                  { id: "recorte", label: "Recorte" },
                  { id: "cantos", label: "Cantos" },
                ]}
              />
              {modo === "cantos" ? (
                <button
                  type="button"
                  className="d-btn d-sm2"
                  disabled={busy}
                  onClick={() => void revalidar(cantos)}
                >
                  Recortar de novo
                </button>
              ) : null}
            </div>

            {validacao.motivos.length > 0 ? (
              <ul className="d-lv-why">
                {validacao.motivos.map((motivo) => (
                  <li key={motivo}>{motivo}</li>
                ))}
              </ul>
            ) : null}

            <div className="d-lv-dest">
              <span className="d-lv-label">Salvar em</span>
              <Seg
                label="Destino"
                value={destino}
                onChange={setDestino}
                options={[
                  { id: "nova", label: "Nova anotação" },
                  ...(notaAtual ? [{ id: "atual" as const, label: "Esta anotação" }] : []),
                  { id: "outra", label: "Outra" },
                ]}
              />
            </div>
            {destino === "outra" ? (
              <button type="button" className="d-btn d-sm2 d-lv-pick" onClick={abrirSeletor}>
                {outraNota ? outraNota.titulo : "Escolher anotação"}
              </button>
            ) : null}

            {recusada && validacao.permitirAceitar ? (
              <label className="d-lv-check">
                <input
                  type="checkbox"
                  checked={aceitarMesmoAssim}
                  onChange={(event) => setAceitarMesmoAssim(event.target.checked)}
                />
                Aceitar mesmo assim
              </label>
            ) : null}

            {erro ? (
              <div className="d-notice" role="alert">
                <div className="d-grow">{erro}</div>
              </div>
            ) : null}

            <div className="d-lv-foot">
              <button
                type="button"
                className="d-btn"
                disabled={busy}
                onClick={() => setAberto(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="d-btn d-pri"
                disabled={!podeConfirmar}
                onClick={() => void confirmar()}
              >
                {busy ? "Preparando…" : "Usar esta foto"}
              </button>
            </div>
          </div>
        ) : (
          <div className="mut sm">{erro ?? "Analisando a foto…"}</div>
        )}
      </Modal>

      <Modal
        open={seletorAberto}
        title="Escolher anotação"
        onClose={() => setSeletorAberto(false)}
      >
        <input
          className="integration-field-input"
          type="search"
          value={buscaNota}
          placeholder="Buscar anotação"
          onChange={(event) => setBuscaNota(event.target.value)}
        />
        <div className="lousa-note-list">
          {notasFiltradas.length === 0 ? (
            <div className="mut sm">Nenhuma anotação encontrada.</div>
          ) : (
            notasFiltradas.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`lousa-note-item${outraNota?.id === item.id ? " active" : ""}`}
                onClick={() => {
                  setOutraNota(item);
                  setDestino("outra");
                  setSeletorAberto(false);
                }}
              >
                <span>{item.titulo}</span>
                <span className="mut sm">{item.trecho}</span>
              </button>
            ))
          )}
        </div>
      </Modal>
    </>
  );
}
