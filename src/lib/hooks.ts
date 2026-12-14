import { useEffect, useLayoutEffect, useRef, useState } from "react";

export function useExit(open: boolean, ms = 200) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) {
      return;
    }
    setClosing(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [open, ms, mounted]);

  return { mounted: open || mounted, closing: !open && closing };
}

export function useSlidingIndicator<T extends HTMLElement>(
  deps: unknown[],
  selector = '[aria-selected="true"],[aria-pressed="true"]',
) {
  const ref = useRef<T>(null);

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) {
      return;
    }
    const place = () => {
      const selected = container.querySelector<HTMLElement>(selector);
      if (selected && selected.offsetWidth > 0) {
        container.style.setProperty("--x", `${selected.offsetLeft}px`);
        container.style.setProperty("--w", `${selected.offsetWidth}px`);
      }
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return ref;
}

export function useViewportWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

export function useDismiss(
  open: boolean,
  onClose: () => void,
  scope: string,
) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as HTMLElement).closest(scope)) {
        onClose();
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, scope]);
}

export function useSeenCount(
  key: string,
  count: number,
  ready: boolean,
  viewing: boolean,
): number {
  const [seen, setSeen] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(key);
      const value = raw === null ? 0 : Number(raw);
      return Number.isFinite(value) ? value : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    if (!ready || seen === count) {
      return;
    }
    if (viewing || count < seen) {
      setSeen(count);
      try {
        localStorage.setItem(key, String(count));
      } catch (error) {
        void error;
      }
    }
  }, [key, count, ready, viewing, seen]);

  return count > seen ? count : 0;
}

export function useDarkScheme(): boolean {
  const [dark, setDark] = useState(
    () => document.documentElement.style.colorScheme === "dark",
  );
  useEffect(() => {
    const root = document.documentElement;
    const read = () => setDark(root.style.colorScheme === "dark");
    const observer = new MutationObserver(read);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme", "style"],
    });
    read();
    return () => observer.disconnect();
  }, []);
  return dark;
}

export function useCompactWidth(limit: number): boolean {
  const [compact, setCompact] = useState(() => window.innerWidth < limit);
  useEffect(() => {
    const onResize = () => setCompact(window.innerWidth < limit);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [limit]);
  return compact;
}

const TOKEN_NAMES = ["bg", "surface", "text", "accent", "caution", "ok", "warn"] as const;

export type ThemeTokenValues = Record<(typeof TOKEN_NAMES)[number], string>;

function readTokens(): ThemeTokenValues {
  const style = getComputedStyle(document.documentElement);
  const out = {} as ThemeTokenValues;
  for (const name of TOKEN_NAMES) {
    out[name] = style.getPropertyValue(`--${name}`).trim() || "#808080";
  }
  return out;
}

export function useThemeTokens(): ThemeTokenValues {
  const [tokens, setTokens] = useState(readTokens);
  useEffect(() => {
    const root = document.documentElement;
    const read = () => {
      const next = readTokens();
      setTokens((current) =>
        JSON.stringify(current) === JSON.stringify(next) ? current : next,
      );
    };
    const observer = new MutationObserver(read);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-theme", "style"],
    });
    read();
    return () => observer.disconnect();
  }, []);
  return tokens;
}
