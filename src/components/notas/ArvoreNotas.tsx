import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { chaveDeNome, descendentesDe } from "../../lib/notas";
import type { NotaResumo, Pasta, Posicao } from "../../types";
import { Ic } from "../Ic";

type NoPasta = {
  tipo: "pasta";
  id: string;
  nome: string;
  nivel: number;
  paiId: string | null;
  aberta: boolean;
  total: number;
};

type NoNota = {
  tipo: "nota";
  id: string;
  nome: string;
  nivel: number;
  paiId: string | null;
  lousa: boolean;
};

type No = NoPasta | NoNota;

type Alvo = { tipo: "pasta" | "nota"; id: string } | { tipo: "raiz" };

type ArvoreNotasProps = {
  pastas: Pasta[];
  notas: NotaResumo[];
  posicoes: Posicao[];
  notaAtualId: string | null;
  pastaAtualId: string | null;
  expandidas: string[];
  onExpandidas: (ids: string[]) => void;
  onPastaAtual: (id: string | null) => void;
  onAbrirNota: (id: string) => void;
  onNovaNota: (pastaId: string | null) => void;
  onNovaPasta: (paiId: string | null) => Promise<Pasta | null>;
  onRenomearPasta: (id: string, nome: string) => Promise<boolean>;
  onRenomearNota: (id: string, titulo: string) => Promise<boolean>;
  onApagarNota: (id: string) => void;
  onApagarPasta: (id: string) => void;
  onMoverNota: (notaId: string, pastaId: string | null) => void;
  onMoverPasta: (id: string, paiId: string | null) => void;
  onMoverPara: (alvo: { tipo: "pasta" | "nota"; id: string }) => void;
};

const comparar = (a: string, b: string) => a.localeCompare(b, "pt-BR", { numeric: true });
const chaveDoNo = (no: { tipo: string; id: string }) => `${no.tipo}:${no.id}`;

function construirNos(
  pastas: Pasta[],
  notas: NotaResumo[],
  posicoes: Posicao[],
  expandidas: Set<string>,
): No[] {
  const idsDePastas = new Set(pastas.map((pasta) => pasta.id));
  const pastaDaNota = new Map<string, string>();
  for (const posicao of posicoes) {
    if (idsDePastas.has(posicao.pastaId)) {
      pastaDaNota.set(posicao.notaId, posicao.pastaId);
    }
  }
  const filhasDe = new Map<string | null, Pasta[]>();
  for (const pasta of pastas) {
    const pai = pasta.paiId && idsDePastas.has(pasta.paiId) ? pasta.paiId : null;
    const lista = filhasDe.get(pai) ?? [];
    lista.push(pasta);
    filhasDe.set(pai, lista);
  }
  const notasDe = new Map<string | null, NotaResumo[]>();
  for (const nota of notas) {
    const pai = pastaDaNota.get(nota.id) ?? null;
    const lista = notasDe.get(pai) ?? [];
    lista.push(nota);
    notasDe.set(pai, lista);
  }
  const memo = new Map<string, number>();
  const contar = (id: string): number => {
    const guardado = memo.get(id);
    if (guardado !== undefined) {
      return guardado;
    }
    let total = notasDe.get(id)?.length ?? 0;
    for (const filha of filhasDe.get(id) ?? []) {
      total += contar(filha.id);
    }
    memo.set(id, total);
    return total;
  };
  const saida: No[] = [];
  const visitar = (pai: string | null, nivel: number, visitados: Set<string>) => {
    const pastasDoNivel = [...(filhasDe.get(pai) ?? [])].sort((a, b) => comparar(a.nome, b.nome));
    for (const pasta of pastasDoNivel) {
      if (visitados.has(pasta.id)) {
        continue;
      }
      const aberta = expandidas.has(pasta.id);
      saida.push({
        tipo: "pasta",
        id: pasta.id,
        nome: pasta.nome,
        nivel,
        paiId: pai,
        aberta,
        total: contar(pasta.id),
      });
      if (aberta) {
        visitar(pasta.id, nivel + 1, new Set([...visitados, pasta.id]));
      }
    }
    const notasDoNivel = [...(notasDe.get(pai) ?? [])].sort((a, b) => comparar(a.titulo, b.titulo));
    for (const nota of notasDoNivel) {
      saida.push({
        tipo: "nota",
        id: nota.id,
        nome: nota.titulo || "Sem título",
        nivel,
        paiId: pai,
        lousa: Boolean(nota.lousaId),
      });
    }
  };
  visitar(null, 0, new Set());
  return saida;
}

