import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/space-grotesk/latin-500.css";
import "@fontsource/space-grotesk/latin-600.css";
import "@fontsource/space-grotesk/latin-700.css";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

const Agentation = import.meta.env.DEV
  ? React.lazy(() =>
      import("agentation").then((modulo) => ({ default: modulo.Agentation })),
    )
  : null;

const ehAndroid =
  /Android/i.test(navigator.userAgent) ||
  (location.hostname === "tauri.localhost" && !/^Win/i.test(navigator.platform));

if (ehAndroid) {
  document.documentElement.dataset.platform = "android";
  let alturaCheia = window.innerHeight;
  const medirTeclado = () => {
    const ativo = document.activeElement;
    const digitando =
      ativo instanceof HTMLTextAreaElement ||
      ativo instanceof HTMLInputElement ||
      (ativo instanceof HTMLElement && ativo.isContentEditable);
    if (!digitando) {
      alturaCheia = Math.max(alturaCheia, window.innerHeight);
    }
    const aberto = digitando && window.innerHeight < alturaCheia * 0.8;
    document.documentElement.toggleAttribute("data-teclado", aberto);
  };
  window.addEventListener("resize", medirTeclado);
  window.addEventListener("orientationchange", () => {
    alturaCheia = 0;
    window.setTimeout(medirTeclado, 300);
  });
  document.addEventListener("focusout", () => window.setTimeout(medirTeclado, 100));
}

document.addEventListener("contextmenu", (evento) => {
  const alvo = evento.target;
  const editavel =
    alvo instanceof HTMLInputElement ||
    alvo instanceof HTMLTextAreaElement ||
    (alvo instanceof HTMLElement && alvo.isContentEditable);
  const selecao = window.getSelection()?.toString().trim();
  if (!editavel && !selecao) {
    evento.preventDefault();
  }
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
    {Agentation ? (
      <React.Suspense fallback={null}>
        <Agentation endpoint="http://localhost:4747" />
      </React.Suspense>
    ) : null}
  </React.StrictMode>,
);
