import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { FileIcon, type FileFormat } from "./FileIcon";
import { Ic } from "./Ic";
import { PastaGlifo } from "./PastaGlifo";

type View = "grade" | "lista" | "galeria";
type SortKey = "nome" | "tipo" | "data";
type Sort = { key: SortKey; dir: "asc" | "desc" };

export type LinhaExplorador = {
  id: string;
  nome: string;
  tipo: string;
  formato: FileFormat | "pasta";
  tempo: number;
  data: string | null;
  descricao?: string | null;
  estado?: string | null;
  aviso?: string | null;
};

export type AbaExplorador = { id: string; rotulo: string; total: number };

export type AcaoExplorador = {
  rotulo: string;
  icone: string;
  acao: () => void;
  desabilitada?: boolean;
};

type ExploradorBaseProps = {
  aberto: boolean;
  titulo: string;
  subtitulo: string;
  linhas: LinhaExplorador[];
  consulta: string;
  onConsulta: (valor: string) => void;
  selecionados: string[];
  onSelecionar: (id: string, somar: boolean) => void;
  onAbrir: (id: string) => void;
  verbo: (linha: LinhaExplorador) => string;
  ocupado?: (linha: LinhaExplorador) => boolean;
  menu?: (linha: LinhaExplorador) => AcaoExplorador[];
  vazio: string;
  rotuloData?: string;
  rodape?: ReactNode;
  selecionarNoToque?: boolean;
  resumoSelecao?: string;
  abas?: AbaExplorador[];
  abaAtiva?: string;
  onAba?: (id: string) => void;
  onVoltar?: () => void;
  onFechar: () => void;
};

const VIEWS: Array<{ id: View; label: string; icon: "grid" | "list" | "gallery" }> = [
  { id: "grade", label: "Grade", icon: "grid" },
  { id: "lista", label: "Lista", icon: "list" },
  { id: "galeria", label: "Galeria", icon: "gallery" },
];

const SORTS: Array<{ id: SortKey; label: string; first: "asc" | "desc" }> = [
  { id: "nome", label: "Nome", first: "asc" },
  { id: "tipo", label: "Tipo", first: "asc" },
  { id: "data", label: "Data", first: "desc" },
];

