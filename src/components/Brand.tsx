type MarkProps = {
  size?: number;
};

export function BrandMark({ size }: MarkProps) {
  return (
    <span
      className="d-logo"
      style={size ? { width: size, height: size } : undefined}
    >
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <rect width="40" height="40" rx="11" style={{ fill: "var(--logo-bg)" }} />
        <rect x="9" y="11" width="22" height="4" rx="2" style={{ fill: "var(--logo-fg)" }} />
        <rect x="9" y="18" width="15" height="4" rx="2" style={{ fill: "var(--logo-fg)" }} />
        <rect x="9" y="25" width="9" height="4" rx="2" style={{ fill: "var(--logo-fg)" }} />
        <circle cx="25" cy="27" r="3.2" style={{ fill: "var(--logo-dot)" }} />
      </svg>
    </span>
  );
}

type WordmarkProps = {
  height?: number;
};

export function BrandWordmark({ height }: WordmarkProps) {
  return (
    <span
      className="d-wm"
      role="img"
      aria-label="Pauta"
      style={height ? { fontSize: height * 1.18 } : undefined}
    >
      <span aria-hidden="true">pauta</span>
    </span>
  );
}

export function BrandLock() {
  return (
    <div className="d-lg-lock">
      <BrandMark />
      <BrandWordmark />
    </div>
  );
}