export function ArvoreNotas({
  pastas,
  notas,
  posicoes,
  notaAtualId,
  pastaAtualId,
  expandidas,
  onExpandidas,
  onPastaAtual,
  onAbrirNota,
  onNovaNota,
  onNovaPasta,
  onRenomearPasta,
  onRenomearNota,
  onApagarNota,
  onApagarPasta,
  onMoverNota,
  onMoverPasta,
  onMoverPara,
}: ArvoreNotasProps) {
  const raiz = useRef<HTMLDivElement>(null);
  const [foco, setFoco] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; alvo: Alvo } | null>(null);
  const [renomeando, setRenomeando] = useState<{ tipo: "pasta" | "nota"; id: string } | null>(null);
  const [arrasto, setArrasto] = useState<No | null>(null);
  const [fantasma, setFantasma] = useState<{ x: number; y: number } | null>(null);
  const [alvoDrop, setAlvoDrop] = useState<string | null>(null);
  const suprimirClique = useRef(false);
  const expandidasRef = useRef(expandidas);
  expandidasRef.current = expandidas;

  const conjuntoExpandidas = useMemo(() => new Set(expandidas), [expandidas]);
  const nos = useMemo(
    () => construirNos(pastas, notas, posicoes, conjuntoExpandidas),
    [pastas, notas, posicoes, conjuntoExpandidas],
  );
  const pastaDaNota = useMemo(
    () => new Map(posicoes.map((posicao) => [posicao.notaId, posicao.pastaId])),
    [posicoes],
  );

  const chaveFocada =
    foco && nos.some((no) => chaveDoNo(no) === foco)
      ? foco
      : notaAtualId && nos.some((no) => no.tipo === "nota" && no.id === notaAtualId)
        ? `nota:${notaAtualId}`
        : nos[0]
          ? chaveDoNo(nos[0])
          : null;

  const focar = useCallback((chave: string) => {
    setFoco(chave);
    requestAnimationFrame(() =>
      raiz.current?.querySelector<HTMLElement>(`[data-chave="${CSS.escape(chave)}"]`)?.focus(),
    );
  }, []);

  const alternar = useCallback(
    (id: string, abrir?: boolean) => {
      const atuais = new Set(expandidasRef.current);
      const deveAbrir = abrir ?? !atuais.has(id);
      if (deveAbrir) {
        atuais.add(id);
      } else {
        atuais.delete(id);
      }
      onExpandidas([...atuais]);
    },
    [onExpandidas],
  );

  const iniciarRenomear = useCallback((tipo: "pasta" | "nota", id: string) => {
    setMenu(null);
    setRenomeando({ tipo, id });
  }, []);

  const criarPasta = useCallback(
    async (paiId: string | null) => {
      setMenu(null);
      const criada = await onNovaPasta(paiId);
      if (!criada) {
        return;
      }
      if (paiId) {
        alternar(paiId, true);
      }
      setRenomeando({ tipo: "pasta", id: criada.id });
      focar(`pasta:${criada.id}`);
    },
    [alternar, focar, onNovaPasta],
  );

  const confirmarRenomear = async (no: No, valor: string) => {
    setRenomeando(null);
    const texto = valor.trim();
    if (!texto || texto === no.nome) {
      return;
    }
    if (no.tipo === "pasta") {
      await onRenomearPasta(no.id, texto);
    } else {
      await onRenomearNota(no.id, texto);
    }
  };

  const abrirMenu = (evento: ReactMouseEvent, alvo: Alvo) => {
    evento.preventDefault();
    evento.stopPropagation();
    if (alvo.tipo !== "raiz") {
      setFoco(`${alvo.tipo}:${alvo.id}`);
    }
    setMenu({ x: evento.clientX, y: evento.clientY, alvo });
  };

  const ativar = (no: No) => {
    if (suprimirClique.current) {
      return;
    }
    if (no.tipo === "pasta") {
      onPastaAtual(no.id);
      alternar(no.id);
    } else {
      onPastaAtual(no.paiId);
      onAbrirNota(no.id);
    }
  };

  const destinoValido = useCallback(
    (no: No, destino: string | null): boolean => {
      if (destino === null) {
        return false;
      }
      if (no.tipo === "nota") {
        return destino !== (pastaDaNota.get(no.id) ?? "");
      }
      if (destino === no.id || descendentesDe(pastas, no.id).has(destino)) {
        return false;
      }
      return destino !== (no.paiId ?? "");
    },
    [pastaDaNota, pastas],
  );

  const destinoNoPonto = (x: number, y: number): string | null => {
    const elemento = document.elementFromPoint(x, y) as HTMLElement | null;
    const alvo = elemento?.closest<HTMLElement>("[data-destino]");
    if (!alvo || !raiz.current?.contains(alvo)) {
      return null;
    }
    return alvo.dataset.destino ?? "";
  };

  const aoPressionar = (evento: ReactPointerEvent, no: No) => {
    if (evento.button !== 0 || evento.pointerType === "touch" || renomeando) {
      return;
    }
    if ((evento.target as HTMLElement).closest("input")) {
      return;
    }
    const inicio = { x: evento.clientX, y: evento.clientY };
    let arrastando = false;
    let ultimoDestino: string | null = null;
    let temporizador: number | null = null;

    const limparTemporizador = () => {
      if (temporizador !== null) {
        window.clearTimeout(temporizador);
        temporizador = null;
      }
    };
    const encerrar = () => {
      limparTemporizador();
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", cancelar);
      window.removeEventListener("keydown", teclar);
      setArrasto(null);
      setFantasma(null);
      setAlvoDrop(null);
    };
    const mover = (e: PointerEvent) => {
      if (!arrastando) {
        if (Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) < 6) {
          return;
        }
        arrastando = true;
        setArrasto(no);
        setMenu(null);
      }
      setFantasma({ x: e.clientX, y: e.clientY });
      const destino = destinoNoPonto(e.clientX, e.clientY);
      const valido = destinoValido(no, destino);
      setAlvoDrop(valido ? destino : null);
      if (destino !== ultimoDestino) {
        ultimoDestino = destino;
        limparTemporizador();
        if (valido && destino && !expandidasRef.current.includes(destino)) {
          temporizador = window.setTimeout(() => alternar(destino, true), 700);
        }
      }
    };
    const soltar = (e: PointerEvent) => {
      const destino = arrastando ? destinoNoPonto(e.clientX, e.clientY) : null;
      const executar = arrastando && destinoValido(no, destino);
      if (arrastando) {
        suprimirClique.current = true;
        window.setTimeout(() => {
          suprimirClique.current = false;
        }, 60);
      }
      encerrar();
      if (executar && destino !== null) {
        if (no.tipo === "nota") {
          onMoverNota(no.id, destino || null);
        } else {
          onMoverPasta(no.id, destino || null);
        }
        if (destino) {
          alternar(destino, true);
        }
      }
    };
    const cancelar = () => encerrar();
    const teclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        encerrar();
      }
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", cancelar);
    window.addEventListener("keydown", teclar);
  };

  const aoTeclar = (evento: ReactKeyboardEvent, no: No, indice: number) => {
    if ((evento.target as HTMLElement).tagName === "INPUT") {
      return;
    }
    const ir = (alvo: No | undefined) => {
      if (alvo) {
        evento.preventDefault();
        focar(chaveDoNo(alvo));
      }
    };
    switch (evento.key) {
      case "ArrowDown":
        ir(nos[indice + 1]);
        break;
      case "ArrowUp":
        ir(nos[indice - 1]);
        break;
      case "Home":
        ir(nos[0]);
        break;
      case "End":
        ir(nos[nos.length - 1]);
        break;
      case "ArrowRight":
        if (no.tipo === "pasta") {
          evento.preventDefault();
          if (!no.aberta) {
            alternar(no.id, true);
          } else {
            ir(nos[indice + 1]?.paiId === no.id ? nos[indice + 1] : undefined);
          }
        }
        break;
      case "ArrowLeft":
        evento.preventDefault();
        if (no.tipo === "pasta" && no.aberta) {
          alternar(no.id, false);
        } else if (no.paiId) {
          ir(nos.find((candidato) => candidato.tipo === "pasta" && candidato.id === no.paiId));
        }
        break;
      case "Enter":
      case " ":
        evento.preventDefault();
        ativar(no);
        break;
      case "F2":
        evento.preventDefault();
        iniciarRenomear(no.tipo, no.id);
        break;
      case "Delete":
        evento.preventDefault();
        if (no.tipo === "pasta") {
          onApagarPasta(no.id);
        } else {
          onApagarNota(no.id);
        }
        break;
      case "ContextMenu": {
        evento.preventDefault();
        const caixa = (evento.currentTarget as HTMLElement).getBoundingClientRect();
        setMenu({ x: caixa.left + 24, y: caixa.bottom, alvo: { tipo: no.tipo, id: no.id } });
        break;
      }
      default:
        if (evento.shiftKey && evento.key === "F10") {
          evento.preventDefault();
          const caixa = (evento.currentTarget as HTMLElement).getBoundingClientRect();
          setMenu({ x: caixa.left + 24, y: caixa.bottom, alvo: { tipo: no.tipo, id: no.id } });
        }
    }
  };

  const destinoDoNo = (no: No) => (no.tipo === "pasta" ? no.id : (no.paiId ?? ""));

  return (
    <div
      ref={raiz}
      className={`d-tree${alvoDrop === "" ? " d-drop-raiz" : ""}${arrasto ? " d-arrastando" : ""}`}
      role="tree"
      aria-label="Pastas e anotações"
      data-destino=""
      onContextMenu={(evento) => abrirMenu(evento, { tipo: "raiz" })}
      onClick={(evento) => {
        if (evento.target === evento.currentTarget) {
          onPastaAtual(null);
        }
      }}
    >
      {nos.map((no, indice) => {
        const chave = chaveDoNo(no);
        const selecionado = no.tipo === "nota" ? no.id === notaAtualId : no.id === pastaAtualId;
        const editando = renomeando?.tipo === no.tipo && renomeando.id === no.id;
        return (
          <div
            key={chave}
            role="treeitem"
            className={`d-tree-i${no.tipo === "pasta" ? " d-tree-pasta" : " d-tree-nota"}${
              alvoDrop !== null && alvoDrop === no.id && no.tipo === "pasta" ? " d-drop" : ""
            }${arrasto && chaveDoNo(arrasto) === chave ? " d-arrastado" : ""}`}
            style={{ ["--nivel" as string]: no.nivel }}
            tabIndex={chaveFocada === chave ? 0 : -1}
            data-chave={chave}
            data-destino={destinoDoNo(no)}
            aria-level={no.nivel + 1}
            aria-selected={selecionado}
            aria-expanded={no.tipo === "pasta" ? no.aberta : undefined}
            aria-current={no.tipo === "nota" && no.id === notaAtualId ? "true" : undefined}
            onClick={(evento) => {
              evento.stopPropagation();
              ativar(no);
            }}
            onContextMenu={(evento) => abrirMenu(evento, { tipo: no.tipo, id: no.id })}
            onFocus={() => setFoco(chave)}
            onKeyDown={(evento) => aoTeclar(evento, no, indice)}
            onPointerDown={(evento) => aoPressionar(evento, no)}
          >
            <span className="d-tree-row">
              {no.tipo === "pasta" ? (
                <span
                  className={`d-tree-chev${no.aberta ? " d-open" : ""}`}
                  aria-hidden="true"
                  onClick={(evento) => {
                    evento.stopPropagation();
                    alternar(no.id);
                  }}
                >
                  <Ic name="chev" size={14} />
                </span>
              ) : (
                <span className="d-tree-chev d-vazio" aria-hidden="true" />
              )}
              <span className={`d-tree-ic${no.tipo === "pasta" ? " d-pasta" : ""}`} aria-hidden="true">
                <Ic name={no.tipo === "pasta" ? "folder" : no.lousa ? "camera" : "notes"} size={16} />
              </span>
              {editando ? (
                <EditorDeNome
                  inicial={no.nome}
                  rotulo={no.tipo === "pasta" ? "Nome da pasta" : "Título da anotação"}
                  limite={no.tipo === "pasta" ? 80 : 200}
                  conflito={
                    no.tipo === "pasta"
                      ? (valor) =>
                          pastas.some(
                            (pasta) =>
                              pasta.id !== no.id &&
                              (pasta.paiId ?? null) === (no.paiId ?? null) &&
                              chaveDeNome(pasta.nome) === chaveDeNome(valor),
                          )
                            ? "Já existe uma pasta com esse nome aqui"
                            : null
                      : undefined
                  }
                  onConfirmar={(valor) => void confirmarRenomear(no, valor)}
                  onCancelar={(devolverFoco) => {
                    setRenomeando(null);
                    if (devolverFoco) {
                      focar(chave);
                    }
                  }}
                />
              ) : (
                <span className="d-tree-nome" title={no.nome}>
                  {no.nome}
                </span>
              )}
              {no.tipo === "pasta" && !editando ? (
                <small className="d-tree-n">{no.total}</small>
              ) : null}
            </span>
          </div>
        );
      })}

      {arrasto && fantasma
        ? createPortal(
            <div className="d-tree-ghost" style={{ left: fantasma.x + 12, top: fantasma.y + 10 }}>
              <Ic name={arrasto.tipo === "pasta" ? "folder" : "notes"} size={14} />
              {arrasto.nome}
            </div>,
            document.body,
          )
        : null}

      {menu ? (
        <MenuContexto
          x={menu.x}
          y={menu.y}
          alvo={menu.alvo}
          nos={nos}
          onFechar={() => setMenu(null)}
          acoes={{
            abrir: (id) => {
              onAbrirNota(id);
            },
            novaNota: (pasta) => {
              setMenu(null);
              onNovaNota(pasta);
            },
            novaPasta: (pai) => void criarPasta(pai),
            renomear: iniciarRenomear,
            mover: (alvo) => {
              setMenu(null);
              onMoverPara(alvo);
            },
            apagar: (alvo) => {
              setMenu(null);
              if (alvo.tipo === "pasta") {
                onApagarPasta(alvo.id);
              } else {
                onApagarNota(alvo.id);
              }
            },
          }}
        />
      ) : null}
    </div>
  );
}

