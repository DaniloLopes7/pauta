type SwitchRowProps = {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  sub?: boolean;
  onToggle: () => void;
};

export function SwitchRow({
  label,
  description,
  checked,
  disabled,
  sub,
  onToggle,
}: SwitchRowProps) {
  return (
    <button
      type="button"
      className={`d-swrow${sub ? " d-swsub" : ""}`}
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
    >
      <span className="d-sw-t">
        <b>{label}</b>
        {description ? <small>{description}</small> : null}
      </span>
      <span className="d-sw" />
    </button>
  );
}
