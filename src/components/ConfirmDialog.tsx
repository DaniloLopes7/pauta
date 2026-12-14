import { useEffect, useId, useRef } from "react";
import { useExit } from "../lib/hooks";

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  open,
  title,
  description,
  details,
  confirmLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { mounted, closing } = useExit(open, 220);
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [open, onCancel]);

  if (!mounted) {
    return null;
  }

  return (
    <div
      className={`d-scrim${closing ? " d-closing" : ""}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className="d-dlg"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId}>{title}</h2>
        <p>{description}</p>
        {details && details.length > 0 ? (
          <ul>
            {details.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ) : null}
        <div className="d-acts">
          <button
            type="button"
            className="d-btn"
            ref={cancelRef}
            onClick={onCancel}
          >
            Cancelar
          </button>
          <button type="button" className="d-btn d-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