function EditorDeNome({
  inicial,
  rotulo,
  limite,
  conflito,
  onConfirmar,
  onCancelar,
}: {
  inicial: string;
  rotulo: string;
  limite: number;
  conflito?: (valor: string) => string | null;
  onConfirmar: (valor: string) => void;
  onCancelar: (devolverFoco: boolean) => void;
}) {
  const [valor, setValor] = useState(inicial);
  const [tremendo, setTremendo] = useState(false);
  const encerrado = useRef(false);
  const limpo = valor.trim();
  const aviso = limpo === "" ? "O nome não pode ficar vazio" : (conflito?.(limpo) ?? null);
  const idAviso = useRef(`aviso-${Math.random().toString(36).slice(2, 8)}`).current;

  const concluir = (confirmar: boolean, porTeclado = true) => {
    if (encerrado.current) {
      return;
    }
    if (confirmar && aviso) {
      setTremendo(true);
      window.setTimeout(() => setTremendo(false), 300);
      return;
    }
    encerrado.current = true;
    if (confirmar && limpo !== inicial.trim()) {
      onConfirmar(valor);
    } else {
      onCancelar(porTeclado);
    }
  };

  return (
    <span className={`d-edit${tremendo ? " d-tremer" : ""}`} data-invalido={aviso ? "" : undefined}>
      <input
        autoFocus
        value={valor}
        maxLength={limite}
        spellCheck={false}
        autoComplete="off"
        aria-label={rotulo}
        aria-invalid={aviso ? true : undefined}
        aria-describedby={aviso ? idAviso : undefined}
        title="Enter confirma, Esc cancela"
        onChange={(evento) => setValor(evento.target.value)}
        onFocus={(evento) => evento.currentTarget.select()}
        onClick={(evento) => evento.stopPropagation()}
        onKeyDown={(evento) => {
          evento.stopPropagation();
          if (evento.key === "Enter") {
            evento.preventDefault();
            concluir(true);
          } else if (evento.key === "Escape") {
            evento.preventDefault();
            concluir(false);
          }
        }}
        onBlur={() => concluir(!aviso, false)}
      />
      {aviso ? (
        <span id={idAviso} role="alert" className="d-edit-aviso">
          {aviso}
        </span>
      ) : valor.length > limite - 16 ? (
        <span className="d-edit-dica" aria-hidden="true">
          {valor.length}/{limite}
        </span>
      ) : (
        <kbd className="d-edit-dica" aria-hidden="true">
          ↵
        </kbd>
      )}
    </span>
  );
}

