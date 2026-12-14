import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { ThemeId } from "../lib/theme";
import { Ic } from "./Ic";

export const THEME_CHOICES: Array<{ id: ThemeId; icon: string; label: string }> = [
  { id: "auto", icon: "monitor", label: "Automático" },
  { id: "claro", icon: "sun", label: "Claro" },
  { id: "escuro", icon: "moon", label: "Escuro" },
];

// Tempo para o marcador chegar ao destino antes do tema trocar.
const SLIDE_MS = 260;

type ThemeToggleProps = {
  theme: ThemeId;
  onChange: (theme: ThemeId) => void;
  size?: "sm" | "md";
  className?: string;
};

export function ThemeToggle({
  theme,
  onChange,
  size = "sm",
  className,
}: ThemeToggleProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  // O marcador desliza na hora (ao vivo) e o tema só troca depois, quando ele já
  // chegou: assim o crossfade da tela não briga com a animação do marcador.
  const [pending, setPending] = useState<ThemeId | null>(null);
  const timer = useRef(0);
  const shown = pending ?? theme;
  const index = Math.max(
    0,
    THEME_CHOICES.findIndex((option) => option.id === shown),
  );

  useEffect(() => {
    if (pending !== null && pending === theme) {
      setPending(null);
    }
  }, [pending, theme]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const choose = (id: ThemeId) => {
    if (id === shown) {
      return;
    }
    setPending(id);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onChange(id), SLIDE_MS);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const next = (index + step + THEME_CHOICES.length) % THEME_CHOICES.length;
    choose(THEME_CHOICES[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div
      className={`d-tt d-tt-${size}${className ? ` ${className}` : ""}`}
      role="radiogroup"
      aria-label="Tema"
      style={{ "--tt-i": index } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      <span className="d-tt-mark" aria-hidden="true" />
      {THEME_CHOICES.map((option, position) => {
        const active = position === index;
        return (
          <button
            key={option.id}
            ref={(node) => {
              refs.current[position] = node;
            }}
            type="button"
            role="radio"
            className="d-tt-b"
            aria-checked={active}
            aria-label={`Tema ${option.label}`}
            title={`Tema ${option.label}`}
            tabIndex={active ? 0 : -1}
            onClick={() => choose(option.id)}
          >
            <Ic name={option.icon} size={size === "md" ? 16 : 14} />
          </button>
        );
      })}
    </div>
  );
}
