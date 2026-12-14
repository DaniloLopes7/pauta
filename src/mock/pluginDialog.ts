const FOTOS = [
  "/home/maria/Fotos/lousa-engenharia-de-software.jpg",
  "/home/maria/Fotos/lousa-banco-de-dados.jpg",
  "/home/maria/Fotos/lousa-programacao-web.jpg",
];

let fotoIndex = 0;

type OpenOptions = {
  directory?: boolean;
  filters?: Array<{ name: string; extensions: string[] }>;
};

export async function open(
  options?: unknown,
): Promise<string | string[] | null> {
  const { directory, filters } = (options ?? {}) as OpenOptions;
  if (directory) {
    return null;
  }
  const extensions = (filters ?? []).flatMap((filter) => filter.extensions);
  if (extensions.includes("jpg")) {
    const foto = FOTOS[fotoIndex % FOTOS.length];
    fotoIndex += 1;
    return foto;
  }
  if (extensions.includes("md")) {
    return "/home/maria/Documentos/resumo-de-aula.md";
  }
  return null;
}

export async function save(_options?: unknown): Promise<string | null> {
  return null;
}

export async function message(_message: string, _options?: unknown): Promise<void> {}

export async function ask(_message: string, _options?: unknown): Promise<boolean> {
  return false;
}

export async function confirm(_message: string, _options?: unknown): Promise<boolean> {
  return false;
}
