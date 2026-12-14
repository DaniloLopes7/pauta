import { useEffect, useState } from "react";

const PALAVRAS = [
  "Matutando",
  "Pensando",
  "Calculando",
  "Cogitando",
  "Alinhando",
  "Imaginando",
  "Ponderando",
  "Refletindo",
  "Analisando",
  "Organizando",
  "Conectando",
  "Revisando",
  "Rascunhando",
  "Destrinchando",
  "Decifrando",
  "Esboçando",
  "Consultando",
  "Folheando",
  "Garimpando",
  "Costurando",
  "Destilando",
  "Mastigando",
  "Elaborando",
  "Deduzindo",
  "Investigando",
  "Arquitetando",
  "Lapidando",
  "Peneirando",
  "Tecendo",
  "Destilando ideias",
  "Juntando as peças",
  "Ligando os pontos",
];

function sortear(anterior?: string): string {
  let escolhida = PALAVRAS[Math.floor(Math.random() * PALAVRAS.length)] ?? "Pensando";
  while (escolhida === anterior) {
    escolhida = PALAVRAS[Math.floor(Math.random() * PALAVRAS.length)] ?? "Pensando";
  }
  return escolhida;
}

type Glifo = { quadros: string[]; fps: number };

const GLIFOS: Glifo[] = [
  { quadros: [..."⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"], fps: 12 },
  { quadros: [..."⣾⣽⣻⢿⡿⣟⣯⣷"], fps: 10 },
  { quadros: [..."⠁⠂⠄⡀⢀⠠⠐⠈"], fps: 10 },
  { quadros: [..."┤┘┴└├┌┬┐"], fps: 8 },
  { quadros: [..."·•●•"], fps: 6 },
  { quadros: [..."▁▂▃▄▅▆▇█▇▆▅▄▃▂"], fps: 14 },
  { quadros: [..."▖▘▝▗"], fps: 6 },
  { quadros: [..."░▒▓█▓▒"], fps: 8 },
  { quadros: [..."◐◓◑◒"], fps: 6 },
  { quadros: [..."◴◷◶◵"], fps: 6 },
  { quadros: [..."◜◠◝◞◡◟"], fps: 9 },
  { quadros: [..."▏▎▍▌▋▊▉█▉▊▋▌▍▎"], fps: 14 },
  { quadros: [..."⣀⣄⣤⣦⣶⣷⣿⣷⣶⣦⣤⣄"], fps: 12 },
  { quadros: [..."⢄⢂⢁⡁⡈⡐⡠"], fps: 10 },
  { quadros: [..."✶✸✹✺✹✸"], fps: 8 },
  { quadros: [..."◇◈◆◈"], fps: 5 },
  { quadros: [..."☰☱☳☷☶☴"], fps: 7 },
  { quadros: [..."◢◣◤◥"], fps: 8 },
  { quadros: [..."⌜⌝⌟⌞"], fps: 6 },
  { quadros: [..."▌▀▐▄"], fps: 8 },
  { quadros: ["●∙∙", "∙●∙", "∙∙●", "∙●∙"], fps: 6 },
  { quadros: ["▰▱▱▱", "▰▰▱▱", "▰▰▰▱", "▰▰▰▰", "▱▰▰▰", "▱▱▰▰", "▱▱▱▰", "▱▱▱▱"], fps: 8 },
  { quadros: [..."⠁⠃⠇⡇⣇⣧⣷⣿⣾⣼⣸⢸⠸⠘⠈"], fps: 12 },
  { quadros: [..."⊙⊚⊛⊚"], fps: 5 },
];

const RITMO = 0.65;

let glifoAtual = Math.floor(Math.random() * GLIFOS.length);

export function sortearGlifoDaMensagem(): void {
  let proximo = glifoAtual;
  while (proximo === glifoAtual) {
    proximo = Math.floor(Math.random() * GLIFOS.length);
  }
  glifoAtual = proximo;
}

export function MarcaViva() {
  const [indice] = useState(() => glifoAtual);
  const [quadro, setQuadro] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const { quadros, fps } = GLIFOS[indice];
    const passo = window.setInterval(
      () => setQuadro((atual) => (atual + 1) % quadros.length),
      1000 / (fps * RITMO),
    );
    return () => window.clearInterval(passo);
  }, [indice]);

  const { quadros } = GLIFOS[indice];
  return (
    <span className="d-pensa-marca" aria-hidden="true">
      <span className="d-glifo">{quadros[quadro % quadros.length]}</span>
    </span>
  );
}

type PensandoProps = {
  semMarca?: boolean;
};

export function Pensando({ semMarca }: PensandoProps) {
  const [palavra, setPalavra] = useState(() => sortear());
  const [saindo, setSaindo] = useState(false);

  useEffect(() => {
    let troca = 0;
    const ciclo = window.setInterval(() => {
      setSaindo(true);
      troca = window.setTimeout(() => {
        setPalavra((atual) => sortear(atual));
        setSaindo(false);
      }, 320);
    }, 2800);
    return () => {
      window.clearInterval(ciclo);
      window.clearTimeout(troca);
    };
  }, []);

  return (
    <span className="d-pensa">
      {semMarca ? null : <MarcaViva />}
      <span
        className={`d-pensa-txt${saindo ? " d-saindo" : ""}`}
        key={palavra}
        aria-hidden="true"
      >
        {palavra}
      </span>
      <span className="d-sr" role="status">
        A IA está respondendo
      </span>
    </span>
  );
}
