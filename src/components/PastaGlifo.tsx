export function PastaGlifo({ tamanho = 64 }: { tamanho?: number }) {
  return (
    <svg
      className="d-fw-folder"
      width={tamanho}
      height={tamanho}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      <path
        d="M6 16a5 5 0 0 1 5-5h12.5a4 4 0 0 1 3 1.4l3 3.6H53a5 5 0 0 1 5 5v5H6z"
        className="d-fw-folder-back"
      />
      <path
        d="M6 25h52v22a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5z"
        className="d-fw-folder-front"
      />
    </svg>
  );
}
