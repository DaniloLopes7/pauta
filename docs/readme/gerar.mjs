import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));
const W = 1280;
const INK = "#1D1D1F";
const MUT = "#8A8A8E";
const ACC = "#C2410C";
const SANS = "Inter,'Segoe UI',system-ui,-apple-system,'Helvetica Neue',Helvetica,Arial,sans-serif";
const BODY = SANS;
const MONO = "'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace";

const out = [];
let y = 0;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function tx(x, yy, str, o = {}) {
  const a = [
    `x="${x}"`,
    `y="${yy}"`,
    `font-family="${o.family ?? SANS}"`,
    `font-size="${o.size ?? 16}"`,
    `font-weight="${o.weight ?? 400}"`,
    `fill="${o.fill ?? INK}"`,
  ];
  if (o.anchor) a.push(`text-anchor="${o.anchor}"`);
  if (o.ls) a.push(`letter-spacing="${o.ls}"`);
  if (o.underline) a.push(`text-decoration="underline"`);
  if (o.preserve) a.push(`xml:space="preserve"`);
  const dx = o.anchor === "middle" && o.ls ? o.ls / 2 : 0;
  if (dx) a[0] = `x="${x + dx}"`;
  out.push(`<text ${a.join(" ")}>${o.raw ? str : esc(str)}</text>`);
}

