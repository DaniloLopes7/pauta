import { useEffect, useMemo, useState } from "react";
import type { Material } from "../types";
import { parseDate, shortDate } from "../lib/format";
import { ExploradorBase, type LinhaExplorador } from "./ExploradorBase";
import { formatLabel, formatOfMaterial } from "./FileIcon";

type FolderWindowProps = {
  open: boolean;
  title: string;
  subtitle: string;
  items: Material[];
  isStored: (material: Material) => boolean;
  isBusy: (material: Material) => boolean;
  onOpenItem: (material: Material) => void;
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

  return (
    <ExploradorBase
      aberto={open}
      titulo={title}
      subtitulo={subtitle}
      linhas={entries.map((entry) => entry.linha)}
      consulta={query}
      onConsulta={setQuery}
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
      vazio="Esta pasta está vazia"
      onFechar={onClose}
    />
  );
}