function ViewGlyph({ name }: { name: "grid" | "list" | "gallery" }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (name === "grid") {
    return (
      <svg {...common}>
        <rect x="3" y="3" width="7" height="7" rx="1.5" />
        <rect x="14" y="3" width="7" height="7" rx="1.5" />
        <rect x="3" y="14" width="7" height="7" rx="1.5" />
        <rect x="14" y="14" width="7" height="7" rx="1.5" />
      </svg>
    );
  }
  if (name === "list") {
    return (
      <svg {...common}>
        <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="3" y="3" width="18" height="12" rx="2" />
      <path d="M5 19h2M11 19h2M17 19h2" />
    </svg>
  );
}

function MenuItem({
  x,
  y,
  acoes,
  onFechar,
}: {
  x: number;
  y: number;
  acoes: AcaoExplorador[];
  onFechar: () => void;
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
    elemento.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, [x, y]);

  useEffect(() => {
    const fora = (evento: MouseEvent) => {
      if (!caixa.current?.contains(evento.target as Node)) {
        onFechar();
      }
    };
    const tecla = (evento: KeyboardEvent) => {
      if (evento.key === "Escape" || evento.key === "Tab") {
        evento.preventDefault();
        evento.stopPropagation();
        onFechar();
      }
    };
    const sair = () => onFechar();
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla, true);
    window.addEventListener("blur", sair);
    window.addEventListener("resize", sair);
    window.addEventListener("wheel", sair, { passive: true });
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla, true);
      window.removeEventListener("blur", sair);
      window.removeEventListener("resize", sair);
      window.removeEventListener("wheel", sair);
    };
  }, [onFechar]);

  const aoTeclar = (evento: ReactKeyboardEvent) => {
    evento.stopPropagation();
    const botoes = [
      ...(caixa.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? []),
    ];
    if (botoes.length === 0) {
      return;
    }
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
      {acoes.map((item) => (
        <button
          key={item.rotulo}
          type="button"
          role="menuitem"
          className="d-it"
          disabled={item.desabilitada}
          onClick={() => {
            onFechar();
            item.acao();
          }}
        >
          <Ic name={item.icone} size={17} />
          <span className="d-tree-menu-t">{item.rotulo}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}

function Icone({ linha }: { linha: LinhaExplorador }) {
  return linha.formato === "pasta" ? <PastaGlifo /> : <FileIcon format={linha.formato} />;
}

export function ExploradorBase({
  aberto,
  titulo,
  subtitulo,
  linhas,
  consulta,
  onConsulta,
  selecionados,
  onSelecionar,
  onAbrir,
  verbo,
  ocupado,
  menu,
  vazio,
  rotuloData = "Publicado",
  rodape,
  selecionarNoToque = false,
  resumoSelecao,
  abas,
  abaAtiva,
  onAba,
  onVoltar,
  onFechar,
}: ExploradorBaseProps) {
  const idTitulo = useId();
  const fechar = useRef<HTMLButtonElement>(null);
  const corpo = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>("lista");
  const [sort, setSort] = useState<Sort>({ key: "nome", dir: "asc" });
  const [contexto, setContexto] = useState<{
    x: number;
    y: number;
    acoes: AcaoExplorador[];
    origem: HTMLElement | null;
  } | null>(null);

  useEffect(() => {
    if (!aberto) {
      return;
    }
    const anterior = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    fechar.current?.focus();
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape" && !evento.defaultPrevented) {
        evento.preventDefault();
        onFechar();
      }
    };
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("keydown", aoTeclar);
      setContexto(null);
      document.body.style.overflow = overflow;
      anterior?.focus();
    };
  }, [onFechar, aberto]);

  const ordenadas = useMemo(() => {
    const fator = sort.dir === "asc" ? 1 : -1;
    return [...linhas].sort((a, b) => {
      const pastaA = a.formato === "pasta";
      const pastaB = b.formato === "pasta";
      if (pastaA !== pastaB) {
        return pastaA ? -1 : 1;
      }
      let resultado = 0;
      if (sort.key === "data") {
        resultado = a.tempo - b.tempo;
      } else if (sort.key === "tipo") {
        resultado = a.tipo.localeCompare(b.tipo, "pt-BR");
      }
      if (resultado === 0) {
        return (
          a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }) *
          (sort.key === "nome" ? fator : 1)
        );
      }
      return resultado * fator;
    });
  }, [linhas, sort]);

  if (!aberto) {
    return null;
  }

  const abrirMenu = (linha: LinhaExplorador, x: number, y: number, origem: HTMLElement) => {
    const acoes = menu?.(linha) ?? [];
    if (acoes.length === 0) {
      return;
    }
    if (!selecionados.includes(linha.id)) {
      onSelecionar(linha.id, false);
    }
    setContexto({ x, y, acoes, origem });
  };

  const fecharMenu = () => {
    const origem = contexto?.origem;
    setContexto(null);
    origem?.focus();
  };

  const soPastas = ordenadas.length > 0 && ordenadas.every((linha) => linha.formato === "pasta");
  const visao: View = view === "galeria" && soPastas ? "grade" : view;
  const ativa = ordenadas.find((linha) => selecionados.includes(linha.id)) ?? null;
  const arquivos = ordenadas.filter((linha) => linha.formato !== "pasta");
  const palco =
    ativa && ativa.formato !== "pasta"
      ? ativa
      : visao === "galeria"
        ? (arquivos[0] ?? null)
        : null;
  const toque = window.matchMedia("(pointer: coarse)").matches;

  const escolher = (linha: LinhaExplorador, evento?: React.MouseEvent) => {
    if (toque && !selecionarNoToque) {
      onAbrir(linha.id);
      return;
    }
    onSelecionar(linha.id, Boolean(evento && (evento.ctrlKey || evento.metaKey)));
  };

  const alternarOrdem = (chave: SortKey) => {
    setSort((atual) =>
      atual.key === chave
        ? { key: chave, dir: atual.dir === "asc" ? "desc" : "asc" }
        : { key: chave, dir: SORTS.find((opcao) => opcao.id === chave)?.first ?? "asc" },
    );
  };

  const aoTeclar = (evento: React.KeyboardEvent) => {
    const alvo = evento.target as HTMLElement;
    if (alvo.tagName === "INPUT" || alvo.tagName === "SELECT") {
      return;
    }
    if (onVoltar && (evento.key === "Backspace" || (evento.altKey && evento.key === "ArrowLeft"))) {
      evento.preventDefault();
      onVoltar();
      return;
    }
    const teclas = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];
    if (!teclas.includes(evento.key) || ordenadas.length === 0) {
      return;
    }
    evento.preventDefault();
    const atual = ordenadas.findIndex((linha) => linha.id === (palco?.id ?? ativa?.id ?? null));
    const passo = evento.key === "ArrowLeft" || evento.key === "ArrowUp" ? -1 : 1;
    const proxima = ordenadas[Math.min(ordenadas.length - 1, Math.max(0, atual + passo))];
    if (!proxima) {
      return;
    }
    onSelecionar(proxima.id, false);
    requestAnimationFrame(() =>
      corpo.current
        ?.querySelector<HTMLElement>(`[data-row="${CSS.escape(proxima.id)}"]`)
        ?.focus(),
    );
  };

  const propriedades = (linha: LinhaExplorador) => ({
    "data-row": linha.id,
    "data-bloqueado": linha.aviso ? "" : undefined,
    "aria-selected": selecionados.includes(linha.id),
    "aria-disabled": linha.aviso ? true : undefined,
    title: linha.aviso ?? linha.descricao ?? linha.nome,
    onClick: (evento: React.MouseEvent) => escolher(linha, evento),
    onDoubleClick: () => onAbrir(linha.id),
    onContextMenu: (evento: React.MouseEvent<HTMLElement>) => {
      evento.preventDefault();
      if (menu) {
        abrirMenu(linha, evento.clientX, evento.clientY, evento.currentTarget);
      }
    },
    onKeyDown: (evento: React.KeyboardEvent<HTMLElement>) => {
      if (evento.key === "Enter") {
        evento.preventDefault();
        onAbrir(linha.id);
      } else if (menu && (evento.key === "ContextMenu" || (evento.shiftKey && evento.key === "F10"))) {
        evento.preventDefault();
        const caixa = evento.currentTarget.getBoundingClientRect();
        abrirMenu(linha, caixa.left + 24, caixa.bottom, evento.currentTarget);
      }
    },
  });

  const selecionadaTexto =
    selecionados.length > 1
      ? ` · ${selecionados.length} selecionados`
      : ativa
        ? ` · “${ativa.nome}” selecionado`
        : "";

  return createPortal(
    <div
      className="d-fw-back"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget) {
          onFechar();
        }
      }}
    >
      <div
        className="d-fw"
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        onKeyDown={aoTeclar}
      >
        <div className="d-fw-bar">
          <button
            ref={fechar}
            type="button"
            className="d-fw-x"
            aria-label="Fechar"
            onClick={onFechar}
          >
            <Ic name="x" size={16} />
          </button>
          {onVoltar ? (
            <button type="button" className="d-fw-x" aria-label="Voltar" onClick={onVoltar}>
              <Ic name="back" size={16} />
            </button>
          ) : null}
          <div className="d-fw-name">
            <b id={idTitulo} title={titulo}>
              {titulo}
            </b>
          </div>
          <div className="d-fw-views" role="group" aria-label="Modo de exibição">
            {VIEWS.map((opcao) => (
              <button
                key={opcao.id}
                type="button"
                className={view === opcao.id ? "d-on" : undefined}
                aria-pressed={view === opcao.id}
                aria-label={opcao.label}
                title={opcao.label}
                onClick={() => setView(opcao.id)}
              >
                <ViewGlyph name={opcao.icon} />
              </button>
            ))}
          </div>
          <label className="d-fw-sort">
            <span className="d-fw-sr">Ordenar por</span>
            <select
              value={sort.key}
              aria-label="Ordenar por"
              onChange={(evento) => {
                const chave = evento.target.value as SortKey;
                setSort({
                  key: chave,
                  dir: SORTS.find((opcao) => opcao.id === chave)?.first ?? "asc",
                });
              }}
            >
              {SORTS.map((opcao) => (
                <option key={opcao.id} value={opcao.id}>
                  {opcao.label}
                </option>
              ))}
            </select>
          </label>
          <label className="d-fw-search">
            <Ic name="search" size={15} />
            <input
              type="search"
              value={consulta}
              placeholder="Buscar"
              aria-label="Buscar"
              onChange={(evento) => onConsulta(evento.target.value)}
            />
          </label>
        </div>

        {abas && abas.length > 0 ? (
          <div className="d-fw-tabs" role="tablist" aria-label="Tipo de arquivo">
            {abas.map((aba) => (
              <button
                key={aba.id}
                type="button"
                role="tab"
                className="d-fw-tab"
                aria-selected={abaAtiva === aba.id}
                onClick={() => onAba?.(aba.id)}
              >
                {aba.rotulo}
                <small>{aba.total}</small>
              </button>
            ))}
          </div>
        ) : null}

        <div
          className="d-fw-body"
          ref={corpo}
          onClick={(evento) => {
            if (evento.target === evento.currentTarget && ativa) {
              onSelecionar(ativa.id, true);
            }
          }}
        >
          {ordenadas.length === 0 ? (
            <div className="d-fw-empty">
              {consulta ? `Nada encontrado para “${consulta}”` : vazio}
            </div>
          ) : visao === "grade" ? (
            <div
              className="d-fw-grid"
              role="listbox"
              aria-multiselectable="true"
              aria-label="Itens"
            >
              {ordenadas.map((linha) => (
                <button
                  key={linha.id}
                  type="button"
                  role="option"
                  className="d-fw-gi"
                  {...propriedades(linha)}
                >
                  <span className="d-fw-gbox">
                    <Icone linha={linha} />
                    {linha.estado === "Baixado" ? (
                      <span className="d-fw-ok" aria-label="Baixado">
                        <Ic name="tick" size={12} />
                      </span>
                    ) : null}
                  </span>
                  <span className="d-fw-gname">{linha.nome}</span>
                  {linha.formato === "pasta" ? (
                    <span className="d-fw-gsub">{linha.tipo}</span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : visao === "lista" ? (
            <div
              className="d-fw-list"
              role="listbox"
              aria-multiselectable="true"
              aria-label="Itens"
            >
              <div className="d-fw-lh">
                {SORTS.map((opcao) => (
                  <button
                    key={opcao.id}
                    type="button"
                    className={`d-fw-h-${opcao.id}${sort.key === opcao.id ? " d-on" : ""}`}
                    onClick={() => alternarOrdem(opcao.id)}
                  >
                    {opcao.id === "data" ? rotuloData : opcao.label}
                    {sort.key === opcao.id ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
                  </button>
                ))}
              </div>
              {ordenadas.map((linha) => (
                <button
                  key={linha.id}
                  type="button"
                  role="option"
                  className="d-fw-lr"
                  {...propriedades(linha)}
                >
                  <span className="d-fw-mini">
                    {linha.formato === "pasta" ? (
                      <span className="d-fw-mini-pasta">
                        <PastaGlifo tamanho={30} />
                      </span>
                    ) : (
                      <FileIcon format={linha.formato} />
                    )}
                  </span>
                  <span className="d-fw-lname">
                    {linha.nome}
                    {linha.aviso ? <em className="d-fw-bloq">{linha.aviso}</em> : null}
                    {!linha.aviso && linha.estado ? <em>{linha.estado}</em> : null}
                  </span>
                  <span className="d-fw-lkind">{linha.tipo}</span>
                  <span className="d-fw-ldate">{linha.data ?? "—"}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="d-fw-gal">
              <div className="d-fw-stage">
                {palco && palco.formato !== "pasta" ? (
                  <>
                    <div className="d-fw-hero">
                      <FileIcon format={palco.formato} />
                    </div>
                    <div className="d-fw-info">
                      <b>{palco.nome}</b>
                      <span>{palco.tipo}</span>
                      {palco.data ? <span>{rotuloData} em {palco.data}</span> : null}
                      {palco.descricao ? <p>{palco.descricao}</p> : null}
                      {palco.aviso ? <span className="d-fw-bloq">{palco.aviso}</span> : null}
                      {!palco.aviso && palco.estado ? (
                        <span className="d-fw-st">{palco.estado}</span>
                      ) : null}
                      <button
                        type="button"
                        className="d-btn d-pri d-sm2"
                        disabled={Boolean(palco.aviso) || Boolean(ocupado?.(palco))}
                        onClick={() => onAbrir(palco.id)}
                      >
                        {verbo(palco)}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>
              <div
                className="d-fw-strip"
                role="listbox"
                aria-multiselectable="true"
                aria-label="Itens"
              >
                {arquivos.map((linha) => (
                  <button
                    key={linha.id}
                    type="button"
                    role="option"
                    className="d-fw-si"
                    {...propriedades(linha)}
                    aria-selected={linha.id === palco?.id}
                  >
                    <span className="d-fw-mini">
                      <FileIcon format={linha.formato as FileFormat} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="d-fw-foot" aria-live="polite">
          <span>
            {ordenadas.length} {ordenadas.length === 1 ? "item" : "itens"}
            {consulta ? " encontrados" : ""}
            {resumoSelecao ?? selecionadaTexto}
          </span>
          <span className="d-fw-sub">{subtitulo}</span>
          {rodape}
        </div>
      </div>
      {contexto ? (
        <MenuItem
          x={contexto.x}
          y={contexto.y}
          acoes={contexto.acoes}
          onFechar={fecharMenu}
        />
      ) : null}
    </div>,
    document.body,
  );
}
