import type { ReactNode } from "react";

type BarProps = {
  pct: number;
  state?: "ok" | "watch" | "risk" | "limit" | "unknown";
  mark?: number;
};

export function Bar({ pct, state, mark }: BarProps) {
  const level = state === "ok" || state === "watch" || state === "risk" || state === "limit";
  return (
    <div
      className="d-bar"
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i
        className={level ? `d-${state}` : undefined}
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
      />
      {mark !== undefined ? <u style={{ left: `${mark}%` }} /> : null}
    </div>
  );
}

type CollapseProps = {
  open: boolean;
  order?: number;
  card?: boolean;
  children: ReactNode;
};

export function Collapse({ open, order, card, children }: CollapseProps) {
  return (
    <div
      className={`d-collapse${card ? " d-cw" : ""}`}
      data-open={open}
      style={order ? { order } : undefined}
    >
      <div className="d-collapse-in">{children}</div>
    </div>
  );
}
