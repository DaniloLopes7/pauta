import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SEM_CATEGORIA, limparErro, type AnexoChip } from "../../lib/chat";
import { caminhosDePastas } from "../../lib/notas";
import { parseDate, shortDate } from "../../lib/format";
import type { Anexavel, EstruturaNotas, Pasta } from "../../types";
import { ExploradorBase, type LinhaExplorador } from "../ExploradorBase";
import { formatFromLabel, formatLabel, type FileFormat } from "../FileIcon";

type Item = Anexavel & { recurso: "nota" | "material" };

type SeletorArquivosProps = {
  aberto: boolean;
  jaAnexados: AnexoChip[];
  limite: number;
  onFechar: () => void;
  onAnexar: (itens: AnexoChip[]) => void;
};

const LEGIVEIS = new Set([
  "pdf",
  "txt",
  "md",
  "csv",
  "html",
  "htm",
  "png",
  "jpg",
  "jpeg",
  "docx",
  "pptx",
  "xlsx",
]);
const PREFIXO_PASTA = "pasta:";
const SEM_PASTA_ID = "__sem__";

type Aba = "material" | "nota";

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

function chave(item: Item): string {
  return `${item.recurso}:${item.id}`;
}

function rotuloDaPasta(item: Item): string {
  return item.pasta?.trim() || SEM_CATEGORIA;
}

function chaveDaPasta(item: Item): string {
  return normalizar(rotuloDaPasta(item));
}

function formatoDoItem(item: Item): FileFormat {
  return item.recurso === "nota" ? "md" : formatFromLabel(item.formato);
}

function tipoDoItem(item: Item): string {
  return item.recurso === "nota" ? "Anotação" : formatLabel(formatoDoItem(item));
}

function legivel(item: Item): boolean {
  if (item.recurso === "nota") {
    return true;
  }
  const rotulo = (item.formato ?? "").trim().toLowerCase();
  return rotulo === "" || LEGIVEIS.has(rotulo) || formatFromLabel(rotulo) === "file";
}

