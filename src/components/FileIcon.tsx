import type { ReactNode } from "react";
import type { Material } from "../types";

export type FileFormat =
  | "doc"
  | "pdf"
  | "md"
  | "mdx"
  | "csv"
  | "xls"
  | "xlsx"
  | "txt"
  | "ppt"
  | "pptx"
  | "zip"
  | "rar"
  | "tar"
  | "gz"
  | "code"
  | "html"
  | "js"
  | "jsx"
  | "tsx"
  | "css"
  | "json"
  | "img"
  | "png"
  | "jpg"
  | "jpeg"
  | "video"
  | "link"
  | "file";

const FORMATS: FileFormat[] = [
  "doc", "pdf", "md", "mdx", "csv", "xls", "xlsx", "txt", "ppt", "pptx", "zip",
  "rar", "tar", "gz", "code", "html", "js", "jsx", "tsx", "css", "json", "img",
  "png", "jpg", "jpeg", "video", "link", "file",
];

const ALIASES: Record<string, FileFormat> = {
  docx: "doc",
  odt: "doc",
  rtf: "doc",
  ods: "xls",
  odp: "ppt",
  htm: "html",
  ts: "code",
  py: "code",
  java: "code",
  c: "code",
  cpp: "code",
  cs: "code",
  sql: "code",
  php: "code",
  sh: "code",
  gif: "img",
  webp: "img",
  svg: "img",
  bmp: "img",
  mp4: "video",
  mov: "video",
  mkv: "video",
  avi: "video",
  webm: "video",
  "7z": "rar",
  tgz: "gz",
};

const BANNER: Record<FileFormat, string> = {
  doc: "#3b82f6",
  pdf: "#ef4444",
  md: "#525252",
  mdx: "#525252",
  txt: "#6b7280",
  csv: "#0f766e",
  xls: "#059669",
  xlsx: "#059669",
  ppt: "#f97316",
  pptx: "#f97316",
  zip: "#a855f7",
  rar: "#9333ea",
  tar: "#ca8a04",
  gz: "#a16207",
  html: "#ea580c",
  js: "#ca8a04",
  jsx: "#2563eb",
  css: "#2563eb",
  json: "#eab308",
  tsx: "#2563eb",
  code: "#ea580c",
  img: "#ec4899",
  png: "#525252",
  jpg: "#15803d",
  jpeg: "#15803d",
  video: "#15803d",
  link: "#475569",
  file: "#64748b",
};

const LABEL: Partial<Record<FileFormat, string>> = {
  file: "arq",
  img: "img",
};

function normalizeFormat(value: string | null | undefined): FileFormat | null {
  const key = (value ?? "").trim().toLowerCase().replace(/^\./, "");
  if (!key) {
    return null;
  }
  if ((FORMATS as string[]).includes(key)) {
    return key as FileFormat;
  }
  return ALIASES[key] ?? null;
}