type Acoes = {
  abrir: (id: string) => void;
  novaNota: (pasta: string | null) => void;
  novaPasta: (pai: string | null) => void;
  renomear: (tipo: "pasta" | "nota", id: string) => void;
  mover: (alvo: { tipo: "pasta" | "nota"; id: string }) => void;
  apagar: (alvo: { tipo: "pasta" | "nota"; id: string }) => void;
};

type ItemMenu = {
  rotulo: string;
  icone: string;
  perigo?: boolean;
  atalho?: string;
  acao: () => void;
};

function MenuContexto({
  x,
  y,
  alvo,
  nos,
  onFechar,
  acoes,
}: {
  x: number;
  y: number;
  alvo: Alvo;
  nos: No[];
  onFechar: () => void;
  acoes: Acoes;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [posicao, setPosicao] = useState({ x, y });

  useLayoutEffect(() => {
    const elemento = caixa.current;
    if (!elemento) {
      return;
    }
    const { width, height } = elemento.getBoundingClientRect();
    setPosicao({
      x: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
    elemento.querySelector<HTMLElement>("button")?.focus();
  }, [x, y]);

  useEffect(() => {
    const fora = (evento: MouseEvent) => {
      if (!caixa.current?.contains(evento.target as Node)) {
        onFechar();
      }
    };
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.preventDefault();
        onFechar();
      }
    };
    const rolagem = () => onFechar();
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    window.addEventListener("blur", rolagem);
    window.addEventListener("resize", rolagem);
    window.addEventListener("wheel", rolagem, { passive: true });
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("blur", rolagem);
      window.removeEventListener("resize", rolagem);
      window.removeEventListener("wheel", rolagem);
    };
  }, [onFechar]);

  const no =
    alvo.tipo === "raiz" ? undefined : nos.find((item) => item.tipo === alvo.tipo && item.id === alvo.id);
  const grupos: ItemMenu[][] = [];
  if (alvo.tipo === "raiz") {
    grupos.push([
      { rotulo: "Nova anotação", icone: "plus", acao: () => acoes.novaNota(null) },
      { rotulo: "Nova pasta", icone: "folderPlus", acao: () => acoes.novaPasta(null) },
    ]);
  } else if (alvo.tipo === "pasta") {
    grupos.push([
      { rotulo: "Nova anotação aqui", icone: "plus", acao: () => acoes.novaNota(alvo.id) },
      { rotulo: "Nova pasta aqui", icone: "folderPlus", acao: () => acoes.novaPasta(alvo.id) },
    ]);
    grupos.push([
      { rotulo: "Renomear", icone: "edit", atalho: "F2", acao: () => acoes.renomear("pasta", alvo.id) },
      { rotulo: "Mover para…", icone: "moveTo", acao: () => acoes.mover({ tipo: "pasta", id: alvo.id }) },
    ]);
    grupos.push([
      {
        rotulo: "Apagar pasta…",
        icone: "trash",
        perigo: true,
        atalho: "Del",
        acao: () => acoes.apagar({ tipo: "pasta", id: alvo.id }),
      },
    ]);
  } else {
    grupos.push([
      { rotulo: "Abrir", icone: "notes", acao: () => { onFechar(); acoes.abrir(alvo.id); } },
      { rotulo: "Nova anotação na mesma pasta", icone: "plus", acao: () => acoes.novaNota(no?.paiId ?? null) },
      { rotulo: "Nova pasta aqui", icone: "folderPlus", acao: () => acoes.novaPasta(no?.paiId ?? null) },
    ]);
    grupos.push([
      { rotulo: "Renomear", icone: "edit", atalho: "F2", acao: () => acoes.renomear("nota", alvo.id) },
      { rotulo: "Mover para…", icone: "moveTo", acao: () => acoes.mover({ tipo: "nota", id: alvo.id }) },
    ]);
    grupos.push([
      {
        rotulo: "Apagar anotação…",
        icone: "trash",
        perigo: true,
        atalho: "Del",
        acao: () => acoes.apagar({ tipo: "nota", id: alvo.id }),
      },
    ]);
  }

  const aoTeclar = (evento: ReactKeyboardEvent) => {
    const botoes = [...(caixa.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const atual = botoes.indexOf(document.activeElement as HTMLElement);
    if (evento.key === "ArrowDown") {
      evento.preventDefault();
      botoes[(atual + 1) % botoes.length]?.focus();
    } else if (evento.key === "ArrowUp") {
      evento.preventDefault();
      botoes[(atual - 1 + botoes.length) % botoes.length]?.focus();
    }
  };

  return createPortal(
    <div
      ref={caixa}
      className="d-fpop d-menu d-tree-menu"
      role="menu"
      style={{ left: posicao.x, top: posicao.y }}
      onContextMenu={(evento) => evento.preventDefault()}
      onKeyDown={aoTeclar}
    >
      {grupos.map((grupo, indice) => (
        <div key={indice} role="group">
          {indice > 0 ? <hr /> : null}
          {grupo.map((item) => (
            <button
              key={item.rotulo}
              type="button"
              role="menuitem"
              className={`d-it${item.perigo ? " d-dg" : ""}`}
              onClick={item.acao}
            >
              <Ic name={item.icone} size={17} />
              <span className="d-tree-menu-t">{item.rotulo}</span>
              {item.atalho ? <kbd>{item.atalho}</kbd> : null}
            </button>
          ))}
        </div>
      ))}
    </div>,
    document.body,
  );
}
