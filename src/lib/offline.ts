import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { formatOfMaterial } from "../components/FileIcon";
import type { Material, StudentData } from "../types";
import type { OfflineState } from "./appContext";
import {
  loadOffline,
  saveOffline,
  type OfflineMap,
  type Preferences,
} from "./prefs";

export function materialKey(material: Material): string {
  return material.id ?? material.title ?? material.fileName ?? "material";
}

export function isDownloadable(material: Material): boolean {
  return Boolean(material.downloadRef || material.url);
}

function onCellular(): boolean {
  const connection = (
    navigator as Navigator & { connection?: { type?: string } }
  ).connection;
  return connection?.type === "cellular";
}

export function useOffline(
  data: StudentData | null,
  loggedIn: boolean,
  prefs: Preferences,
): OfflineState {
  const [files, setFiles] = useState<OfflineMap>(loadOffline);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const runningRef = useRef(false);
  const generation = useRef(0);
  const filesRef = useRef(files);
  filesRef.current = files;

  const register = useCallback((key: string, path: string) => {
    setFiles((current) => {
      const next = { ...current, [key]: path };
      saveOffline(next);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    generation.current++;
    filesRef.current = {};
    setProgress({ done: 0, total: 0 });
    saveOffline({});
    setFiles({});
  }, []);

  const run = useCallback(async () => {
    if (!data || runningRef.current) {
      return;
    }
    const pending = data.materials.filter(
      (material) =>
        isDownloadable(material) && !filesRef.current[materialKey(material)],
    );
    if (pending.length === 0) {
      return;
    }
    runningRef.current = true;
    const pedido = generation.current;
    setRunning(true);
    setProgress({ done: 0, total: pending.length });
    let done = 0;
    for (const material of pending) {
      try {
        const path = await invoke<string>("download_material", {
          downloadRef: material.downloadRef,
          url: material.url,
          discipline: material.disciplineName ?? material.disciplineCode ?? null,
          title: material.title ?? material.fileName ?? "Material",
          abrir: false,
          pdf: formatOfMaterial(material) === "pdf",
        });
        if (pedido !== generation.current) break;
        register(materialKey(material), path);
      } catch (error) {
        void error;
      }
      if (pedido !== generation.current) break;
      done += 1;
      setProgress({ done, total: pending.length });
    }
    runningRef.current = false;
    setRunning(false);
  }, [data, register]);

  useEffect(() => {
    if (!loggedIn || !data || !prefs.setupDone || !prefs.autoDownload) {
      return;
    }
    if (prefs.wifiOnly && onCellular()) {
      return;
    }
    void run();
  }, [loggedIn, data, prefs.setupDone, prefs.autoDownload, prefs.wifiOnly, run]);

  return {
    files,
    running,
    done: progress.done,
    total: progress.total,
    downloadAll: () => void run(),
    register,
    clear,
  };
}