function wrap(str, width, size, factor) {
  const max = Math.floor(width / (size * factor));
  const lines = [];
  let cur = "";
  for (const w of str.split(/\s+/)) {
    if (!cur) cur = w;
    else if ((cur + " " + w).length <= max) cur += " " + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function para(x, yy, width, str, o = {}) {
  const size = o.size ?? 17;
  const lh = o.lh ?? Math.round(size * 1.7);
  const family = o.family ?? BODY;
  const factor = o.factor ?? (family === MONO ? 0.6 : 0.53);
  const lines = wrap(str, width, size, factor);
  const ax = o.anchor === "middle" ? x + width / 2 : o.anchor === "end" ? x + width : x;
  lines.forEach((l, i) =>
    tx(ax, yy + i * lh, l, { family, size, fill: o.fill ?? MUT, anchor: o.anchor, weight: o.weight }),
  );
  return yy + lines.length * lh;
}

function piece(file) {
  const raw = readFileSync(join(DIR, file), "utf8");
  const h = Number(raw.match(/viewBox="0 0 \d+ (\d+)"/)[1]);
  const p = file.replace(/\W/g, "");
  let body = raw.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  body = body
    .replace(/class="([^"]+)"/g, (_, c) => `class="${c.split(/\s+/).map((k) => `${p}-${k}`).join(" ")}"`)
    .replace(/id="([^"]+)"/g, `id="${p}-$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${p}-$1)`)
    .replace(/<style>([\s\S]*?)<\/style>/, (_, css) => {
      const scoped = css
        .replace(/(^|})\s*text\{/g, `$1 .${p} text{`)
        .replace(/\.([a-zA-Z][\w-]*)\{/g, `.${p} .${p}-$1{`);
      return `<style>${scoped}</style>`;
    });
  out.push(`<g class="${p}" transform="translate(0,${y})">${body}</g>`);
  y += h;
}

function titulo(nome) {
  y += 70;
  tx(640, y + 52, nome, { size: 52, weight: 700, ls: 18, anchor: "middle" });
  out.push(`<rect x="590" y="${y + 96}" width="100" height="4" fill="${INK}"/>`);
  y += 170;
}

function codigo(x, yy, width, linhas) {
  const lh = 24;
  const h = linhas.length * lh + 36;
  out.push(`<rect x="${x}" y="${yy}" width="${width}" height="${h}" fill="#FFFFFF" stroke="${INK}" stroke-width="1.2"/>`);
  linhas.forEach((l, i) => tx(x + 24, yy + 30 + i * lh, l, { family: MONO, size: 14, fill: l.startsWith("#") ? MUT : INK, preserve: true }));
  return yy + h;
}

function rotulo(x, yy, str, anchor) {
  tx(x, yy, str.toUpperCase(), { size: 13, weight: 700, ls: 2.5, fill: ACC, anchor });
}

piece("hero.svg");

y += 10;
tx(640, y, "BAIXAR&#160;&#160;&#160;/&#160;&#160;&#160;COMEÇAR&#160;&#160;&#160;/&#160;&#160;&#160;GUIA DO PROJETO", { size: 14, weight: 700, ls: 3, anchor: "middle", raw: true });
tx(640, y + 34, "VERSÃO 2.9.0 · PAUTA-DOWNLOAD.VERCEL.APP", { size: 12, weight: 600, ls: 2.5, fill: MUT, anchor: "middle" });
y += 50;

titulo("SOBRE");
{
  const top = y;
  ["Olá, este é o Pauta,", "o SIGA do jeito que", "o aluno da Fatec", "precisa."].forEach((l, i) =>
    tx(450, top + 26 + i * 38, l, { family: BODY, size: 28, anchor: "end" }),
  );
  let a = para(
    490,
    top + 18,
    350,
    "O Pauta é um aplicativo desktop e mobile, não oficial, para o SIGA Alunos do Centro Paula Souza. Você entra com a sua própria conta, no site real do SIGA, e o app organiza o que importa no dia a dia: quanto ainda dá para faltar, quando é a próxima aula, qual entrega vem aí, o que o professor publicou e como estão as notas.",
  );
  let b = para(
    880,
    top + 18,
    350,
    "O app é local-first. Não existe backend próprio, telemetria nem sincronização em nuvem. As páginas do SIGA são lidas no próprio aparelho, os dados ficam num banco SQLite local e os cookies de sessão vão para o cofre de senhas do sistema. As integrações com o Google são opcionais e usam a conta e a chave do próprio aluno.",
  );
  y = Math.max(a, b) + 24;
  tx(640, y, "O PAUTA NÃO TEM NENHUM VÍNCULO COM O CENTRO PAULA SOUZA", { size: 12, weight: 700, ls: 2.5, fill: ACC, anchor: "middle" });
  y += 50;
}
piece("numeros.svg");

titulo("RECURSOS");
piece("recursos.svg");
{
  const itens = [
    ["Início", "Próxima aula, faltas, entregas e avisos"],
    ["Agenda", "Aulas, compromissos e semestre"],
    ["Faltas", "Limite de 25% e quanto ainda resta"],
    ["Notas", "Médias, avaliações e histórico"],
    ["Materiais", "Arquivos por matéria, também offline"],
    ["Anotações", "Markdown, pastas e busca FTS5"],
    ["Chat com a IA", "Perguntas com permissão por pedido"],
    ["Integrações", "Google Calendar nos dois sentidos"],
    ["Configurações", "Temas, alto contraste e avisos"],
  ];
  itens.forEach(([n, s], i) => {
    const cx = i === itens.length - 1 && i % 2 === 0 ? 640 : i % 2 === 0 ? 445 : 835;
    const yy = y + 20 + Math.floor(i / 2) * 74;
    tx(cx, yy, n, { size: 21, weight: 600, ls: 1.2, anchor: "middle" });
    tx(cx, yy + 24, s, { size: 12, weight: 600, ls: 1.4, fill: ACC, anchor: "middle" });
  });
  y += 20 + Math.ceil(itens.length / 2) * 74 + 30;
  y = para(
    240,
    y,
    800,
    "Além das telas: atualização automática a cada 30 minutos, notificações quando muda nota, falta, horário, material ou conteúdo de aula, login assistido com e-mail e senha no desktop e, para o 1º semestre de Ciência de Dados, a agenda pública da turma junto da Agenda.",
    { anchor: "middle" },
  );
  y += 30;
}

titulo("FLUXO");
piece("fluxo.svg");
y += 30;
{
  const passos = [
    ["Login no SIGA", "O app abre o site real do SIGA numa janela própria e o aluno entra pela Microsoft. No desktop, o login assistido conduz a página numa janela escondida e mostra no app o código ou o número do Authenticator."],
    ["Cookies no cofre", "A cada 900 ms o app lê os cookies da janela, aplica só os do SIGA em memória e testa a sessão. Só com o teste confirmado eles vão para o cofre do sistema. A senha nunca toca o disco."],
    ["Coleta das seis seções", "Com um único mutex segurando o acesso, o backend navega por perfil, notas, faltas, horário, histórico e disciplinas. Uma falha vira aviso e o resto continua."],
    ["Leitura do HTML", "O SIGA usa GeneXus: cada clique é um POST com o estado GXState cifrado em AES-128-CBC. O app reproduz isso e transforma o HTML em dados com o scraper."],
    ["Snapshot no SQLite", "Cada carga vira um snapshot local. O diff com o anterior aponta nota publicada, falta lançada ou material novo, e isso vira notificação."],
    ["Interface React", "O frontend recebe os dados por IPC e calcula limite de faltas, semestre, prazos previstos e médias em lib/academic.ts."],
  ];
  for (let r = 0; r < 3; r++) {
    let fim = y;
    [0, 1].forEach((c) => {
      const i = r * 2 + c;
      const x = c === 0 ? 130 : 690;
      rotulo(x, y, String(i + 1).padStart(2, "0"));
      tx(x + 44, y, passos[i][0], { size: 18, weight: 600, ls: 0.8 });
      fim = Math.max(fim, para(x, y + 32, 460, passos[i][1], { size: 16 }));
    });
    y = fim + 30;
  }
  y = para(
    240,
    y + 4,
    800,
    "Ao abrir, o app mostra o último snapshot na hora e renova a sessão em segundo plano, sem abrir janela. Se o SIGA recusar a sessão, os cookies são apagados e o app pede login de novo.",
    { anchor: "middle" },
  );
  y += 30;
}

titulo("ARQUITETURA");
piece("arquitetura.svg");
{
  y += 40;
  const stack = [
    ["Tauri 2", "shell"],
    ["React 19", "interface"],
    ["Rust 2024", "backend"],
    ["reqwest", "HTTP rustls"],
    ["SQLite", "WAL e FTS5"],
    ["CodeMirror 6", "editor"],
  ];
  stack.forEach(([n, s], i) => {
    const cx = 190 + i * 180;
    tx(cx, y, n, { size: 17, weight: 600, ls: 1.2, anchor: "middle" });
    tx(cx, y + 22, s.toUpperCase(), { size: 11, weight: 700, ls: 2, fill: ACC, anchor: "middle" });
  });
  y += 100;
  tx(640, y, "Módulos do backend", { size: 18, weight: 600, ls: 1.5, anchor: "middle" });
  y += 46;
  const mods = [
    ["session.rs", "sessão, cookies, cofre e teste de sessão"],
    ["login.rs · login_assist.rs", "janela de login, renovação e login assistido"],
    ["scrape.rs", "cliente GXState (AES-128-CBC), GET e POST"],
    ["sections.rs", "orquestra as seis seções e lê o HTML"],
    ["db.rs", "snapshots, diff entre cargas e cache"],
    ["notes.rs", "anotações, pastas, FTS5 e arquivos .md"],
    ["prefs.rs", "atualização automática e avisos"],
    ["chat.rs · chat_context.rs", "chat, contexto por lista branca"],
    ["chat_guard.rs", "limpeza de dados pessoais"],
    ["gemini.rs · google_ia.rs", "Gemini com streaming, cofre da chave"],
    ["google_calendar.rs", "OAuth 2.0 com PKCE, exportar e importar"],
    ["download.rs · office.rs", "materiais e texto de docx, pptx e xlsx"],
    ["notifications.rs", "avisos de mudança"],
    ["privacy.rs", "sair e apagar dados locais"],
  ];
  mods.forEach(([m, d], i) => {
    const x = i % 2 === 0 ? 150 : 690;
    const yy = y + Math.floor(i / 2) * 58;
    tx(x, yy, m, { family: MONO, size: 14 });
    tx(x, yy + 22, d, { family: BODY, size: 16, fill: MUT });
  });
  y += Math.ceil(mods.length / 2) * 58 + 30;
  tx(640, y, "Decisões que valem para todo o código", { size: 18, weight: 600, ls: 1.5, anchor: "middle" });
  y += 46;
  const dec = [
    ["Estado sem biblioteca", "App.tsx é dono do estado e a navegação é um useState. Sem router, Redux ou Zustand."],
    ["Contrato espelhado", "Structs Rust serializam em camelCase e src/types.ts repete os mesmos nomes."],
    ["Português em tudo", "Mensagens do backend e da interface são escritas em pt-BR."],
    ["Bundle enxuto", "CSS puro com temas por variáveis. Sem Tailwind, shadcn ou pacotes de ícones."],
  ];
  for (let r = 0; r < 2; r++) {
    let fim = y;
    [0, 1].forEach((c) => {
      const [t, d] = dec[r * 2 + c];
      const x = c === 0 ? 150 : 690;
      tx(x, y, t, { size: 16, weight: 600, ls: 0.8 });
      fim = Math.max(fim, para(x, y + 28, 440, d, { size: 16 }));
    });
    y = fim + 24;
  }
  y += 10;
}

titulo("PRIVACIDADE");
{
  tx(640, y + 10, "Os dados do aluno ficam com o aluno.", { family: BODY, size: 30, anchor: "middle" });
  y += 80;
  const cols = [
    ["Banco local", [["Notas, faltas e horário", "meu-siga.db"], ["Anotações", "notas.db e notas/"]]],
    ["Cofre do sistema", [["Cookies do SIGA", "keyring ou keystore"], ["Tokens do Google", "keyring ou keystore"], ["Chave da IA", "keyring ou keystore"]]],
    ["Fora do banco", [["Conversa do chat", "só na memória"], ["Materiais baixados", "Downloads/Pauta"]]],
  ];
  let fim = y;
  cols.forEach(([h, itens], c) => {
    const cx = 240 + c * 400;
    tx(cx, y, h, { size: 18, weight: 600, ls: 1.5, anchor: "middle" });
    itens.forEach(([n, s], i) => {
      const yy = y + 48 + i * 62;
      tx(cx, yy, n, { size: 14, weight: 700, ls: 1.6, anchor: "middle" });
      tx(cx, yy + 24, s, { family: BODY, size: 17, anchor: "middle" });
      fim = Math.max(fim, yy + 24);
    });
  });
  y = fim + 70;
  const regras = [
    ["Sem servidor intermediário", "O app fala direto com o SIGA e, se o aluno quiser, com o Google."],
    ["Chat com minimização", "O contexto sai do último snapshot por lista branca. Nome, RA, CPF, professores e links nunca são enviados, e um teste em Rust protege a regra."],
    ["Permissão por pedido", "A IA pede, o aluno libera anotação ou material um a um. Materiais são baixados em memória e não tocam o disco."],
    ["Sem telemetria", "Nada de analytics, rastreamento ou sincronização em nuvem. Nenhum dado passa por servidor do projeto."],
    ["Um botão para tudo", "“Sair e apagar dados locais” limpa sessão, banco, downloads e credenciais. As anotações têm ação própria."],
    ["Janela blindada", "A política de segurança bloqueia unsafe-eval, objetos e frames externos."],
  ];
  for (let r = 0; r < 3; r++) {
    let f = y;
    [0, 1].forEach((c) => {
      const [t, d] = regras[r * 2 + c];
      const x = c === 0 ? 150 : 690;
      tx(x, y, t, { size: 16, weight: 600, ls: 0.8 });
      f = Math.max(f, para(x, y + 28, 440, d, { size: 16 }));
    });
    y = f + 24;
  }
  y += 10;
}

titulo("COMEÇANDO");
{
  tx(370, y, "Só a interface", { size: 18, weight: 600, ls: 1.2, anchor: "middle" });
  tx(910, y, "App completo", { size: 18, weight: 600, ls: 1.2, anchor: "middle" });
  y += 24;
  para(100, y, 540, "Dados fictícios, sem Rust, conta nem rede.", { size: 16, anchor: "middle" });
  para(640, y, 540, "Node.js 20+, Rust e as dependências do Tauri 2.", { size: 16, anchor: "middle" });
  y += 30;
  const a = codigo(100, y, 520, ["npm install", "npm run dev:mock", "", "# abra localhost:1420/#demo"]);
  const b = codigo(660, y, 520, [
    "# Ubuntu ou Debian",
    "sudo apt install build-essential curl wget \\",
    "  file libwebkit2gtk-4.1-dev libxdo-dev \\",
    "  libssl-dev libayatana-appindicator3-dev \\",
    "  librsvg2-dev libsecret-1-dev",
    "",
    "npm install",
    "npm run tauri dev",
  ]);
  y = Math.max(a, b) + 60;
  tx(640, y, "Comandos", { size: 18, weight: 600, ls: 1.5, anchor: "middle" });
  y += 46;
  const cmds = [
    ["npm run dev", "só a interface, em localhost:1420"],
    ["npm run dev:mock", "interface com dados fictícios"],
    ["npm run tauri dev", "app completo, com o backend em Rust"],
    ["npm run build", "checagem de tipos e build de produção"],
    ["npm run release:deb", "gera .deb e .exe localmente"],
    ["npm run release:android", "gera o .apk"],
  ];
  cmds.forEach(([m, d], i) => {
    const x = i % 2 === 0 ? 150 : 690;
    const yy = y + Math.floor(i / 2) * 58;
    tx(x, yy, m, { family: MONO, size: 14 });
    tx(x, yy + 22, d, { family: BODY, size: 16, fill: MUT });
  });
  y += 3 * 58 + 30;
  tx(370, y, "Verificações", { size: 18, weight: 600, ls: 1.2, anchor: "middle" });
  tx(910, y, "Estrutura", { size: 18, weight: 600, ls: 1.2, anchor: "middle" });
  y += 26;
  const c = codigo(100, y, 520, [
    "npx tsc --noEmit",
    "",
    "cd src-tauri",
    "cargo fmt --check",
    "cargo test",
    "cargo clippy --all-targets \\",
    "  -- -W clippy::all",
  ]);
  const d = codigo(660, y, 520, [
    "pauta/",
    "├── src/            interface React",
    "│   ├── pages/      telas",
    "│   ├── components/ chat, notas, integrações",
    "│   ├── lib/        regras e formatação",
    "│   └── styles/     CSS e temas",
    "├── src-tauri/      backend Rust e Android",
    "├── scripts/        release local",
    "└── docs/readme/    este README",
  ]);
  y = Math.max(c, d) + 70;
}

titulo("RELEASE");
{
  y = para(
    220,
    y,
    840,
    "Toda build nova é uma release completa: os instaladores saem com a mesma versão e terminam em _FTC, como Pauta_2.9.0_amd64_FTC.deb. A versão segue SemVer: correção sobe o patch, funcionalidade sobe o minor e quebra de compatibilidade sobe o major.",
    { anchor: "middle" },
  );
  y += 50;
  const plats = [
    ["Linux", ".deb"],
    ["Windows", ".exe NSIS"],
    ["macOS", ".dmg universal"],
    ["Android", ".apk assinado"],
  ];
  plats.forEach(([n, f], i) => {
    const cx = 250 + i * 260;
    tx(cx, y, n.toUpperCase(), { size: 14, weight: 700, ls: 2.5, anchor: "middle" });
    tx(cx, y + 28, f, { family: BODY, size: 18, anchor: "middle" });
  });
  y += 80;
  y = para(
    220,
    y,
    840,
    "O caminho principal é o workflow Release do GitHub Actions, que gera as quatro plataformas e um pacote com os hashes SHA-256. Os instaladores são publicados na landing da Vercel. As credenciais do Google e a chave de assinatura do Android não ficam no repositório: vêm dos secrets do GitHub. O passo a passo está em RELEASE-GITHUB-VERCEL.md.",
    { anchor: "middle" },
  );
  y += 30;
}

titulo("DOWNLOAD");
{
  tx(640, y + 10, "pauta-download.vercel.app", { size: 26, weight: 700, anchor: "middle", underline: true });
  y += 70;
  tx(640, y, "AGENTS.md   ·   RELEASE-GITHUB-VERCEL.md   ·   design-system.md", { size: 12, weight: 600, ls: 2, fill: MUT, anchor: "middle" });
  y += 60;
  tx(640, y, "PROJETO NÃO OFICIAL · SEM VÍNCULO COM O CENTRO PAULA SOUZA · FEITO POR DANILO LOPES", { size: 11, weight: 600, ls: 2, anchor: "middle" });
  y += 70;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" width="${W}" height="${y}">
<rect width="${W}" height="${y}" fill="#FFFFFF"/>
${out.join("\n")}
</svg>
`;
writeFileSync(join(DIR, "readme.svg"), svg);
console.log(`readme.svg ${W}x${y}`);
