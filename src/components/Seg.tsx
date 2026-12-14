import { useSlidingIndicator } from "../lib/hooks";

type SegOption<T extends string> = {
  id: T;
  label: string;
  count?: number;
  className?: string;
};

type SegProps<T extends string> = {
  options: Array<SegOption<T>>;
  value: T;
  onChange: (id: T) => void;
  label: string;
  variant?: "seg" | "tabs";
};

export function Seg<T extends string>({
  options,
  value,
  onChange,
  label,
  variant = "seg",
}: SegProps<T>) {
  const ref = useSlidingIndicator<HTMLDivElement>([value, options.length]);
  const tabs = variant === "tabs";

  return (
    <div
      ref={ref}
      className={tabs ? "d-utabs" : "d-seg"}
      role={tabs ? "tablist" : "group"}
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={option.className}
          role={tabs ? "tab" : undefined}
          aria-selected={tabs ? value === option.id : undefined}
          aria-pressed={tabs ? undefined : value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
          {option.count !== undefined ? (
            <span className="d-cnt">{option.count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
