import { useCallback, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import type { Material, StudentData } from "../types";
import { shortDisciplineName } from "../lib/academic";
import { useApp } from "../lib/appContext";
import { useDarkScheme, useThemeTokens } from "../lib/hooks";
import { materialKey } from "../lib/offline";
import { hashString } from "../lib/hash";
import { formatOfMaterial } from "../components/FileIcon";
import {
  GlassFolder,
  themeRecipe,
} from "../components/GlassFolderCards";
import { Ic } from "../components/Ic";
import { FolderWindow } from "../components/FolderWindow";
import { PageHeader, RefreshChip } from "../components/PageHeader";

type MaterialsProps = {
  data: StudentData;
};

type Group<T> = { key: string; label: string; full: string; items: T[] };

function subjectKey(name?: string | null, code?: string | null): string {
  return name ?? code ?? "Disciplina";
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function groupBy<T>(
  items: T[],
  keyOf: (item: T) => string,
  nameOf: (item: T) => { label: string; full: string },
): Array<Group<T>> {
  const map = new Map<string, Group<T>>();
  for (const item of items) {
    const key = keyOf(item);
    const current = map.get(key);
    if (current) {
      current.items.push(item);
    } else {
      const names = nameOf(item);
      map.set(key, { key, label: names.label, full: names.full, items: [item] });
    }
  }
  return [...map.values()].sort((left, right) =>
    left.label.localeCompare(right.label, "pt-BR"),
  );
}

export function Materials({ data }: MaterialsProps) {
  const { offline } = useApp();
  const [query, setQuery] = useState("");
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const dark = useDarkScheme();
  const tokens = useThemeTokens();
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [errorUrl, setErrorUrl] = useState<string | null>(null);

  const closeFolder = useCallback(() => setOpenFolder(null), []);
  const android = document.documentElement.dataset.platform === "android";

  const search = normalize(query.trim());

  const materials = data.materials.filter(
    (material) =>
      !search ||
      normalize(`${material.title ?? ""} ${material.description ?? ""}`).includes(search),
  );
  const materialGroups = groupBy(
    materials,
    (material) => subjectKey(material.disciplineName, material.disciplineCode),
    (material) => ({
      label: shortDisciplineName(material.disciplineName, material.disciplineCode),
      full: material.disciplineName ?? material.disciplineCode ?? "Disciplina",
    }),
  );

  const openMaterial = async (material: Material, saveAs = false) => {
    const key = materialKey(material);
    if (loading[key]) {
      return;
    }
    setError(null);
    setErrorUrl(null);
    const stored = offline.files[key];
    if (!stored && !material.url && !material.downloadRef) {
      return;
    }
    setLoading((current) => ({ ...current, [key]: true }));
    try {
      if (stored && !saveAs) {
        const path = await invoke<string | null>("open_cached_material", { stored });
        if (path) {
          if (path !== stored) offline.register(key, path);
          return;
        }
      }
      const source = {
        downloadRef: material.downloadRef,
        url: material.url,
        title: material.title ?? material.fileName ?? "Material",
        pdf: formatOfMaterial(material) === "pdf",
      };
      if (saveAs) {
        await invoke("save_material_as", { ...source, stored: stored ?? null });
        return;
      }
      const path = await invoke<string>("download_material", {
        ...source,
        discipline: material.disciplineName ?? material.disciplineCode ?? null,
        abrir: true,
      });
      offline.register(key, path);
    } catch (downloadError) {
      setError(`Não foi possível ${saveAs ? "salvar" : "abrir"} “${material.title ?? "o material"}”: ${errorText(downloadError)}`);
      setErrorUrl(material.downloadRef ? null : material.url);
    } finally {
      setLoading((current) => ({ ...current, [key]: false }));
    }
  };

  const downloadMaterial = async (material: Material) => {
    const key = materialKey(material);
    if (loading[key] || offline.files[key] || (!material.url && !material.downloadRef)) {
      return;
    }
    setError(null);
    setErrorUrl(null);
    setLoading((current) => ({ ...current, [key]: true }));
    try {
      const path = await invoke<string>("download_material", {
        downloadRef: material.downloadRef,
        url: material.url,
        discipline: material.disciplineName ?? material.disciplineCode ?? null,
        title: material.title ?? material.fileName ?? "Material",
        abrir: false,
      });
      offline.register(key, path);
    } catch (downloadError) {
      setError(`Não foi possível baixar “${material.title ?? "o material"}”: ${errorText(downloadError)}`);
      setErrorUrl(material.downloadRef ? null : material.url);
    } finally {
      setLoading((current) => ({ ...current, [key]: false }));
    }
  };

  const revealMaterial = async (material: Material) => {
    const stored = offline.files[materialKey(material)];
    if (!stored) {
      return;
    }
    setError(null);
    setErrorUrl(null);
    try {
      await revealItemInDir(stored);
    } catch (revealError) {
      setError(`Não foi possível mostrar o arquivo na pasta: ${errorText(revealError)}`);
    }
  };

  const openInBrowser = async () => {
    if (!errorUrl) {
      return;
    }
    try {
      await invoke("open_material_link", { url: errorUrl });
    } catch (openError) {
      setError(`Não foi possível abrir o navegador: ${errorText(openError)}`);
    }
  };

  const clearSearch = () => setQuery("");

  const activeGroup = materialGroups.find((group) => group.key === openFolder);
  const activeDone = activeGroup
    ? activeGroup.items.filter((item) => offline.files[materialKey(item)]).length
    : 0;
  const activeSummary = activeGroup
    ? `${activeGroup.items.length} ${activeGroup.items.length === 1 ? "material" : "materiais"}${
        activeDone > 0 ? ` · ${activeDone} baixados` : ""
      }`
    : "";

  const empty = materials.length === 0;

  return (
    <div className="d-page d-wide d-mat">
      <PageHeader
        eyebrow="Conteúdo extra das matérias"
        title="Materiais"
        sub="Uma pasta para cada matéria."
        showRefresh={false}
      />

      {error ? (
        <div className="d-notice" role="status">
          <span style={{ color: "var(--warn)" }}>
            <Ic name="info" size={18} />
          </span>
          <div className="d-grow">{error}</div>
          {errorUrl ? (
            <button
              type="button"
              className="d-btn d-sm2"
              onClick={() => void openInBrowser()}
            >
              Abrir no navegador
            </button>
          ) : null}
          <button
            type="button"
            className="d-iconbtn"
            aria-label="Fechar aviso"
            onClick={() => setError(null)}
          >
            <Ic name="x" size={16} />
          </button>
        </div>
      ) : null}

      <div className="d-mtools">
        <label className="d-search d-msearch">
          <Ic name="search" size={18} />
          <input
            type="search"
            value={query}
            placeholder="Buscar material"
            aria-label="Buscar material"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <RefreshChip />
      </div>

      {empty ? (
        <div className="d-noresults">
          <Ic name="search" size={32} />
          <b>
            {query ? `Nada encontrado para “${query}”` : "Nenhum material aqui"}
          </b>
          <span>
            {query
              ? "Confira a escrita ou limpe a busca."
              : "Os arquivos e links dos professores aparecem aqui."}
          </span>
          {query ? (
            <button type="button" className="d-btn" onClick={clearSearch}>
              Limpar busca
            </button>
          ) : null}
        </div>
      ) : (
        <div
          className={`d-folders d-swap${activeGroup ? " d-away" : ""}`}
          key={`m-${query}`}
        >
          {materialGroups.map((group, index) => {
            const got = group.items.filter((item) => offline.files[materialKey(item)]).length;
            const hash = hashString(group.key);
            const total = `${group.items.length} ${group.items.length === 1 ? "material" : "materiais"}`;
            return (
              <div className="d-folder-cell" key={group.key} title={group.full}>
                <GlassFolder
                  label={group.label}
                  meta={got > 0 ? `${total} · ${got} baixados` : total}
                  tone={dark ? "dark" : "light"}
                  art={themeRecipe(tokens, hash % 60, dark)}
                  seed={hash % 97}
                  width={300}
                  appearDelay={index * 90}
                  files={group.items.map((item) => ({
                    name: item.title ?? item.fileName ?? "Material",
                    meta: formatOfMaterial(item).toUpperCase(),
                  }))}
                  onOpen={() => {
                    setError(null);
                    setErrorUrl(null);
                    setOpenFolder(group.key);
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      <FolderWindow
        open={Boolean(activeGroup)}
        title={activeGroup?.full ?? ""}
        subtitle={activeSummary}
        items={activeGroup?.items ?? []}
        isStored={(material) => Boolean(offline.files[materialKey(material)])}
        isBusy={(material) => Boolean(loading[materialKey(material)])}
        onOpenItem={(material) => void openMaterial(material)}
        onSaveItem={(material) => void openMaterial(material, true)}
        onDownloadItem={(material) => void downloadMaterial(material)}
        onRevealItem={android ? undefined : (material) => void revealMaterial(material)}
        error={error}
        onClose={closeFolder}
      />
    </div>
  );
}