function extensionOf(value: string | null | undefined): string | null {
  const clean = (value ?? "").split(/[?#]/)[0] ?? "";
  const match = /\.([a-z0-9]{1,5})$/i.exec(clean);
  return match?.[1]?.toLowerCase() ?? null;
}

export function formatFromLabel(label?: string | null): FileFormat {
  return normalizeFormat(label) ?? "file";
}

export function formatOfMaterial(material: Material): FileFormat {
  if (
    extensionOf(material.fileName) === "pdf" ||
    extensionOf(material.url) === "pdf" ||
    normalizeFormat(material.kind) === "pdf"
  ) {
    return "pdf";
  }
  const isLink =
    !material.downloadRef &&
    ((material.kind ?? "").toLowerCase() === "link" ||
      Boolean(material.url && !extensionOf(material.url)));
  if (isLink) {
    return "link";
  }
  return (
    normalizeFormat(extensionOf(material.fileName)) ??
    normalizeFormat(extensionOf(material.title)) ??
    normalizeFormat(material.kind) ??
    normalizeFormat(extensionOf(material.url)) ??
    "file"
  );
}

function Line({ w, tone = "b" }: { w: number | string; tone?: "a" | "b" | "c" | "d" }) {
  return <i className={`d-fi-l d-fi-${tone}`} style={{ width: w }} />;
}

function Pair({ a, b, tone = "b" }: { a: number | string; b?: number | string; tone?: "a" | "b" }) {
  return (
    <div className="d-fi-row">
      <Line w={a} tone={tone} />
      {b !== undefined ? <Line w={b} tone={tone} /> : null}
    </div>
  );
}

function Tag({ text, className }: { text: string; className?: string }) {
  return <span className={`d-fi-t${className ? ` ${className}` : ""}`}>{text}</span>;
}

function Brackets({ open, close, color }: { open: string; close: string; color: string }) {
  return (
    <div className="d-fi-row">
      <Tag text={open} />
      <i className="d-fi-l" style={{ width: 11, background: color }} />
      <Tag text={close} />
    </div>
  );
}

function placeholderOf(format: FileFormat): ReactNode {
  switch (format) {
    case "md":
    case "mdx":
      return (
        <div className="d-fi-col">
          <div className="d-fi-row">
            <Tag text="#" className="d-fi-bold" />
            <Line w={22} tone="a" />
          </div>
          <Line w="33%" />
          <Line w={28} />
          <Line w={32} />
          <Line w={16} />
        </div>
      );
    case "xls":
    case "xlsx":
      return (
        <div className="d-fi-grid">
          <i className="d-fi-cell d-fi-a" />
          <i className="d-fi-cell d-fi-a" />
          <i className="d-fi-cell d-fi-a" />
          {Array.from({ length: 8 }, (_, index) => (
            <i className="d-fi-cell d-fi-c" key={index} />
          ))}
        </div>
      );
    case "csv":
      return (
        <div className="d-fi-col">
          <div className="d-fi-grid d-fi-round">
            <i className="d-fi-cell d-fi-a" />
            <i className="d-fi-cell d-fi-a" />
            <i className="d-fi-cell d-fi-a" />
          </div>
          <div className="d-fi-grid d-fi-round d-fi-thin">
            {Array.from({ length: 8 }, (_, index) => (
              <i className="d-fi-cell d-fi-c" key={index} />
            ))}
          </div>
        </div>
      );
    case "zip":
    case "rar":
    case "tar":
    case "gz":
      return (
        <div className="d-fi-zip">
          {Array.from({ length: 9 }, (_, index) => (
            <div className="d-fi-zrow" key={index}>
              <i className={index % 2 === 0 ? "d-fi-a" : "d-fi-c"} />
              <i className={index % 2 === 0 ? "d-fi-c" : "d-fi-a"} />
            </div>
          ))}
        </div>
      );
    case "ppt":
    case "pptx":
      return (
        <div className="d-fi-col">
          <div className="d-fi-slide">
            <i className="d-fi-sq" style={{ background: "rgba(251,146,60,.45)" }} />
            <Line w={26} tone="d" />
          </div>
          <div className="d-fi-row d-fi-center">
            <Line w={26} tone="d" />
            <Line w={13} tone="d" />
          </div>
          <Line w={13} tone="d" />
          <Line w={17} tone="d" />
        </div>
      );
    case "img":
    case "png":
    case "jpg":
    case "jpeg":
      return (
        <div className="d-fi-slide">
          <i className="d-fi-sq" style={{ background: "rgba(250,204,21,.45)" }} />
          <Line w={13} tone="d" />
          <Line w={26} tone="d" />
        </div>
      );
    case "video":
      return (
        <div className="d-fi-slide">
          <i className="d-fi-play" />
          <Line w={13} tone="d" />
          <Line w={26} tone="d" />
        </div>
      );
    case "html":
    case "js":
    case "jsx":
    case "tsx":
    case "code":
      return (
        <div className="d-fi-col">
          <Brackets open="<" close=">" color="rgba(52,211,153,.65)" />
          <div className="d-fi-indent">
            <Brackets open="<" close=">" color="rgba(56,189,248,.65)" />
          </div>
          <div className="d-fi-indent">
            <Brackets open="</" close=">" color="rgba(56,189,248,.65)" />
          </div>
          <Brackets open="<" close="/>" color="rgba(52,211,153,.65)" />
        </div>
      );
    case "css":
      return (
        <div className="d-fi-col">
          <Tag text="{" className="d-fi-brace" />
          {[
            [10, 14],
            [14, 7],
            [10, 14],
          ].map(([a, b], index) => (
            <div className="d-fi-row d-fi-indent" key={index}>
              <i className="d-fi-l" style={{ width: a, background: "rgba(56,189,248,.65)" }} />
              <i className="d-fi-l" style={{ width: b, background: "rgba(56,189,248,.65)" }} />
            </div>
          ))}
          <Tag text="}" className="d-fi-brace" />
        </div>
      );
    case "json":
      return (
        <div className="d-fi-col">
          <Tag text="{" className="d-fi-brace" />
          <div className="d-fi-row d-fi-indent">
            <Line w={10} tone="a" />
            <Line w={14} tone="a" />
          </div>
          <div className="d-fi-row d-fi-indent">
            <Line w={14} />
            <Line w={7} />
          </div>
          <div className="d-fi-row d-fi-indent">
            <Line w={10} />
            <Line w={14} />
          </div>
          <Tag text="}" className="d-fi-brace" />
        </div>
      );
    case "link":
      return (
        <svg className="d-fi-chain" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
          <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
        </svg>
      );
    default:
      return (
        <div className="d-fi-col">
          <Line w="50%" tone="a" />
          <Pair a="33%" b="33%" />
          <Pair a="50%" b="33%" />
          <Pair a="33%" b="33%" />
          <Pair a="33%" b="50%" />
          <Line w="33%" />
        </div>
      );
  }
}

type FileIconProps = {
  format: FileFormat;
};

export function FileIcon({ format }: FileIconProps) {
  const label = LABEL[format] ?? format;
  return (
    <span className="d-fi" aria-hidden="true">
      <span className="d-fi-banner" style={{ background: BANNER[format] }}>
        {label}
      </span>
      <span className="d-fi-page">{placeholderOf(format)}</span>
    </span>
  );
}

const KIND_LABELS: Partial<Record<FileFormat, string>> = {
  doc: "Documento Word",
  pdf: "Documento PDF",
  md: "Texto Markdown",
  mdx: "Texto Markdown",
  txt: "Texto simples",
  csv: "Planilha CSV",
  xls: "Planilha Excel",
  xlsx: "Planilha Excel",
  ppt: "Apresentação",
  pptx: "Apresentação",
  zip: "Arquivo compactado",
  rar: "Arquivo compactado",
  tar: "Arquivo compactado",
  gz: "Arquivo compactado",
  html: "Página HTML",
  css: "Folha de estilo",
  json: "Documento JSON",
  js: "Código",
  jsx: "Código",
  tsx: "Código",
  code: "Código",
  img: "Imagem",
  png: "Imagem PNG",
  jpg: "Imagem JPEG",
  jpeg: "Imagem JPEG",
  video: "Vídeo",
  link: "Link",
  file: "Arquivo",
};

export function formatLabel(format: FileFormat): string {
  return KIND_LABELS[format] ?? "Arquivo";
}
