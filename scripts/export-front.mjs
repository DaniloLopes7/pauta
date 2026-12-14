import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { JSDOM } from "jsdom";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, "..");
const outDir = path.join(projectRoot, "front-export");
const screensDir = path.join(outDir, "screens");

process.env.VITE_PAUTA_MOCK = "1";

const SCREENS = [
  { id: "inicio", label: "Início" },
  { id: "agenda", label: "Agenda" },
  { id: "faltas", label: "Faltas" },
  { id: "materiais", label: "Materiais" },
  { id: "notas", label: "Notas" },
  { id: "anotacoes", label: "Anotações" },
  { id: "integracoes", label: "Integrações" },
];

const dom = new JSDOM(
  "<!doctype html><html><head></head><body><div id=\"root\"></div></body></html>",
  { url: "http://localhost/", pretendToBeVisual: true },
);
const { window } = dom;

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
}

setGlobal("window", window);
setGlobal("document", window.document);
setGlobal("navigator", window.navigator);
setGlobal("HTMLElement", window.HTMLElement);
setGlobal("HTMLButtonElement", window.HTMLButtonElement);
setGlobal("Element", window.Element);
setGlobal("Node", window.Node);
setGlobal("Event", window.Event);
setGlobal("MouseEvent", window.MouseEvent);
setGlobal("localStorage", window.localStorage);
setGlobal("getComputedStyle", window.getComputedStyle.bind(window));
setGlobal("requestAnimationFrame", (callback) =>
  window.setTimeout(() => callback(Date.now()), 16),
);
setGlobal("cancelAnimationFrame", (id) => window.clearTimeout(id));
setGlobal("IS_REACT_ACT_ENVIRONMENT", true);

window.matchMedia = () => ({
  matches: false,
  media: "",
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent() {
    return false;
  },
});
window.confirm = () => false;
window.alert = () => {};
window.scrollTo = () => {};

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function waitFor(check, timeout = 8000, interval = 50) {
  const start = Date.now();
  for (;;) {
    const value = check();
    if (value) {
      return value;
    }
    if (Date.now() - start > timeout) {
      throw new Error("Tempo esgotado esperando o DOM renderizar.");
    }
    await sleep(interval);
  }
}

function rewriteAssets(html) {
  return html
    .replaceAll('src="/src/assets/pauta/', 'src="../assets/pauta/')
    .replaceAll("src='/src/assets/pauta/", "src='../assets/pauta/");
}

function documentHtml(title, bodyHtml) {
  const htmlStyle = document.documentElement.getAttribute("style") ?? "";
  const theme = document.documentElement.dataset.theme ?? "claro";
  return `<!doctype html>
<html lang="pt-BR" data-theme="${theme}" style="${htmlStyle}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Discens — ${title}</title>
  <link rel="stylesheet" href="../fonts.css">
  <link rel="stylesheet" href="../styles.css">
</head>
<body>
${rewriteAssets(bodyHtml)}
</body>
</html>
`;
}

function copyAssets() {
  fs.mkdirSync(screensDir, { recursive: true });

  fs.copyFileSync(
    path.join(projectRoot, "src", "App.css"),
    path.join(outDir, "styles.css"),
  );

  const fontDir = path.join(
    projectRoot,
    "node_modules",
    "@fontsource",
    "inter",
    "files",
  );
  const faces = [400, 500, 600]
    .map((weight) => {
      const data = fs
        .readFileSync(path.join(fontDir, `inter-latin-${weight}-normal.woff2`))
        .toString("base64");
      return `@font-face {
  font-family: 'Inter';
  font-style: normal;
  font-display: swap;
  font-weight: ${weight};
  src: url(data:font/woff2;base64,${data}) format('woff2');
}`;
    })
    .join("\n\n");
  fs.writeFileSync(path.join(outDir, "fonts.css"), `${faces}\n`);
}

function writeIndexPage() {
  const links = SCREENS.map(
    (screen) =>
      `      <li><a href="screens/${screen.id}.html">${screen.label}</a></li>`,
  ).join("\n");
  const html = `<!doctype html>
<html lang="pt-BR" data-theme="claro">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Discens — Front exportado</title>
  <style>
    body { font-family: Inter, system-ui, sans-serif; margin: 0; padding: 48px; background: #FAF7F2; color: #2B2621; }
    h1 { font-size: 24px; margin: 0 0 8px; }
    p { color: #6F645A; margin: 0 0 24px; }
    ul { list-style: none; padding: 0; display: grid; gap: 8px; max-width: 320px; }
    a { display: block; padding: 12px 16px; background: #fff; border: 1px solid #E8DFD3; border-radius: 12px; color: #2B2621; text-decoration: none; }
    a:hover { border-color: #8F6A43; }
  </style>
</head>
<body>
  <h1>Discens — front exportado</h1>
  <p>HTML estático de cada tela + CSS. Sem JavaScript.</p>
  <ul>
${links}
      <li><a href="screens/login.html">Login</a></li>
  </ul>
</body>
</html>
`;
  fs.writeFileSync(path.join(outDir, "index.html"), html);
}

async function main() {
  fs.rmSync(outDir, { recursive: true, force: true });
  copyAssets();
  writeIndexPage();

  const vite = await createServer({
    configFile: path.join(projectRoot, "vite.config.ts"),
    root: projectRoot,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "error",
  });

  try {
    const React = await import("react");
    const { act } = React;
    const { createRoot } = await import("react-dom/client");
    const appModule = await vite.ssrLoadModule("/src/App.tsx");
    const loginModule = await vite.ssrLoadModule("/src/pages/Login.tsx");
    const App = appModule.default;
    const Login = loginModule.Login;

    window.localStorage.setItem("meu-siga-theme", "claro");

    const container = document.getElementById("root");
    const root = createRoot(container);

    await act(async () => {
      root.render(React.createElement(App));
    });

    await waitFor(() => document.querySelector(".sidebar-nav"));

    for (const screen of SCREENS) {
      const button = [...document.querySelectorAll(".sidebar-nav")].find(
        (element) => element.textContent?.trim().includes(screen.label),
      );
      if (!button) {
        throw new Error(`Botão de navegação não encontrado: ${screen.label}`);
      }
      await act(async () => {
        button.dispatchEvent(
          new window.MouseEvent("click", { bubbles: true, cancelable: true }),
        );
        await sleep(screen.id === "integracoes" || screen.id === "anotacoes" ? 600 : 250);
      });
      const body = container.innerHTML;
      fs.writeFileSync(
        path.join(screensDir, `${screen.id}.html`),
        documentHtml(screen.label, body),
      );
      console.log(`ok: screens/${screen.id}.html`);
    }

    await act(async () => {
      root.unmount();
    });

    const loginRoot = createRoot(container);
    await act(async () => {
      loginRoot.render(
        React.createElement(Login, {
          onLogin: () => {},
          busy: null,
          notice: null,
          theme: "claro",
        }),
      );
    });
    await sleep(150);
    fs.writeFileSync(
      path.join(screensDir, "login.html"),
      documentHtml("Login", container.innerHTML),
    );
    console.log("ok: screens/login.html");

    await act(async () => {
      loginRoot.unmount();
    });
  } finally {
    await vite.close();
  }
}

main()
  .then(() => {
    console.log(`\nExportado em: ${outDir}`);
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
