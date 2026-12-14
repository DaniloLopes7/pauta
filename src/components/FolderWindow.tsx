import { useEffect, useMemo, useState } from "react";
import type { Material } from "../types";
import { parseDate, shortDate } from "../lib/format";
import { isDownloadable } from "../lib/offline";
import {
  ExploradorBase,
  type AcaoExplorador,
  type LinhaExplorador,
} from "./ExploradorBase";
import { formatLabel, formatOfMaterial } from "./FileIcon";

type FolderWindowProps = {
  open: boolean;
  title: string;
  subtitle: string;
  items: Material[];
  isStored: (material: Material) => boolean;
  isBusy: (material: Material) => boolean;
  onOpenItem: (material: Material) => void;
  onSaveItem: (material: Material) => void;
  onDownloadItem?: (material: Material) => void;
  onRevealItem?: (material: Material) => void;
  error: string | null;
  onClose: () => void;
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

export function FolderWindow({
  open,
  title,
  subtitle,
  items,
  isStored,
  isBusy,
  onOpenItem,
  onSaveItem,
  onDownloadItem,
  onRevealItem,
  error,
  onClose,
}: FolderWindowProps) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelected(null);
    }
  }, [open]);

  const entries = useMemo(() => {
    const search = normalize(query.trim());
    return items
      .map((material, index) => {
        const format = formatOfMaterial(material);
        const date = parseDate(material.publishedAt);
        const id = `${material.id ?? material.title ?? "m"}-${index}`;
        const linha: LinhaExplorador = {
          id,
          nome: material.title ?? material.fileName ?? "Material",
          tipo: formatLabel(format),
          formato: format,
          tempo: date ? date.getTime() : 0,
          data: date ? shortDate(date) : null,
          descricao: material.description,
          estado: isBusy(material) ? "Baixando…" : isStored(material) ? "Baixado" : null,
        };
        return { material, linha };
      })
      .filter(
        ({ linha, material }) =>
          !search ||
          normalize(`${linha.nome} ${material.description ?? ""} ${linha.tipo}`).includes(search),
      );
  }, [items, query, isBusy, isStored]);

  const find = (id: string) => entries.find((entry) => entry.linha.id === id)?.material;
  const item = selected ? find(selected) : undefined;
  const format = item && formatOfMaterial(item);

  const menu = (linha: LinhaExplorador): AcaoExplorador[] => {
    const material = find(linha.id);
    if (!material) {
      return [];
    }
    const stored = isStored(material);
    const busy = isBusy(material);
    const link = linha.tipo === "Link";
    const acoes: AcaoExplorador[] = [
      {
        rotulo: stored || !link ? "Abrir" : "Abrir link",
        icone: link && !stored ? "ext" : "file",
        desabilitada: busy,
        acao: () => onOpenItem(material),
      },
    ];
    if (onDownloadItem && !link) {
      acoes.push({
        rotulo: busy ? "Baixando…" : stored ? "Já baixado" : "Baixar",
        icone: "download",
        desabilitada: busy || stored || !(material.downloadRef || material.url),
        acao: () => onDownloadItem(material),
      });
    }
    if (onRevealItem && !link) {
      acoes.push({
        rotulo: "Mostrar na pasta",
        icone: "folder",
        desabilitada: !stored,
        acao: () => onRevealItem(material),
      });
    }
    return acoes;
  };

  return (
    <ExploradorBase
      aberto={open}
      titulo={title}
      subtitulo={subtitle}
      linhas={entries.map((entry) => entry.linha)}
      consulta={query}
      onConsulta={setQuery}
      selecionarNoToque
      rodape={
        <>
          {error && <span className="d-fw-error" role="alert">{error}</span>}
          {item && (isStored(item) || isDownloadable(item)) && (
            <span className="d-fw-foot-a">
              {format !== "link" && (
                <button type="button" className="d-btn d-sm2" disabled={isBusy(item)} onClick={() => onSaveItem(item)}>
                  Salvar como…
                </button>
              )}
              {format === "pdf" && (
                <button type="button" className="d-btn d-sm2" disabled={isBusy(item)}
                  title="Abrir no visualizador de PDF do sistema para imprimir" onClick={() => onOpenItem(item)}>
                  Imprimir
                </button>
              )}
              <button type="button" className="d-btn d-sm2" disabled={isBusy(item)} onClick={() => onOpenItem(item)}>
                Abrir
              </button>
            </span>
          )}
        </>
      }
      selecionados={selected ? [selected] : []}
      onSelecionar={(id, somar) => setSelected((atual) => (somar && atual === id ? null : id))}
      onAbrir={(id) => {
        const material = find(id);
        if (material) {
          onOpenItem(material);
        }
      }}
      verbo={(linha) => {
        const material = find(linha.id);
        if (material && isStored(material)) {
          return "Abrir";
        }
        return linha.tipo === "Link" ? "Abrir link" : "Baixar";
      }}
      ocupado={(linha) => {
        const material = find(linha.id);
        return material ? isBusy(material) : false;
      }}
      menu={menu}
      vazio="Esta pasta está vazia"
      onFechar={onClose}
    />
  );
}
