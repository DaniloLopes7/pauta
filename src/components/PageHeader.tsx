import type { ReactNode } from "react";
import { useApp } from "../lib/appContext";
import { Ic } from "./Ic";

type PageHeaderProps = {
  eyebrow?: string;
  title: string;
  sub?: string;
  extra?: ReactNode;
  showRefresh?: boolean;
};

export function RefreshChip() {
  const { busy, updatedLabel, refresh } = useApp();
  const syncing = busy === "data";
  return (
    <button
      type="button"
      className="d-chip d-refresh"
      disabled={busy !== null}
      onClick={refresh}
      aria-label={
        syncing
          ? "Atualizando dados"
          : `Atualizar dados${updatedLabel ? `. Última atualização ${updatedLabel}` : ""}`
      }
    >
      <span className={syncing ? "d-spin" : undefined}>
        <Ic name="refresh" size={16} />
      </span>
      {syncing
        ? "Atualizando…"
        : updatedLabel
          ? `Atualizado ${updatedLabel}`
          : "Atualizar dados"}
    </button>
  );
}

export function PageHeader({
  eyebrow,
  title,
  sub,
  extra,
  showRefresh = true,
}: PageHeaderProps) {
  return (
    <header className="d-ph">
      <div>
        {eyebrow ? <div className="d-eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {sub ? <p className="d-sub">{sub}</p> : null}
      </div>
      <div className="d-ph-act">
        {extra}
        {showRefresh ? <RefreshChip /> : null}
      </div>
    </header>
  );
}
