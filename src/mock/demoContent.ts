import type { Material, Nota } from "../types";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base);
  next.setDate(next.getDate() + days);
  return next;
}

function ymd(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dm(date: Date): string {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

function at(date: Date, hours: number, minutes: number): string {
  const next = new Date(date);
  next.setHours(hours, minutes, 0, 0);
  return next.toISOString();
}

type MaterialSeed = [title: string, kind: string, description: string];

const PW_FILES: MaterialSeed[] = [
  ["Aula 01 — Como a web funciona", "PDF", "Cliente, servidor, HTTP e DNS."],
  ["Aula 02 — HTML semântico", "PDF", "Tags de estrutura e acessibilidade."],
  ["Aula 03 — CSS: seletores e cascata", "PDF", "Especificidade e herança."],
  ["Aula 04 — Flexbox na prática", "PowerPoint", "Alinhamento, eixos e quebra de linha."],
  ["Aula 05 — CSS Grid", "PowerPoint", "Áreas, colunas e linhas implícitas."],
  ["Aula 06 — Layout responsivo", "PDF", "Media queries e unidades relativas."],
  ["Aula 07 — JavaScript: variáveis e tipos", "PDF", "let, const e coerção de tipos."],
  ["Aula 08 — Funções e escopo", "PDF", "Closures, arrow functions e this."],
  ["Aula 09 — Manipulação do DOM", "PDF", "Seleção, eventos e delegação."],
  ["Aula 10 — Arrays e métodos funcionais", "PowerPoint", "map, filter, reduce e find."],
  ["Aula 11 — Promises e async/await", "PDF", "Assíncrono, fetch e tratamento de erro."],
  ["Aula 12 — Consumindo APIs REST", "PDF", "Métodos HTTP, status e JSON."],
  ["Aula 13 — Módulos ES", "PDF", "import, export e organização de código."],
  ["Aula 14 — Introdução ao React", "PowerPoint", "JSX, componentes e props."],
  ["Aula 15 — Estado com useState", "PDF", "Estado local e renderização."],
  ["Aula 16 — Efeitos com useEffect", "PDF", "Ciclo de vida e dependências."],
  ["Aula 17 — Listas, chaves e formulários", "PDF", "Componentes controlados."],
  ["Aula 18 — Roteamento no front-end", "PowerPoint", "Rotas, links e navegação."],
  ["Aula 19 — Context e estado global", "PDF", "Compartilhando estado entre telas."],
  ["Aula 20 — Testes de componentes", "PDF", "Testing Library e boas práticas."],
  ["Lista de exercícios 1 — HTML e CSS", "PDF", "12 questões com gabarito."],
  ["Lista de exercícios 2 — JavaScript", "PDF", "15 questões de lógica e DOM."],
  ["Lista de exercícios 3 — React", "PDF", "10 componentes para implementar."],
  ["Planilha de critérios do projeto final", "Planilha", "Rubrica de avaliação por entrega."],
  ["Modelo de README do projeto", "PDF", "Estrutura sugerida para documentação."],
  ["Código-base do projeto (starter)", "Código", "Repositório inicial com Vite e React."],
  ["Vídeo — Depurando com DevTools", "Vídeo", "Gravação da aula de depuração."],
  ["Guia de referência rápida de CSS", "Link", "Consulta online de propriedades."],
  ["Documentação oficial do React", "Link", "Referência de componentes e hooks."],
  ["Cheatsheet de JavaScript moderno", "Link", "Resumo de sintaxe ES6+."],
];

const EXTENSIONS: Record<string, string> = {
  PDF: "pdf",
  PowerPoint: "pptx",
  Planilha: "xlsx",
  Código: "zip",
  Vídeo: "mp4",
};

function slug(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function demoMaterials(now: Date): Material[] {
  return PW_FILES.map(([title, kind, description], index) => {
    const isLink = kind === "Link";
    const extension = EXTENSIONS[kind];
    return {
      id: `mat-pw-${pad(index + 1)}`,
      title,
      description,
      kind,
      url: isLink
        ? `https://example.com/pw/${slug(title)}`
        : `https://example.com/pw/${slug(title)}.${extension}`,
      downloadRef: isLink ? null : `ref-pw-${pad(index + 1)}`,
      fileName: isLink ? null : `${slug(title)}.${extension}`,
      publishedAt: ymd(addDays(now, -(PW_FILES.length - index) * 2 - 4)),
      disciplineCode: "PW",
      disciplineName: "Programação Web",
    };
  });
}

export function demoNotas(now: Date): Nota[] {
  const nota = (
    id: string,
    titulo: string,
    conteudo: string,
    code: string,
    name: string,
    daysAgo: number,
    hour: number,
    lousaId: string | null = null,
  ): Nota => ({
    id,
    titulo,
    conteudo,
    disciplinaCodigo: code,
    disciplinaNome: name,
    aulaChave: null,
    lousaId,
    criadaEm: at(addDays(now, -daysAgo), hour, 10),
    atualizadaEm: at(addDays(now, -daysAgo), hour + 1, 5),
  });

  return [
    nota(
      "nota-d1",
      "Flexbox: eixos e alinhamento",
      "# Flexbox\n\n## Conceitos\n\n- `justify-content` alinha no **eixo principal**\n- `align-items` alinha no **eixo cruzado**\n- `flex-wrap` permite quebrar linhas\n\n## Exemplo\n\n```css\n.cartoes {\n  display: flex;\n  gap: 16px;\n  flex-wrap: wrap;\n  justify-content: space-between;\n}\n```\n\n- [x] Ler a apostila da aula 4\n- [ ] Fazer a lista de exercícios 1",
      "PW",
      "Programação Web",
      6,
      8,
    ),
    nota(
      "nota-d2",
      "Promises e async/await",
      "# Assíncrono em JavaScript\n\n1. Toda `Promise` tem três estados: pendente, resolvida ou rejeitada\n2. `await` pausa a função até a promessa resolver\n3. Sempre tratar erro com `try/catch`\n\n```js\nasync function carregar() {\n  try {\n    const res = await fetch('/api/alunos');\n    return await res.json();\n  } catch (erro) {\n    console.error(erro);\n  }\n}\n```\n\n> Cai na P2: diferença entre `Promise.all` e `Promise.allSettled`.",
      "PW",
      "Programação Web",
      5,
      9,
    ),
    nota(
      "nota-d3",
      "Ideias para o projeto final",
      "# Projeto final — Programação Web\n\n## Ideias\n\n- Agenda de estudos com lembretes\n- Controle de gastos da turma\n- Catálogo de livros com busca\n\n## Requisitos\n\n| Item | Peso |\n| --- | --- |\n| Protótipo | 20% |\n| Código | 40% |\n| Apresentação | 40% |\n\n**Prazo do protótipo:** dia 12.",
      "PW",
      "Programação Web",
      4,
      20,
    ),
    nota(
      "nota-d4",
      "JOINs: quando usar cada um",
      "# JOINs em SQL\n\n- **INNER JOIN** — só linhas com correspondência nas duas tabelas\n- **LEFT JOIN** — tudo da esquerda, mesmo sem par\n- **RIGHT JOIN** — tudo da direita\n- **FULL JOIN** — união dos dois lados\n\n```sql\nSELECT a.nome, COUNT(p.id) AS pedidos\nFROM alunos a\nLEFT JOIN pedidos p ON p.aluno_id = a.id\nGROUP BY a.nome;\n```\n\nDúvida para o professor: diferença de desempenho entre `JOIN` e subconsulta.",
      "BD",
      "Banco de Dados",
      4,
      10,
    ),
    nota(
      "nota-d5",
      "Modelo entidade-relacionamento da biblioteca",
      "# Biblioteca — MER\n\n## Entidades\n\n- **Livro** (id, título, ano)\n- **Autor** (id, nome)\n- **Empréstimo** (id, data, devolução)\n\n## Relacionamentos\n\n- Livro N:N Autor (tabela `livro_autor`)\n- Aluno 1:N Empréstimo\n- Livro 1:N Empréstimo\n\n- [x] Desenhar o diagrama\n- [ ] Converter para o modelo lógico",
      "BD",
      "Banco de Dados",
      3,
      14,
    ),
    nota(
      "nota-d6",
      "User stories do projeto",
      "# User stories\n\n**Como** estudante, **quero** ver minhas faltas por matéria, **para** não ultrapassar o limite.\n\n**Como** estudante, **quero** receber aviso de prova, **para** me organizar.\n\n## Critérios de aceite\n\n- Dado que o aluno está logado\n- Quando abrir a tela de faltas\n- Então vê o total e o que resta por disciplina",
      "ES",
      "Engenharia de Software",
      3,
      18,
    ),
    nota(
      "nota-d7",
      "Scrum: cerimônias e papéis",
      "# Scrum\n\n## Papéis\n\n- Product Owner\n- Scrum Master\n- Time de desenvolvimento\n\n## Cerimônias\n\n1. Planejamento da sprint\n2. Reunião diária (15 min)\n3. Revisão da sprint\n4. Retrospectiva\n\n> Sprint do nosso projeto: 2 semanas.",
      "ES",
      "Engenharia de Software",
      2,
      16,
    ),
    nota(
      "nota-d8",
      "Revisão para a recuperação de Matemática",
      "# Matemática Aplicada — recuperação\n\n## Derivadas\n\n- (x^n)' = n·x^(n-1)\n- (sen x)' = cos x\n- Regra da cadeia: (f∘g)' = f'(g)·g'\n\n## Plano de estudo\n\n- [x] Lista de derivadas\n- [ ] Refazer a prova anterior\n- [ ] Tirar dúvidas com o professor\n\n**Meta:** média 6,0.",
      "MA",
      "Matemática Aplicada",
      2,
      21,
    ),
    nota(
      "nota-d9",
      "Estrutura de uma API REST",
      "# API REST\n\n| Método | Rota | Ação |\n| --- | --- | --- |\n| GET | /alunos | lista |\n| GET | /alunos/:id | detalha |\n| POST | /alunos | cria |\n| PUT | /alunos/:id | atualiza |\n| DELETE | /alunos/:id | remove |\n\nCódigos úteis: **200**, **201**, **400**, **404**, **500**.",
      "PW",
      "Programação Web",
      1,
      11,
    ),
    nota(
      "nota-d10",
      "Lembretes da semana",
      "# Lembretes\n\n- [ ] Entregar a lista 2 de JavaScript\n- [ ] Ensaiar a apresentação do protótipo\n- [ ] Pedir revisão da nota de Banco de Dados\n- [x] Baixar os slides de Engenharia de Requisitos\n\n_Atualizado hoje._",
      "ES",
      "Engenharia de Software",
      0,
      7,
    ),
  ];
}

export type LousaDemo = {
  codigo: string;
  nome: string;
  titulo: string;
  linhas: string[];
  aulaChave: string;
  rotulo: string;
};

export function demoLousas(now: Date): Record<string, LousaDemo> {
  const prazo = dm(addDays(now, 9));
  const prova = dm(addDays(now, 16));
  const lista = dm(addDays(now, 11));
  const projeto = dm(addDays(now, 7));
  return {
    ES: {
      codigo: "ES",
      nome: "Engenharia de Software",
      titulo: "Arquitetura em camadas",
      aulaChave: `ES-${ymd(now)}`,
      rotulo: `Engenharia de Software — ${dm(now)}`,
      linhas: [
        "ARQUITETURA EM CAMADAS",
        "",
        "  Apresentação ──► Negócio ──► Dados",
        "    (React)       (API REST)  (Postgres)",
        "",
        "  + separação de responsabilidades",
        "  + testes mais fáceis",
        "  - mais código e mais latência",
        "",
        `  ENTREGA: protótipo  ${prazo}`,
        `  PROVA P2:           ${prova}`,
      ],
    },
    BD: {
      codigo: "BD",
      nome: "Banco de Dados",
      titulo: "JOINs em SQL",
      aulaChave: `BD-${ymd(now)}`,
      rotulo: `Banco de Dados — ${dm(now)}`,
      linhas: [
        "JOINs EM SQL",
        "",
        "  INNER  → só o que casa nos dois",
        "  LEFT   → tudo da esquerda",
        "  RIGHT  → tudo da direita",
        "",
        "  SELECT a.nome, p.total",
        "  FROM alunos a",
        "  JOIN pedidos p ON p.aluno_id = a.id;",
        "",
        `  Lista 4 → entregar ${lista}`,
      ],
    },
    PW: {
      codigo: "PW",
      nome: "Programação Web",
      titulo: "React: hooks",
      aulaChave: `PW-${ymd(now)}`,
      rotulo: `Programação Web — ${dm(now)}`,
      linhas: [
        "REACT: HOOKS",
        "",
        "  useState   → estado local",
        "  useEffect  → efeito colateral",
        "  useMemo    → valor memorizado",
        "",
        "  const [n, setN] = useState(0);",
        "  useEffect(() => { ... }, [n]);",
        "",
        `  Projeto: componentes até ${projeto}`,
      ],
    },
  };
}

const W = 1200;
const H = 800;

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function inkFor(line: string, index: number): string {
  if (index === 0) {
    return "#1f4fa8";
  }
  if (/prova|entrega|lista|projeto/i.test(line)) {
    return "#b3261e";
  }
  if (/^\s*[+-]/.test(line)) {
    return "#1b6b3a";
  }
  return "#1e2430";
}

function boardText(linhas: string[]): string {
  return linhas
    .map((line, index) => {
      if (!line.trim()) {
        return "";
      }
      const tilt = (((index * 37) % 11) - 5) / 9;
      const y = 120 + index * 58;
      const size = index === 0 ? 46 : 38;
      return `<text x="70" y="${y}" font-size="${size}" font-weight="${index === 0 ? 700 : 500}" fill="${inkFor(line, index)}" xml:space="preserve" transform="rotate(${tilt.toFixed(2)} 70 ${y})" style="font-family:ui-monospace,Menlo,Consolas,'DejaVu Sans Mono',monospace;white-space:pre">${escapeXml(line)}</text>`;
    })
    .join("");
}

function boardMarks(linhas: string[]): string {
  return linhas
    .map((line, index) => {
      if (!line.trim()) {
        return "";
      }
      const y = 120 + index * 58;
      const width = Math.min(1060, 38 + line.length * (index === 0 ? 27.6 : 22.8));
      return `<rect x="58" y="${y - 40}" width="${width.toFixed(0)}" height="54" rx="10" fill="rgba(34,197,94,.26)" stroke="rgba(22,163,74,.7)" stroke-width="2"/>`;
    })
    .join("");
}

function dataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const CORNERS: Array<[number, number]> = [
  [110, 90],
  [1090, 60],
  [1060, 710],
  [80, 740],
];

export function lousaCantos(): Array<[number, number]> {
  return CORNERS.map(([x, y]) => [
    Number((x / W).toFixed(4)),
    Number((y / H).toFixed(4)),
  ]);
}

export function lousaOriginal(linhas: string[]): string {
  const [tl, tr, br, bl] = CORNERS;
  const a = (tr[0] - tl[0]) / W;
  const b = (tr[1] - tl[1]) / W;
  const c = (bl[0] - tl[0]) / H;
  const d = (bl[1] - tl[1]) / H;
  const poly = CORNERS.map(([x, y]) => `${x},${y}`).join(" ");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>
<linearGradient id="wall" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7d7468"/><stop offset="1" stop-color="#45403a"/></linearGradient>
<linearGradient id="glare" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient>
<clipPath id="board"><polygon points="${poly}"/></clipPath>
</defs>
<rect width="${W}" height="${H}" fill="url(#wall)"/>
<polygon points="${tl[0] - 14},${tl[1] - 14} ${tr[0] + 14},${tr[1] - 14} ${br[0] + 14},${br[1] + 14} ${bl[0] - 14},${bl[1] + 14}" fill="#b8bcc2"/>
<polygon points="${poly}" fill="#f4f5f2"/>
<g clip-path="url(#board)"><g transform="matrix(${a} ${b} ${c} ${d} ${tl[0]} ${tl[1]})">${boardText(linhas)}</g><polygon points="${poly}" fill="url(#glare)"/></g>
<rect x="260" y="760" width="680" height="26" rx="8" fill="#a3a7ad" opacity=".85"/>
</svg>`;
  return dataUrl(svg);
}

export function lousaPrevia(linhas: string[], destacar = false): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="#f7f8f5"/>
${destacar ? boardMarks(linhas) : ""}${boardText(linhas)}
</svg>`;
  return dataUrl(svg);
}

export function lousaMarkdown(demo: LousaDemo): string {
  return `\`\`\`text\n${demo.linhas.join("\n")}\n\`\`\`\n`;
}