export function SeletorArquivos({
  aberto,
  jaAnexados,
  limite,
  onFechar,
  onAnexar,
}: SeletorArquivosProps) {
  const [itens, setItens] = useState<Item[]>([]);
  const [pastasNotas, setPastasNotas] = useState<Pasta[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("material");
  const [pasta, setPasta] = useState<string | null>(null);
  const [consulta, setConsulta] = useState("");
  const [marcados, setMarcados] = useState<string[]>([]);
  const [pastaFoco, setPastaFoco] = useState<string | null>(null);

  useEffect(() => {
    if (!aberto) {
      return;
    }
    setAba("material");
    setPasta(null);
    setConsulta("");
    setMarcados([]);
    setPastaFoco(null);
    setErro(null);
    setCarregando(true);
    let cancelado = false;
    const carregar = async (recurso: "material" | "nota"): Promise<Item[]> => {
      const lista = await invoke<Anexavel[]>("chat_listar_anexaveis", { recurso, termo: null });
      return lista.map((item) => ({ ...item, recurso }));
    };
    const carregarPastas = async (): Promise<Pasta[]> =>
      (await invoke<EstruturaNotas>("listar_estrutura_notas")).pastas;
    Promise.allSettled([carregar("material"), carregar("nota"), carregarPastas()]).then(
      ([materiais, notas, pastasRecebidas]) => {
      if (cancelado) {
        return;
      }
      setPastasNotas(pastasRecebidas.status === "fulfilled" ? pastasRecebidas.value : []);
      setItens([
        ...(materiais.status === "fulfilled" ? materiais.value : []),
        ...(notas.status === "fulfilled" ? notas.value : []),
      ]);
      if (materiais.status === "rejected" && notas.status === "rejected") {
        setErro(limparErro(materiais.reason));
      }
      setCarregando(false);
      },
    );
    return () => {
      cancelado = true;
    };
  }, [aberto]);

  const anexados = useMemo(
    () => new Set(jaAnexados.map((anexo) => `${anexo.recurso}:${anexo.id}`)),
    [jaAnexados],
  );
  const espacoLivre = Math.max(0, limite - jaAnexados.length);

  const aviso = useCallback(
    (item: Item): string | null => {
      if (anexados.has(chave(item))) {
        return "Já anexado";
      }
      if (!legivel(item)) {
        return "Formato ainda não suportado. Salve como PDF.";
      }
      return null;
    },
    [anexados],
  );

  const itensDaAba = useMemo(() => itens.filter((item) => item.recurso === aba), [itens, aba]);
  const totais = useMemo(
    () => ({
      material: itens.filter((item) => item.recurso === "material").length,
      nota: itens.filter((item) => item.recurso === "nota").length,
    }),
    [itens],
  );

  const pastas = useMemo(() => {
    const mapa = new Map<string, { rotulo: string; total: number }>();
    for (const item of itensDaAba) {
      const id = chaveDaPasta(item);
      const atual = mapa.get(id);
      if (atual) {
        atual.total += 1;
      } else {
        mapa.set(id, { rotulo: rotuloDaPasta(item), total: 1 });
      }
    }
    return mapa;
  }, [itensDaAba]);

  const textoBusca = normalizar(consulta);
  const ehNotas = aba === "nota";

  const caminhos = useMemo(() => caminhosDePastas(pastasNotas), [pastasNotas]);
  const idsDePastas = useMemo(() => new Set(pastasNotas.map((item) => item.id)), [pastasNotas]);
  const pastaDaNota = useCallback(
    (item: Item): string =>
      item.pastaId && idsDePastas.has(item.pastaId) ? item.pastaId : SEM_PASTA_ID,
    [idsDePastas],
  );
  const totalPorPasta = useMemo(() => {
    const diretos = new Map<string, number>();
    for (const item of itensDaAba) {
      if (item.recurso === "nota") {
        const id = pastaDaNota(item);
        diretos.set(id, (diretos.get(id) ?? 0) + 1);
      }
    }
    const total = new Map<string, number>();
    const contar = (id: string): number => {
      const guardado = total.get(id);
      if (guardado !== undefined) {
        return guardado;
      }
      let soma = diretos.get(id) ?? 0;
      for (const filha of pastasNotas.filter((candidata) => candidata.paiId === id)) {
        soma += contar(filha.id);
      }
      total.set(id, soma);
      return soma;
    };
    for (const item of pastasNotas) {
      contar(item.id);
    }
    total.set(SEM_PASTA_ID, diretos.get(SEM_PASTA_ID) ?? 0);
    return total;
  }, [itensDaAba, pastaDaNota, pastasNotas]);

  const rotuloAtual =
    pasta === null
      ? null
      : ehNotas
        ? pasta === SEM_PASTA_ID
          ? SEM_CATEGORIA
          : (caminhos.find((item) => item.id === pasta)?.caminho ?? SEM_CATEGORIA)
        : (pastas.get(pasta)?.rotulo ?? SEM_CATEGORIA);

  const linhasDeItem = (lista: Item[], comPasta: boolean): LinhaExplorador[] =>
    lista.map((item) => {
      const data = parseDate(item.data ?? null);
      return {
        id: chave(item),
        nome: item.titulo,
        tipo: comPasta ? `${tipoDoItem(item)} · ${rotuloDaPasta(item)}` : tipoDoItem(item),
        formato: formatoDoItem(item),
        tempo: data ? data.getTime() : 0,
        data: data ? shortDate(data) : null,
        descricao: item.detalhe ?? undefined,
        aviso: aviso(item),
      };
    });

  const linhaDePasta = (id: string, nome: string, total: number): LinhaExplorador => ({
    id: `${PREFIXO_PASTA}${id}`,
    nome,
    tipo: `${total} ${total === 1 ? "item" : "itens"}`,
    formato: "pasta",
    tempo: 0,
    data: null,
  });

  let linhas: LinhaExplorador[];
  if (textoBusca) {
    linhas = linhasDeItem(
      itensDaAba.filter((item) =>
        normalizar(`${item.titulo} ${rotuloDaPasta(item)} ${tipoDoItem(item)}`).includes(textoBusca),
      ),
      true,
    );
  } else if (ehNotas) {
    const subpastas = pastasNotas
      .filter((item) => (pasta === null ? !item.paiId || !idsDePastas.has(item.paiId) : item.paiId === pasta))
      .map((item) => linhaDePasta(item.id, item.nome, totalPorPasta.get(item.id) ?? 0));
    const semPasta = totalPorPasta.get(SEM_PASTA_ID) ?? 0;
    const virtual =
      pasta === null && semPasta > 0 ? [linhaDePasta(SEM_PASTA_ID, SEM_CATEGORIA, semPasta)] : [];
    const notasDaPasta =
      pasta === null ? [] : itensDaAba.filter((item) => pastaDaNota(item) === pasta);
    linhas = [
      ...(pasta === SEM_PASTA_ID ? [] : subpastas),
      ...virtual,
      ...linhasDeItem(notasDaPasta, false),
    ];
  } else if (pasta !== null) {
    linhas = linhasDeItem(
      itensDaAba.filter((item) => chaveDaPasta(item) === pasta),
      false,
    );
  } else {
    linhas = [...pastas.entries()].map(([id, dados]) => linhaDePasta(id, dados.rotulo, dados.total));
  }

  const porChave = (marca: string) => itens.find((item) => chave(item) === marca);
  const marcadosItens = marcados
    .map(porChave)
    .filter((item): item is Item => item !== undefined);

  const confirmar = (lista: Item[]) => {
    if (lista.length === 0) {
      return;
    }
    onAnexar(
      lista.map((item) => ({
        id: item.id,
        titulo: item.titulo,
        detalhe: item.detalhe,
        formato: item.formato,
        recurso: item.recurso,
      })),
    );
    onFechar();
  };

  const selecionar = (id: string, somar: boolean) => {
    if (id.startsWith(PREFIXO_PASTA)) {
      setPastaFoco(id);
      return;
    }
    setPastaFoco(null);
    const item = porChave(id);
    if (!item || aviso(item) || espacoLivre === 0) {
      return;
    }
    setMarcados((atual) => {
      if (somar && atual.includes(id)) {
        return atual.filter((valor) => valor !== id);
      }
      const proximo = somar ? [...atual] : [];
      proximo.push(id);
      return proximo.slice(-espacoLivre);
    });
  };

  const abrir = (id: string) => {
    if (id.startsWith(PREFIXO_PASTA)) {
      setPasta(id.slice(PREFIXO_PASTA.length));
      setPastaFoco(null);
      setConsulta("");
      return;
    }
    const item = porChave(id);
    if (!item || aviso(item)) {
      return;
    }
    confirmar(marcados.includes(id) && marcadosItens.length > 1 ? marcadosItens : [item]);
  };

  const selecionados = pastaFoco ? [pastaFoco] : marcados;
  const resumo =
    marcadosItens.length > 0
      ? ` · ${marcadosItens.length} selecionado${marcadosItens.length === 1 ? "" : "s"}`
      : "";

  return (
    <ExploradorBase
      aberto={aberto}
      titulo={rotuloAtual ?? (aba === "material" ? "Anexar materiais" : "Anexar anotações")}
      subtitulo={
        espacoLivre === 0 ? "Limite de anexos atingido" : `Pode anexar até ${espacoLivre}`
      }
      linhas={linhas}
      consulta={consulta}
      onConsulta={setConsulta}
      selecionados={selecionados}
      onSelecionar={selecionar}
      onAbrir={abrir}
      verbo={() => "Anexar"}
      vazio={
        carregando
          ? "Carregando…"
          : erro
            ? erro
            : pasta !== null
              ? "Esta pasta está vazia"
              : aba === "material"
                ? "Nenhum material disponível. Atualize os dados do SIGA."
                : "Você ainda não tem anotações nem pastas."
      }
      rotuloData="Data"
      resumoSelecao={resumo}
      abas={[
        { id: "material", rotulo: "Materiais", total: totais.material },
        { id: "nota", rotulo: "Anotações", total: totais.nota },
      ]}
      abaAtiva={aba}
      onAba={(id) => {
        setAba(id as Aba);
        setPasta(null);
        setPastaFoco(null);
        setConsulta("");
      }}
      rodape={
        <span className="d-fw-foot-a">
          <button type="button" className="d-btn" onClick={onFechar}>
            Cancelar
          </button>
          <button
            type="button"
            className="d-btn d-pri"
            disabled={marcadosItens.length === 0}
            onClick={() => confirmar(marcadosItens)}
          >
            Anexar{marcadosItens.length > 0 ? ` (${marcadosItens.length})` : ""}
          </button>
        </span>
      }
      onVoltar={
        pasta !== null && !textoBusca
          ? () => {
              setPasta(
                ehNotas && pasta !== SEM_PASTA_ID
                  ? (pastasNotas.find((item) => item.id === pasta)?.paiId ?? null)
                  : null,
              );
              setPastaFoco(null);
            }
          : undefined
      }
      onFechar={onFechar}
    />
  );
}
