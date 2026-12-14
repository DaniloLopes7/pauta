import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Modal } from "../components/Modal";
import {
  EditorMarkdown,
  type EditorMode,
} from "../components/notas/EditorMarkdown";
import { LousaImport } from "../components/notas/LousaImport";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Ic } from "../components/Ic";
import { PageHeader } from "../components/PageHeader";
import { Seg } from "../components/Seg";
import { useDismiss } from "../lib/hooks";
import {
  caminhosDePastas,
  chaveDeNome,
  descendentesDe,
  formatarQuando,
  mensagemAmigavel,
  rotuloLousa,
  trechoDeConteudo,
} from "../lib/notas";
import { ArvoreNotas } from "../components/notas/ArvoreNotas";
import type {
  EstruturaNotas,
  GoogleIaStatus,
  Lousa,
  Nota,
  NotaResumo,
  Pasta,
  Posicao,
} from "../types";

const EXPANDIDAS_KEY = "discens-notas-expandidas";

function expandidasSalvas(): string[] {
  try {
    const bruto = localStorage.getItem(EXPANDIDAS_KEY);
    const lista = bruto ? (JSON.parse(bruto) as unknown) : [];
    return Array.isArray(lista) ? lista.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

const MODE_KEY = "pauta-editor-mode";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function storedMode(): EditorMode {
  try {
    const value = localStorage.getItem(MODE_KEY);
    if (value === "editor" || value === "split" || value === "preview") {
      return value;
    }
  } catch {
    return "split";
  }
  return "split";
}

function fileSlug(titulo: string): string {
  const slug = titulo
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "anotacao";
}

export function Anotacoes() {
  const [lista, setLista] = useState<NotaResumo[]>([]);
  const [busca, setBusca] = useState("");
  const [carregandoLista, setCarregandoLista] = useState(true);
  const [nota, setNota] = useState<Nota | null>(null);
  const [titulo, setTitulo] = useState("");
  const [conteudo, setConteudo] = useState("");
  const [modo, setModo] = useState<EditorMode>(storedMode);
  const [salvo, setSalvo] = useState<"idle" | "saving" | "saved">("idle");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [conflito, setConflito] = useState(false);
  const [lousas, setLousas] = useState<Lousa[]>([]);
  const [foto, setFoto] = useState<Lousa | null>(null);
  const [lousaPronta, setLousaPronta] = useState(false);
  const [pedido, setPedido] = useState<"nota" | "todas" | null>(null);
  const [pastas, setPastas] = useState<Pasta[]>([]);
  const [posicoes, setPosicoes] = useState<Posicao[]>([]);
  const [expandidas, setExpandidas] = useState<string[]>(expandidasSalvas);
  const [pastaAtual, setPastaAtual] = useState<string | null>(null);
  const [moverAlvo, setMoverAlvo] = useState<{ tipo: "pasta" | "nota"; id: string } | null>(null);
  const [moverDestino, setMoverDestino] = useState("");
  const [apagarNotaAlvo, setApagarNotaAlvo] = useState<{ id: string; nome: string } | null>(null);
  const [apagarPastaAlvo, setApagarPastaAlvo] = useState<{
    id: string;
    nome: string;
    notas: number;
    subpastas: number;
  } | null>(null);
  const [menu, setMenu] = useState<"nota" | "lista" | null>(null);
  const [painel, setPainel] = useState<"lista" | "editor">("lista");
  const fecharMenu = useCallback(() => setMenu(null), []);
  useDismiss(menu !== null, fecharMenu, ".d-anchor");

  const notaRef = useRef<Nota | null>(null);
  const tituloRef = useRef("");
  const conteudoRef = useRef("");
  const baseRef = useRef<string>("");
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const buscaRef = useRef("");
  const listaRef = useRef<NotaResumo[]>([]);
  const conflictRef = useRef(false);
  const tituloInputRef = useRef<HTMLTextAreaElement>(null);
  const selecionarTituloRef = useRef(false);

  notaRef.current = nota;
  buscaRef.current = busca;
  listaRef.current = lista;

  const recarregarEstrutura = useCallback(async () => {
    try {
      const estrutura = await invoke<EstruturaNotas>("listar_estrutura_notas");
      setPastas(estrutura.pastas);
      setPosicoes(estrutura.posicoes);
    } catch (error) {
      setErro(mensagemAmigavel(error));
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(EXPANDIDAS_KEY, JSON.stringify(expandidas));
    } catch (error) {
      void error;
    }
  }, [expandidas]);

  const atualizarLista = useCallback(async (termo: string) => {
    try {
      const next = termo.trim()
        ? await invoke<NotaResumo[]>("buscar_notas", { termo })
        : await invoke<NotaResumo[]>("listar_notas");
      setLista(next);
      await recarregarEstrutura();
    } catch (error) {
      setErro(errorMessage(error));
    } finally {
      setCarregandoLista(false);
    }
  }, [recarregarEstrutura]);

  const carregarLousas = useCallback(async (notaId: string | null) => {
    if (!notaId) {
      setLousas([]);
      return;
    }
    try {
      setLousas(await invoke<Lousa[]>("listar_lousas", { notaId }));
    } catch {
      setLousas([]);
    }
  }, []);

  const salvarAgora = useCallback(async () => {
    const current = notaRef.current;
    if (!current || !dirtyRef.current) {
      return;
    }
    if (savingRef.current) {
      return;
    }
    savingRef.current = true;
    setSalvo("saving");
    const snapshot = conteudoRef.current;
    try {
      const saved = await invoke<Nota>("salvar_nota", {
        id: current.id,
        titulo: tituloRef.current,
        conteudo: snapshot,
        esperadoAtualizadaEm: baseRef.current || null,
      });
      baseRef.current = saved.atualizadaEm;
      const localTitulo = tituloRef.current.trim();
      const stillDirty =
        conteudoRef.current !== snapshot ||
        (localTitulo !== "" && localTitulo !== saved.titulo);
      if (!stillDirty) {
        dirtyRef.current = false;
        setSalvo("saved");
        setTitulo(saved.titulo);
      } else {
        setSalvo("idle");
      }
      conflictRef.current = false;
      setConflito(false);
      setNota((existing) =>
        existing && existing.id === saved.id ? saved : existing,
      );
      setLista((items) =>
        items.map((item) =>
          item.id === saved.id
            ? {
                ...item,
                titulo: saved.titulo,
                trecho: trechoDeConteudo(saved.conteudo),
                atualizadaEm: saved.atualizadaEm,
                disciplinaCodigo: saved.disciplinaCodigo,
                disciplinaNome: saved.disciplinaNome,
                lousaId: saved.lousaId,
              }
            : item,
        ),
      );
    } catch (error) {
      const message = errorMessage(error);
      if (message.startsWith("NOTA_CONFLITO")) {
        conflictRef.current = true;
        setConflito(true);
      }
      setErro(message);
      setSalvo("idle");
    } finally {
      savingRef.current = false;
      if (dirtyRef.current && !conflictRef.current) {
        if (timerRef.current) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => {
          void salvarAgora();
        }, 700);
      }
    }
  }, []);

  const agendarSalvamento = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      void salvarAgora();
    }, 900);
  }, [salvarAgora]);

  const ajustarAlturaTitulo = useCallback(() => {
    const campo = tituloInputRef.current;
    if (!campo) {
      return;
    }
    campo.style.height = "auto";
    campo.style.height = `${campo.scrollHeight}px`;
  }, []);

  useLayoutEffect(() => {
    ajustarAlturaTitulo();
  }, [titulo, nota?.id, painel, ajustarAlturaTitulo]);

  useEffect(() => {
    window.addEventListener("resize", ajustarAlturaTitulo);
    return () => window.removeEventListener("resize", ajustarAlturaTitulo);
  }, [ajustarAlturaTitulo]);

  useEffect(() => {
    if (!nota || !selecionarTituloRef.current) {
      return;
    }
    selecionarTituloRef.current = false;
    const campo = tituloInputRef.current;
    if (campo) {
      campo.focus();
      campo.select();
    }
  }, [nota]);

  const irParaEditor = () => {
    const editor = document.querySelector<HTMLElement>(".d-edwrap .cm-content");
    if (editor) {
      editor.focus();
    } else {
      tituloInputRef.current?.blur();
    }
  };

  const teclaTitulo = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      irParaEditor();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === "s"
    ) {
      event.preventDefault();
      void salvarAgora();
    }
  };

  const marcarTitulo = (bruto: string) => {
    const value = bruto.replace(/\s*[\r\n]+\s*/g, " ");
    setTitulo(value);
    tituloRef.current = value;
    dirtyRef.current = true;
    setSalvo("idle");
    conflictRef.current = false;
    setConflito(false);
    agendarSalvamento();
  };

  const marcarConteudo = (value: string) => {
    setConteudo(value);
    conteudoRef.current = value;
    dirtyRef.current = true;
    setSalvo("idle");
    conflictRef.current = false;
    setConflito(false);
    agendarSalvamento();
  };

  const abrirNota = useCallback(
    async (id: string) => {
      if (dirtyRef.current) {
        await salvarAgora();
        if (dirtyRef.current) {
          return;
        }
      }
      setErro(null);
      setAviso(null);
      conflictRef.current = false;
      setConflito(false);
      try {
        const loaded = await invoke<Nota>("ler_nota", { id });
        setNota(loaded);
        notaRef.current = loaded;
        setTitulo(loaded.titulo);
        tituloRef.current = loaded.titulo;
        setConteudo(loaded.conteudo);
        conteudoRef.current = loaded.conteudo;
        baseRef.current = loaded.atualizadaEm;
        dirtyRef.current = false;
        setSalvo("idle");
        void carregarLousas(loaded.id);
      } catch (error) {
        setErro(errorMessage(error));
      }
    },
    [carregarLousas, salvarAgora],
  );

  const novaNota = useCallback(async (pastaId: string | null) => {
    if (dirtyRef.current) {
      await salvarAgora();
      if (dirtyRef.current) {
        return;
      }
    }
    try {
      const created = await invoke<Nota>("criar_nota", {
        titulo: null,
        conteudo: "",
        pastaId,
      });
      await atualizarLista(buscaRef.current);
      selecionarTituloRef.current = true;
      await abrirNota(created.id);
    } catch (error) {
      setErro(errorMessage(error));
    }
  }, [abrirNota, atualizarLista, salvarAgora]);

  const opcoesDePasta = useMemo(() => caminhosDePastas(pastas), [pastas]);
  const caminhoDaNota = useCallback(
    (id: string): string => {
      const pastaId = posicoes.find((posicao) => posicao.notaId === id)?.pastaId;
      return opcoesDePasta.find((opcao) => opcao.id === pastaId)?.caminho ?? "Sem pasta";
    },
    [opcoesDePasta, posicoes],
  );

  const novaNaPastaAtual = () => {
    if (pastaAtual) {
      setExpandidas((atual) => (atual.includes(pastaAtual) ? atual : [...atual, pastaAtual]));
    }
    void novaNota(pastaAtual);
  };

  const nomeUnicoDePasta = (paiId: string | null): string => {
    const usados = new Set(
      pastas.filter((pasta) => (pasta.paiId ?? null) === paiId).map((pasta) => chaveDeNome(pasta.nome)),
    );
    let nome = "Nova pasta";
    let contador = 2;
    while (usados.has(chaveDeNome(nome))) {
      nome = `Nova pasta ${contador}`;
      contador += 1;
    }
    return nome;
  };

  const criarPastaNaArvore = async (paiId: string | null): Promise<Pasta | null> => {
    try {
      const criada = await invoke<Pasta>("criar_pasta", { nome: nomeUnicoDePasta(paiId), paiId });
      await recarregarEstrutura();
      return criada;
    } catch (error) {
      setErro(mensagemAmigavel(error));
      return null;
    }
  };

  const renomearPastaNaArvore = async (id: string, nomeNovo: string): Promise<boolean> => {
    try {
      await invoke<Pasta>("renomear_pasta", { id, nome: nomeNovo });
      await recarregarEstrutura();
      return true;
    } catch (error) {
      setErro(mensagemAmigavel(error));
      return false;
    }
  };

  const renomearNotaNaArvore = async (id: string, titulo: string): Promise<boolean> => {
    try {
      if (notaRef.current?.id === id) {
        marcarTitulo(titulo);
        await salvarAgora();
      } else {
        await invoke<Nota>("renomear_nota", { id, titulo });
      }
      await atualizarLista(buscaRef.current);
      return true;
    } catch (error) {
      setErro(mensagemAmigavel(error));
      return false;
    }
  };

  const moverNotaPara = async (id: string, pastaId: string | null) => {
    try {
      await invoke("mover_nota", { notaId: id, pastaId });
      await recarregarEstrutura();
    } catch (error) {
      setErro(mensagemAmigavel(error));
    }
  };

  const moverPastaPara = async (id: string, paiId: string | null) => {
    try {
      await invoke<Pasta>("mover_pasta", { id, paiId });
      await recarregarEstrutura();
    } catch (error) {
      setErro(mensagemAmigavel(error));
    }
  };

  const abrirMoverPara = (alvo: { tipo: "pasta" | "nota"; id: string }) => {
    const atual =
      alvo.tipo === "nota"
        ? (posicoes.find((posicao) => posicao.notaId === alvo.id)?.pastaId ?? "")
        : (pastas.find((pasta) => pasta.id === alvo.id)?.paiId ?? "");
    setMoverDestino(atual);
    setMoverAlvo(alvo);
  };

  const confirmarMoverPara = async () => {
    const alvo = moverAlvo;
    setMoverAlvo(null);
    if (!alvo) {
      return;
    }
    if (alvo.tipo === "nota") {
      await moverNotaPara(alvo.id, moverDestino || null);
    } else {
      await moverPastaPara(alvo.id, moverDestino || null);
    }
    if (moverDestino) {
      setExpandidas((atual) => (atual.includes(moverDestino) ? atual : [...atual, moverDestino]));
    }
  };

  const pedirApagarNota = (id: string) => {
    const nome = listaRef.current.find((item) => item.id === id)?.titulo ?? "Anotação";
    setApagarNotaAlvo({ id, nome });
  };

  const pedirApagarPasta = (id: string) => {
    const pasta = pastas.find((item) => item.id === id);
    if (!pasta) {
      return;
    }
    const alvos = descendentesDe(pastas, id);
    setApagarPastaAlvo({
      id,
      nome: pasta.nome,
      notas: posicoes.filter((posicao) => alvos.has(posicao.pastaId)).length,
      subpastas: alvos.size - 1,
    });
  };

  const limparEditor = () => {
    setNota(null);
    notaRef.current = null;
    setTitulo("");
    setConteudo("");
    dirtyRef.current = false;
    setLousas([]);
  };

  const confirmarApagarNota = async () => {
    const alvo = apagarNotaAlvo;
    setApagarNotaAlvo(null);
    if (!alvo) {
      return;
    }
    if (notaRef.current?.id === alvo.id) {
      await apagarNota();
      await recarregarEstrutura();
      return;
    }
    try {
      await invoke("apagar_nota", { id: alvo.id });
      await atualizarLista(buscaRef.current);
    } catch (error) {
      setErro(mensagemAmigavel(error));
    }
  };

  const confirmarApagarPasta = async (apagarConteudo: boolean) => {
    const alvo = apagarPastaAlvo;
    setApagarPastaAlvo(null);
    if (!alvo) {
      return;
    }
    try {
      await invoke("apagar_pasta", { id: alvo.id, apagarConteudo });
      if (pastaAtual === alvo.id) {
        setPastaAtual(null);
      }
      const aberta = notaRef.current;
      if (aberta && apagarConteudo) {
        try {
          await invoke<Nota>("ler_nota", { id: aberta.id });
        } catch {
          limparEditor();
        }
      }
      await atualizarLista(buscaRef.current);
    } catch (error) {
      setErro(mensagemAmigavel(error));
    }
  };

  const apagarNota = useCallback(async () => {
    const current = notaRef.current;
    if (!current) {
      return;
    }
    try {
      await invoke("apagar_nota", { id: current.id });
      setNota(null);
      notaRef.current = null;
      setTitulo("");
      setConteudo("");
      dirtyRef.current = false;
      setLousas([]);
      const rest = listaRef.current.filter((item) => item.id !== current.id);
      setLista(rest);
      if (rest.length > 0) {
        await abrirNota(rest[0].id);
      }
    } catch (error) {
      setErro(errorMessage(error));
    }
  }, [abrirNota]);

  const apagarTodas = useCallback(async () => {
    try {
      await invoke("apagar_todas_notas");
      setNota(null);
      notaRef.current = null;
      setTitulo("");
      setConteudo("");
      dirtyRef.current = false;
      setLousas([]);
      setLista([]);
      setAviso("Todas as anotações foram apagadas.");
    } catch (error) {
      setErro(errorMessage(error));
    }
  }, []);

  const importar = useCallback(async () => {
    try {
      const caminho = await open({
        multiple: false,
        directory: false,
        title: "Importar arquivo Markdown",
        filters: [{ name: "Markdown", extensions: ["md", "markdown", "txt"] }],
      });
      if (!caminho || Array.isArray(caminho)) {
        return;
      }
      const created = await invoke<Nota>("importar_nota", { caminho });
      await atualizarLista(buscaRef.current);
      await abrirNota(created.id);
      setAviso("Arquivo importado.");
    } catch (error) {
      setErro(errorMessage(error));
    }
  }, [abrirNota, atualizarLista]);

  const exportar = useCallback(async () => {
    const current = notaRef.current;
    if (!current) {
      return;
    }
    if (dirtyRef.current) {
      await salvarAgora();
    }
    try {
      const destino = await save({
        title: "Exportar anotação",
        defaultPath: `${fileSlug(current.titulo)}.md`,
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (!destino) {
        return;
      }
      const saved = await invoke<string>("exportar_nota", {
        id: current.id,
        destino,
      });
      setAviso(`Anotação exportada para ${saved}`);
    } catch (error) {
      setErro(errorMessage(error));
    }
  }, [salvarAgora]);

  const abrirPasta = useCallback(async () => {
    try {
      await invoke("abrir_pasta_notas");
    } catch (error) {
      setErro(errorMessage(error));
    }
  }, []);

  const verFoto = useCallback(async (id: string) => {
    try {
      setFoto(await invoke<Lousa>("obter_lousa", { id }));
    } catch (error) {
      setErro(errorMessage(error));
    }
  }, []);

  const reprocessar = useCallback(
    async (id: string) => {
      try {
        await invoke("reprocessar_lousa", { id });
        setFoto(null);
        setAviso("Foto colocada de novo na fila.");
      } catch (error) {
        setErro(errorMessage(error));
      }
    },
    [],
  );

  useEffect(() => {
    void atualizarLista("");
  }, [atualizarLista]);

  useEffect(() => {
    invoke<GoogleIaStatus>("get_google_ia_status")
      .then((status) => {
        setLousaPronta(
          status.lousaDisponivel && status.conectado && status.recursoLousa,
        );
      })
      .catch(() => setLousaPronta(false));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void atualizarLista(busca);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [atualizarLista, busca]);

  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, modo);
    } catch {
      return;
    }
  }, [modo]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const register = async () => {
      const un = await listen<{ id?: string }>(
        "pauta://notas-atualizadas",
        () => {
          void atualizarLista(buscaRef.current);
          const current = notaRef.current;
          if (current) {
            if (dirtyRef.current) {
              setAviso(
                "Uma lousa foi transcrita para esta anotação. Salve ou recarregue para ver o conteúdo novo.",
              );
            } else {
              void abrirNota(current.id);
            }
          }
        },
      );
      if (disposed) {
        un();
      } else {
        unlisteners.push(un);
      }
      const unLousa = await listen<{ id?: string; notaId?: string | null }>(
        "pauta://lousa-atualizada",
        () => {
          const current = notaRef.current;
          if (current) {
            void carregarLousas(current.id);
          }
        },
      );
      if (disposed) {
        unLousa();
      } else {
        unlisteners.push(unLousa);
      }
    };
    void register();
    return () => {
      disposed = true;
      unlisteners.forEach((un) => un());
    };
  }, [abrirNota, atualizarLista, carregarLousas]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
      }
      const current = notaRef.current;
      if (dirtyRef.current && current) {
        void invoke("salvar_nota", {
          id: current.id,
          titulo: tituloRef.current,
          conteudo: conteudoRef.current,
          esperadoAtualizadaEm: baseRef.current || null,
        }).catch(() => undefined);
      }
    };
  }, []);

  const lousaAtual = lousas[0] ?? null;
  const listaVazia = useMemo(
    () => !carregandoLista && lista.length === 0,
    [carregandoLista, lista],
  );
  const notaId = nota?.id ?? null;

  useEffect(() => {
    if (notaId) {
      setPainel("editor");
    }
  }, [notaId]);

  const palavras = conteudo.trim() ? conteudo.trim().split(/\s+/).length : 0;
  const statusLousa = (status: Lousa["status"]) =>
    status === "pronta"
      ? "d-ok"
      : status === "erro"
        ? "d-risk"
        : status === "processando"
          ? "d-acc"
          : "";

  const confirmar = async () => {
    const tipo = pedido;
    setPedido(null);
    if (tipo === "nota") {
      await apagarNota();
    } else if (tipo === "todas") {
      await apagarTodas();
    }
  };

  return (
    <div className="d-page d-wide">
      <PageHeader
        eyebrow="Escreva, revise e guarde o conteúdo das aulas"
        title="Anotações"
        showRefresh={false}
      />

      {aviso ? (
        <div className="d-notice d-neutral" role="status">
          <div className="d-grow">{aviso}</div>
          <button type="button" className="d-btn d-sm2" onClick={() => setAviso(null)}>
            Fechar
          </button>
        </div>
      ) : null}
      {erro ? (
        <div className="d-notice" role="alert">
          <div className="d-grow">{erro}</div>
          <button type="button" className="d-btn d-sm2" onClick={() => setErro(null)}>
            Fechar
          </button>
        </div>
      ) : null}

      <div className="d-nwrap">
        <div className="d-nshell" data-view={painel}>
          <aside className="d-nlist" aria-label="Lista de anotações">
            <div className="d-nlist-h">
              <label className="d-search">
                <Ic name="search" size={18} />
                <input
                  type="search"
                  value={busca}
                  placeholder="Buscar anotações"
                  aria-label="Buscar anotações"
                  onChange={(event) => setBusca(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="d-newnote"
                aria-label="Nova anotação"
                title="Criar nova anotação"
                onClick={() => novaNaPastaAtual()}
              >
                <span className="d-newnote-ic" aria-hidden="true">
                  <Ic name="plus" size={15} />
                </span>
                <span className="d-newnote-tx">Nova</span>
              </button>
              <button
                type="button"
                className="d-iconbtn d-newfolder"
                aria-label="Nova pasta"
                title="Criar nova pasta"
                onClick={async () => {
                  const criada = await criarPastaNaArvore(pastaAtual);
                  if (criada) {
                    setExpandidas((atual) => {
                      const novas = new Set(atual);
                      if (pastaAtual) {
                        novas.add(pastaAtual);
                      }
                      return [...novas];
                    });
                  }
                }}
              >
                <Ic name="folderPlus" size={18} />
              </button>
            </div>

            <div className="d-nlist-b">
              {carregandoLista ? (
                <div className="d-mut d-sm" style={{ padding: 12 }}>
                  Carregando…
                </div>
              ) : busca.trim() ? (
                listaVazia ? (
                  <div className="d-noresults" style={{ padding: "32px 12px" }}>
                    <Ic name="notes" size={28} />
                    <b>Nenhuma anotação encontrada</b>
                    <span>Tente outra palavra ou crie uma nova.</span>
                  </div>
                ) : (
                  lista.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="d-note-row"
                      aria-current={nota?.id === item.id}
                      onClick={() => {
                        void abrirNota(item.id);
                        setPainel("editor");
                      }}
                    >
                      <span className="d-nr-t">
                        <span>{item.titulo}</span>
                      </span>
                      <span className="d-nr-x">{item.trecho || "Sem texto"}</span>
                      <span className="d-nr-m">
                        {item.lousaId ? <Ic name="camera" size={12} /> : null}
                        <span className="d-d">{caminhoDaNota(item.id)}</span>
                        <span>·</span>
                        <span>{formatarQuando(item.atualizadaEm)}</span>
                      </span>
                    </button>
                  ))
                )
              ) : lista.length === 0 && pastas.length === 0 ? (
                <div className="d-noresults" style={{ padding: "32px 12px" }}>
                  <Ic name="notes" size={28} />
                  <b>Nenhuma anotação ainda</b>
                  <span>Crie sua primeira anotação, uma pasta ou importe um arquivo .md.</span>
                </div>
              ) : (
                <ArvoreNotas
                  pastas={pastas}
                  notas={lista}
                  posicoes={posicoes}
                  notaAtualId={nota?.id ?? null}
                  pastaAtualId={pastaAtual}
                  expandidas={expandidas}
                  onExpandidas={setExpandidas}
                  onPastaAtual={setPastaAtual}
                  onAbrirNota={(id) => {
                    void abrirNota(id);
                    setPainel("editor");
                  }}
                  onNovaNota={(pastaId) => {
                    if (pastaId) {
                      setExpandidas((atual) => (atual.includes(pastaId) ? atual : [...atual, pastaId]));
                      setPastaAtual(pastaId);
                    }
                    void novaNota(pastaId);
                  }}
                  onNovaPasta={criarPastaNaArvore}
                  onRenomearPasta={renomearPastaNaArvore}
                  onRenomearNota={renomearNotaNaArvore}
                  onApagarNota={pedirApagarNota}
                  onApagarPasta={pedirApagarPasta}
                  onMoverNota={(id, pastaId) => void moverNotaPara(id, pastaId)}
                  onMoverPasta={(id, paiId) => void moverPastaPara(id, paiId)}
                  onMoverPara={abrirMoverPara}
                />
              )}
            </div>

            <div className="d-nlist-f">
              <button type="button" className="d-link" onClick={() => void importar()}>
                <Ic name="upload" size={15} />
                Importar .md
              </button>
              <span style={{ flex: 1 }} />
              <span className="d-anchor">
                <button
                  type="button"
                  className="d-iconbtn"
                  style={{ width: 34, height: 34 }}
                  aria-haspopup="menu"
                  aria-expanded={menu === "lista"}
                  aria-label="Mais opções da lista"
                  onClick={() => setMenu(menu === "lista" ? null : "lista")}
                >
                  <Ic name="more" size={18} />
                </button>
                {menu === "lista" ? (
                  <div className="d-fpop d-menu d-up" role="menu">
                    <button
                      type="button"
                      className="d-it"
                      onClick={() => {
                        setMenu(null);
                        void abrirPasta();
                      }}
                    >
                      <Ic name="folder" size={18} />
                      Abrir pasta
                    </button>
                    {lista.length > 0 ? (
                      <>
                        <hr />
                        <button
                          type="button"
                          className="d-it d-dg"
                          onClick={() => {
                            setMenu(null);
                            setPedido("todas");
                          }}
                        >
                          <Ic name="trash" size={18} />
                          Apagar todas…
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </span>
            </div>
          </aside>

          <section className="d-nmain" aria-label="Editor">
            {nota ? (
              <div className="d-nmain-in d-swap" key={nota.id}>
                <div className="d-nhead2">
                  <div className="d-nhead2-top">
                    <div style={{ display: "flex", gap: 6, alignItems: "center", flex: 1, minWidth: 0 }}>
                      <button
                        type="button"
                        className="d-iconbtn d-back"
                        aria-label="Voltar para a lista"
                        onClick={() => setPainel("lista")}
                      >
                        <Ic name="back" size={20} />
                      </button>
                      <textarea
                        ref={tituloInputRef}
                        className="d-ntitle"
                        rows={1}
                        maxLength={120}
                        spellCheck
                        value={titulo}
                        aria-label="Título da anotação"
                        title="Clique para renomear · Enter vai para o texto"
                        placeholder="Sem título"
                        onChange={(event) => marcarTitulo(event.target.value)}
                        onKeyDown={teclaTitulo}
                        onBlur={() => void salvarAgora()}
                      />
                    </div>
                    <div className="d-nacts">
                      <Seg<EditorMode>
                        label="Modo do editor"
                        value={modo}
                        onChange={setModo}
                        options={[
                          { id: "editor", label: "Editor" },
                          { id: "split", label: "Dividido", className: "d-split" },
                          { id: "preview", label: "Prévia" },
                        ]}
                      />
                      {lousaPronta ? (
                        <span className="d-only-desk">
                          <LousaImport
                            notaAtual={nota}
                            onConcluido={(mensagem) => {
                              setAviso(mensagem);
                              void carregarLousas(nota.id);
                            }}
                          />
                        </span>
                      ) : null}
                      <span className="d-anchor">
                        <button
                          type="button"
                          className="d-iconbtn"
                          aria-haspopup="menu"
                          aria-expanded={menu === "nota"}
                          aria-label="Mais ações"
                          onClick={() => setMenu(menu === "nota" ? null : "nota")}
                        >
                          <Ic name="more" size={20} />
                        </button>
                        {menu === "nota" ? (
                          <div className="d-fpop d-menu" role="menu">
                            <button
                              type="button"
                              className="d-it"
                              onClick={() => {
                                setMenu(null);
                                void exportar();
                              }}
                            >
                              <Ic name="export" size={18} />
                              Exportar como .md
                            </button>
                            <hr />
                            <button
                              type="button"
                              className="d-it d-dg"
                              onClick={() => {
                                setMenu(null);
                                setPedido("nota");
                              }}
                            >
                              <Ic name="trash" size={18} />
                              Apagar anotação
                            </button>
                          </div>
                        ) : null}
                      </span>
                    </div>
                  </div>
                  <div className="d-nbadges">
                    {lousaAtual ? (
                      <button
                        type="button"
                        className={`d-pill d-lchip ${statusLousa(lousaAtual.status)}`}
                        onClick={() => void verFoto(lousaAtual.id)}
                      >
                        {lousaAtual.status === "processando" ? (
                          <span className="d-spin">
                            <Ic name="refresh" size={13} />
                          </span>
                        ) : (
                          <Ic name="camera" size={13} />
                        )}
                        {rotuloLousa(lousaAtual.status)}
                      </button>
                    ) : null}
                    {salvo === "saving" ? (
                      <span className="d-saved" role="status">
                        <i className="d-dotp" />
                        Salvando…
                      </span>
                    ) : salvo === "saved" ? (
                      <span className="d-saved d-ok" role="status">
                        <Ic name="tick" size={14} />
                        Salvo
                      </span>
                    ) : (
                      <span className="d-saved">
                        Editado {formatarQuando(nota.atualizadaEm).toLowerCase()}
                      </span>
                    )}
                  </div>
                </div>

                {conflito ? (
                  <div className="d-notice d-nconf" role="alert">
                    <div className="d-grow">A anotação foi alterada em outro lugar.</div>
                    <button
                      type="button"
                      className="d-btn d-sm2"
                      onClick={() => void abrirNota(nota.id)}
                    >
                      Recarregar
                    </button>
                    <button
                      type="button"
                      className="d-btn d-sm2"
                      onClick={async () => {
                        const current = notaRef.current;
                        if (!current) {
                          return;
                        }
                        try {
                          const saved = await invoke<Nota>("salvar_nota", {
                            id: current.id,
                            titulo: tituloRef.current,
                            conteudo: conteudoRef.current,
                            esperadoAtualizadaEm: null,
                          });
                          baseRef.current = saved.atualizadaEm;
                          dirtyRef.current = false;
                          conflictRef.current = false;
                          setConflito(false);
                          setAviso("Sua versão foi salva.");
                        } catch (error) {
                          setErro(errorMessage(error));
                        }
                      }}
                    >
                      Manter minha versão
                    </button>
                  </div>
                ) : null}

                <div className="d-edwrap">
                  <EditorMarkdown
                    value={conteudo}
                    mode={modo}
                    onChange={marcarConteudo}
                    onSave={() => void salvarAgora()}
                  />
                </div>
                <div className="d-nfoot">
                  <span>
                    {palavras} {palavras === 1 ? "palavra" : "palavras"} · Markdown
                  </span>
                  <span>Ctrl+S salva agora</span>
                </div>
              </div>
            ) : (
              <div className="d-nplace">
                <span style={{ color: "var(--accent)" }}>
                  <Ic name="notes" size={40} />
                </span>
                <div>
                  <b>Nenhuma anotação aberta</b>
                  <div>
                    Escolha uma na lista, crie uma nova ou comece por uma foto da lousa.
                  </div>
                </div>
                <div className="d-acts">
                  <button type="button" className="d-btn d-pri" onClick={() => novaNaPastaAtual()}>
                    <Ic name="plus" size={18} />
                    Nova anotação
                  </button>
                  <button type="button" className="d-btn" onClick={() => void importar()}>
                    <Ic name="upload" size={18} />
                    Importar .md
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={pedido !== null}
        title={
          pedido === "todas"
            ? "Apagar todas as anotações?"
            : `Apagar “${nota?.titulo ?? "esta anotação"}”?`
        }
        description={
          pedido === "todas"
            ? "As fotos da lousa também serão apagadas. Considere exportar antes."
            : "As fotos da lousa ligadas a ela também serão apagadas. Não dá para desfazer."
        }
        confirmLabel={pedido === "todas" ? "Apagar tudo" : "Apagar anotação"}
        onConfirm={() => void confirmar()}
        onCancel={() => setPedido(null)}
      />

      <Modal
        open={moverAlvo !== null}
        title="Mover para…"
        subtitle={moverAlvo?.tipo === "pasta" ? "Escolha a pasta de destino." : "Escolha a pasta da anotação."}
        onClose={() => setMoverAlvo(null)}
      >
        <div className="d-nova">
          <label className="d-nova-campo">
            <span>Destino</span>
            <select value={moverDestino} onChange={(event) => setMoverDestino(event.target.value)}>
              <option value="">Raiz (sem pasta)</option>
              {opcoesDePasta
                .filter((opcao) => {
                  if (moverAlvo?.tipo !== "pasta") {
                    return true;
                  }
                  return !descendentesDe(pastas, moverAlvo.id).has(opcao.id);
                })
                .map((opcao) => (
                  <option key={opcao.id} value={opcao.id}>
                    {opcao.caminho}
                  </option>
                ))}
            </select>
          </label>
          <div className="d-nova-acoes">
            <button type="button" className="d-btn" onClick={() => setMoverAlvo(null)}>
              Cancelar
            </button>
            <button type="button" className="d-btn d-pri" onClick={() => void confirmarMoverPara()}>
              Mover
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={apagarNotaAlvo !== null}
        title="Apagar esta anotação?"
        description={apagarNotaAlvo ? `“${apagarNotaAlvo.nome}” será apagada. Não dá para desfazer.` : ""}
        confirmLabel="Apagar anotação"
        onConfirm={() => void confirmarApagarNota()}
        onCancel={() => setApagarNotaAlvo(null)}
      />

      <Modal
        open={apagarPastaAlvo !== null}
        title="Apagar pasta"
        subtitle={apagarPastaAlvo ? `“${apagarPastaAlvo.nome}”` : undefined}
        onClose={() => setApagarPastaAlvo(null)}
      >
        {apagarPastaAlvo ? (
          <div className="d-nova">
            <p className="d-mut d-sm" style={{ margin: 0, lineHeight: 1.5 }}>
              {apagarPastaAlvo.notas === 0 && apagarPastaAlvo.subpastas === 0
                ? "A pasta está vazia."
                : `Ela tem ${apagarPastaAlvo.notas} ${apagarPastaAlvo.notas === 1 ? "anotação" : "anotações"}${
                    apagarPastaAlvo.subpastas > 0
                      ? ` e ${apagarPastaAlvo.subpastas} ${apagarPastaAlvo.subpastas === 1 ? "subpasta" : "subpastas"}`
                      : ""
                  }. O que fazer com elas?`}
            </p>
            <div className="d-nova-acoes d-nova-coluna">
              <button type="button" className="d-btn d-pri" onClick={() => void confirmarApagarPasta(false)}>
                {apagarPastaAlvo.notas === 0 && apagarPastaAlvo.subpastas === 0
                  ? "Apagar pasta"
                  : "Apagar só a pasta (o conteúdo sobe um nível)"}
              </button>
              {apagarPastaAlvo.notas > 0 || apagarPastaAlvo.subpastas > 0 ? (
                <button type="button" className="d-btn d-dg" onClick={() => void confirmarApagarPasta(true)}>
                  Apagar a pasta e as anotações dentro dela
                </button>
              ) : null}
              <button type="button" className="d-btn" onClick={() => setApagarPastaAlvo(null)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(foto)}
        title="Foto da lousa"
        subtitle={foto ? rotuloLousa(foto.status) : undefined}
        onClose={() => setFoto(null)}
      >
        {foto ? (
          <div className="lousa-foto">
            {foto.previa ? (
              <img src={foto.previa} alt="Foto da lousa" />
            ) : (
              <div className="mut sm">Sem prévia desta foto.</div>
            )}
            <div className="mut sm">
              Capturada em {formatarQuando(foto.capturadaEm)}
              {foto.erro ? ` · ${foto.erro}` : ""}
            </div>
            <div className="integration-actions">
              {foto.status === "erro" || foto.status === "pronta" ? (
                <button
                  type="button"
                  className="integration-primary"
                  onClick={() => void reprocessar(foto.id)}
                >
                  {foto.status === "pronta" ? "Transcrever de novo" : "Tentar de novo"}
                </button>
              ) : null}
              <button
                type="button"
                className="integration-link"
                onClick={() => setFoto(null)}
              >
                Fechar
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
