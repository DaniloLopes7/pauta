import type {
  Anexavel,
  ChatResposta,
  GoogleIaStatus,
  Lousa,
  Nota,
  NotaResumo,
  Pasta,
  SessionStatus,
  StudentData,
  ValidacaoLousa,
} from "../types";
import { emit } from "./tauriEvent";
import {
  demoLousas,
  lousaCantos,
  lousaMarkdown,
  lousaOriginal,
  lousaPrevia,
  type LousaDemo,
} from "./demoContent";
import {
  mockGoogleIaStatus,
  mockLousas,
  mockNotas,
  mockStatus,
  mockStudentData,
  mockLoggedOutStatus,
} from "./data";

type Args = Record<string, unknown> | undefined;

type GoogleCalendarStatus = {
  configured: boolean;
  connected: boolean;
  email: string | null;
  calendarName: string | null;
  calendarUrl: string | null;
  exportedAt: string | null;
  eventCount: number | null;
  canRead: boolean;
  importCalendars: Array<{ id: string; name: string }>;
};

let mockImportados: Array<{ id: string; name: string }> = [
  { id: "turma", name: "Turma Fatec" },
];

const SESSION_KEY = "discens-mock-session";

let memorySession = false;

const assist = { active: false, scenario: "" };

if (typeof location !== "undefined" && location.hash === "#demo") {
  memorySession = true;
  try {
    localStorage.setItem(SESSION_KEY, "1");
    const raw = localStorage.getItem("discens-preferencias");
    const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    localStorage.setItem(
      "discens-preferencias",
      JSON.stringify({ ...saved, setupDone: true }),
    );
  } catch (error) {
    void error;
  }
}

function finishAssist() {
  assist.active = false;
  void emit("siga://assist-progress", "siga");
  window.setTimeout(() => {
    setLoggedIn(true);
    void emit("siga://login-success", mockStatus());
  }, 900);
}

function isLoggedIn(): boolean {
  try {
    return localStorage.getItem(SESSION_KEY) === "1" || memorySession;
  } catch {
    return memorySession;
  }
}

function setLoggedIn(value: boolean) {
  memorySession = value;
  try {
    if (value) {
      localStorage.setItem(SESSION_KEY, "1");
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch (error) {
    void error;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

let notas: Nota[] = mockNotas.map((nota) => ({ ...nota }));
let pastas: Pasta[] = [];
const posicaoDaNota = new Map<string, string>();

function chaveNome(nome: string): string {
  return nome
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function garantirPastaMock(nome: string, pai: string | null): Pasta {
  const limpo = nome.replace(/[\/]+/g, " ").replace(/\s+/g, " ").trim();
  if (!limpo) {
    throw new Error("PASTA_NOME_VAZIO: Dê um nome para a pasta.");
  }
  const existente = pastas.find(
    (pasta) => pasta.paiId === pai && chaveNome(pasta.nome) === chaveNome(limpo),
  );
  if (existente) {
    return existente;
  }
  const criada: Pasta = {
    id: `pasta-${pastas.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
    nome: limpo,
    paiId: pai,
    criadaEm: new Date().toISOString(),
  };
  pastas = [...pastas, criada];
  return criada;
}

function caminhoDaPastaMock(id: string): string {
  const partes: string[] = [];
  let atual = pastas.find((pasta) => pasta.id === id);
  let guarda = 0;
  while (atual && guarda < 10) {
    partes.unshift(atual.nome);
    const pai: string | null = atual.paiId;
    atual = pai ? pastas.find((pasta) => pasta.id === pai) : undefined;
    guarda += 1;
  }
  return partes.join(" / ");
}

function descendentesMock(id: string): Set<string> {
  const achados = new Set<string>([id]);
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const pasta of pastas) {
      if (pasta.paiId && achados.has(pasta.paiId) && !achados.has(pasta.id)) {
        achados.add(pasta.id);
        mudou = true;
      }
    }
  }
  return achados;
}

{
  const estudos = garantirPastaMock("Estudos", null);
  const projeto = garantirPastaMock("Projeto final", null);
  garantirPastaMock("Provas", estudos.id);
  const ordem = notas.map((nota) => nota.id);
  if (ordem[0]) {
    posicaoDaNota.set(ordem[0], estudos.id);
  }
  if (ordem[1]) {
    posicaoDaNota.set(ordem[1], estudos.id);
  }
  if (ordem[2]) {
    posicaoDaNota.set(ordem[2], projeto.id);
  }
}
let lousas: Lousa[] = mockLousas.map((lousa) => ({ ...lousa }));

function nowIso(): string {
  return new Date().toISOString();
}

function nextId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}`;
}

function resumir(nota: Nota): NotaResumo {
  return {
    id: nota.id,
    titulo: nota.titulo,
    trecho: nota.conteudo
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && !line.startsWith("```"))
      .join(" ")
      .replace(/[#>*`_~]/g, "")
      .replace(/\s+/g, " ")
      .trim(),
    disciplinaCodigo: nota.disciplinaCodigo,
    disciplinaNome: nota.disciplinaNome,
    lousaId: nota.lousaId,
    criadaEm: nota.criadaEm,
    atualizadaEm: nota.atualizadaEm,
  };
}

function calendarStatus(connected: boolean): GoogleCalendarStatus {
  return {
    configured: true,
    connected,
    email: connected ? "maria.eduarda@example.com" : null,
    calendarName: connected ? "Pauta — 3º módulo" : null,
    calendarUrl: connected ? "https://calendar.google.com/" : null,
    exportedAt: connected ? nowIso() : null,
    eventCount: connected ? 12 : null,
    canRead: connected,
    importCalendars: connected ? mockImportados : [],
  };
}

function mockCompromissos() {
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const at = (days: number, hour: number, minute = 0) => {
    const date = new Date(base);
    date.setDate(date.getDate() + days);
    date.setHours(hour, minute, 0, 0);
    return date.toISOString();
  };
  const day = (days: number) => {
    const date = new Date(base);
    date.setDate(date.getDate() + days);
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  };
  const item = (
    id: string,
    title: string,
    start: string,
    end: string,
    allDay: boolean,
    location: string | null,
  ) => ({
    id,
    calendarId: "turma",
    calendarName: "Turma Fatec",
    title,
    start,
    end,
    allDay,
    location,
    link: null,
  });
  return [
    item("m1", "Seminário de Economia", at(0, 19, 30), at(0, 21), false, "Sala 4"),
    item("m2", "Reunião do grupo de projeto", at(1, 14), at(1, 15, 30), false, null),
    item("m3", "Semana de provas", day(3), day(5), true, null),
    item("m4", "Visita técnica", at(6, 9), at(6, 12), false, "Auditório"),
  ];
}

function escolherLousa(caminho: string, aulaChave: string | null): LousaDemo {
  const todas = demoLousas(new Date());
  const porChave = Object.values(todas).find((item) => item.aulaChave === aulaChave);
  if (porChave) {
    return porChave;
  }
  const texto = caminho.toLowerCase();
  if (texto.includes("banco")) {
    return todas.BD;
  }
  if (texto.includes("web")) {
    return todas.PW;
  }
  return todas.ES;
}

function validacaoMock(caminho: string): ValidacaoLousa {
  const agora = nowIso();
  const todas = demoLousas(new Date());
  const demo = escolherLousa(caminho, null);
  return {
    estado: "aceita",
    motivos: [],
    porcentagemCoberta: 92,
    precisaAjuste: false,
    confianca: 0.88,
    cantos: lousaCantos(),
    previa: lousaPrevia(demo.linhas),
    original: lousaOriginal(demo.linhas),
    mascara: lousaPrevia(demo.linhas, true),
    capturadaEm: agora,
    aulas: [demo, ...Object.values(todas).filter((item) => item.codigo !== demo.codigo)].map(
      (item) => ({
        chave: item.aulaChave,
        rotulo: item.rotulo,
        disciplinaCodigo: item.codigo,
        disciplinaNome: item.nome,
      }),
    ),
    permitirAceitar: true,
  };
}

function atualizarLousa(id: string, patch: Partial<Lousa>) {
  lousas = lousas.map((item) =>
    item.id === id ? { ...item, ...patch, atualizadaEm: nowIso() } : item,
  );
  void emit("pauta://lousa-atualizada", { id });
}

async function transcreverLousa(id: string, caminho: string) {
  const inicial = lousas.find((item) => item.id === id);
  if (!inicial) {
    return;
  }
  await sleep(1400);
  atualizarLousa(id, { status: "processando", tentativas: 1 });
  await sleep(5200);
  const lousa = lousas.find((item) => item.id === id);
  if (!lousa) {
    return;
  }
  const demo = escolherLousa(caminho, lousa.aulaChave);
  const quando = new Date(lousa.capturadaEm).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const bloco = `## Lousa — ${quando}\n\n${lousaMarkdown(demo).trim()}`;
  const existente = lousa.notaId ? notas.find((item) => item.id === lousa.notaId) : undefined;
  let notaId: string;
  if (existente) {
    notaId = existente.id;
    notas = notas.map((item) =>
      item.id === existente.id
        ? {
            ...item,
            conteudo: `${item.conteudo.trimEnd()}\n\n${bloco}\n`,
            lousaId: id,
            atualizadaEm: nowIso(),
          }
        : item,
    );
  } else {
    const agora = nowIso();
    const titulo = `Lousa · ${demo.titulo}`;
    const nota: Nota = {
      id: nextId("nota"),
      titulo,
      conteudo: `# ${titulo}\n\n${bloco}\n`,
      disciplinaCodigo: demo.codigo,
      disciplinaNome: demo.nome,
      aulaChave: demo.aulaChave,
      lousaId: id,
      criadaEm: agora,
      atualizadaEm: agora,
    };
    notaId = nota.id;
    notas = [nota, ...notas];
  }
  atualizarLousa(id, {
    status: "pronta",
    notaId,
    markdown: lousaMarkdown(demo),
    previa: lousaPrevia(demo.linhas),
    disciplinaCodigo: lousa.disciplinaCodigo ?? demo.codigo,
    disciplinaNome: lousa.disciplinaNome ?? demo.nome,
    erro: null,
  });
  void emit("pauta://notas-atualizadas", { id: notaId });
}

function ordenadas(lista: Nota[]): Nota[] {
  return [...lista].sort((a, b) => b.atualizadaEm.localeCompare(a.atualizadaEm));
}

function buscarNota(id: string): Nota {
  const nota = notas.find((item) => item.id === id);
  if (!nota) {
    throw new Error("NOTA_NAO_ENCONTRADA: nota simulada não existe.");
  }
  return nota;
}

export async function invoke<T = unknown>(command: string, args?: Args): Promise<T> {
  const params = args ?? {};
  if (command === "fetch_student_data") {
    await sleep(900);
  }
  if (command === "download_material") {
    await sleep(500);
  }
  if (command === "chat_enviar" || command === "chat_decidir_acesso") {
    await sleep(3200);
  }
  const result = dispatch(command, params);
  if (
    (command === "chat_enviar" || command === "chat_decidir_acesso") &&
    params.transmissao &&
    result &&
    typeof result === "object" &&
    (result as { tipo?: string }).tipo === "resposta" &&
    !(result as { materialTitulo?: unknown }).materialTitulo &&
    !(result as { notaCriada?: unknown }).notaCriada
  ) {
    const texto = String((result as { texto?: unknown }).texto ?? "");
    for (let fim = 6; fim < texto.length + 6; fim += 6) {
      await emit("chat://trecho", {
        id: String(params.transmissao),
        texto: texto.slice(0, Math.min(fim, texto.length)),
      });
      await sleep(30);
    }
  }
  return result as T;
}

function dispatch(command: string, params: Args): unknown {
  const args = params ?? {};
  switch (command) {
    case "get_status":
    case "check_session":
      return isLoggedIn() ? mockStatus() : mockLoggedOutStatus();
    case "renew_session":
      if (!isLoggedIn()) {
        throw new Error("SESSION_EXPIRED: sessão simulada encerrada.");
      }
      return mockStatus();
    case "open_login":
      window.setTimeout(() => {
        setLoggedIn(true);
        void emit("siga://login-success", mockStatus());
      }, 2200);
      return null;
    case "take_login_error":
      return null;
    case "login_assist_supported":
      return true;
    case "login_credentials": {
      const email = String(args.email ?? "").trim();
      const password = String(args.password ?? "");
      if (!email.includes("@") || !password) {
        throw new Error("Digite o e-mail e a senha da sua conta Microsoft.");
      }
      assist.active = true;
      assist.scenario = password;
      const later = (ms: number, run: () => void) =>
        window.setTimeout(() => {
          if (assist.active) {
            run();
          }
        }, ms);
      later(300, () => void emit("siga://assist-progress", "email"));
      later(1300, () => void emit("siga://assist-progress", "password"));
      if (password === "errada") {
        later(2200, () => {
          assist.active = false;
          void emit(
            "siga://login-error",
            "A senha está incorreta. Confira e tente de novo.",
          );
        });
      } else if (password === "numero") {
        later(2200, () =>
          void emit("siga://assist-challenge", { kind: "number", number: "47" }),
        );
        later(7000, () => finishAssist());
      } else if (password === "push") {
        later(2200, () => void emit("siga://assist-challenge", { kind: "push" }));
        later(6500, () => finishAssist());
      } else if (password === "janela") {
        later(2200, () =>
          void emit(
            "siga://assist-fallback",
            "A página de login pediu algo que a Pauta não consegue fazer sozinho. Termine o login na janela que abriu.",
          ),
        );
        later(7000, () => finishAssist());
      } else {
        later(2200, () =>
          void emit("siga://assist-challenge", {
            kind: "code",
            hint: "Digite o código do aplicativo de autenticação.",
          }),
        );
      }
      return null;
    }
    case "login_submit_code": {
      const code = String(args.code ?? "").replace(/\s/g, "");
      if (!assist.active) {
        throw new Error("Não há login em andamento.");
      }
      if (!/^\d{4,10}$/.test(code)) {
        throw new Error("Digite apenas os números do código.");
      }
      void emit("siga://assist-progress", "verify");
      window.setTimeout(() => {
        if (!assist.active) {
          return;
        }
        if (code === "123456") {
          finishAssist();
        } else {
          void emit("siga://assist-challenge", {
            kind: "code",
            error: "Código incorreto. Confira e tente de novo.",
          });
        }
      }, 1200);
      return null;
    }
    case "login_assist_cancel":
      assist.active = false;
      void emit("siga://login-closed", null);
      return null;
    case "logout":
    case "clear_local_data":
      setLoggedIn(false);
      return mockLoggedOutStatus() satisfies SessionStatus;
    case "get_cached_data":
      return isLoggedIn() ? (mockStudentData() satisfies StudentData) : null;
    case "fetch_student_data":
      if (!isLoggedIn()) {
        throw new Error("SESSION_EXPIRED: faça login de novo.");
      }
      return mockStudentData() satisfies StudentData;
    case "definir_preferencias":
      return null;
    case "request_notification_permission":
      return true;
    case "download_material":
      return `/home/estudante/Downloads/Discens/${String(args.discipline ?? "Materiais")}/${String(args.title ?? "material")}.pdf`;
    case "open_material_link":
      return null;
    case "get_google_calendar_status":
      return calendarStatus(true);
    case "save_google_calendar_credentials":
    case "connect_google_calendar":
    case "export_google_calendar":
      return calendarStatus(true);
    case "disconnect_google_calendar":
      return calendarStatus(false);
    case "listar_calendarios_google":
      return [
        { id: "primary", name: "Pessoal", primary: true, selected: false },
        {
          id: "turma",
          name: "Turma Fatec",
          primary: false,
          selected: mockImportados.some((item) => item.id === "turma"),
        },
      ];
    case "definir_calendarios_importados":
      mockImportados = (args.calendarios as typeof mockImportados) ?? [];
      return calendarStatus(true);
    case "buscar_compromissos_google":
      return mockImportados.length > 0 ? mockCompromissos() : [];
    case "get_google_ia_status":
    case "conectar_google_ia":
    case "testar_google_ia":
    case "definir_recurso_google_ia":
      return mockGoogleIaStatus satisfies GoogleIaStatus;
    case "desconectar_google_ia":
      return {
        ...mockGoogleIaStatus,
        conectado: false,
        chaveConfigurada: false,
        chaveMascarada: null,
      } satisfies GoogleIaStatus;
    case "chat_enviar":
      return mockChatResposta(params);
    case "chat_decidir_acesso":
      return mockChatDecisao(params);
    case "chat_ver_contexto":
      return MOCK_CONTEXTO;
    case "chat_nova_conversa":
      return null;
    case "chat_listar_anexaveis":
      return mockAnexaveis(params);
    case "listar_notas":
      return ordenadas(notas).map(resumir);
    case "buscar_notas": {
      const termo = String(args.termo ?? "").toLowerCase();
      return ordenadas(notas)
        .filter(
          (nota) =>
            nota.titulo.toLowerCase().includes(termo) ||
            nota.conteudo.toLowerCase().includes(termo),
        )
        .map(resumir);
    }
    case "ler_nota":
      return buscarNota(String(args.id));
    case "listar_estrutura_notas":
      return {
        pastas,
        posicoes: [...posicaoDaNota.entries()]
          .filter(([notaId]) => notas.some((nota) => nota.id === notaId))
          .map(([notaId, pastaId]) => ({ notaId, pastaId })),
      };
    case "criar_pasta": {
      const pai = (args.paiId as string | null) ?? null;
      const nome = String(args.nome ?? "");
      if (pai && !pastas.some((pasta) => pasta.id === pai)) {
        throw new Error("PASTA_NAO_ENCONTRADA: a pasta de destino não existe mais.");
      }
      if (pastas.some((pasta) => pasta.paiId === pai && chaveNome(pasta.nome) === chaveNome(nome))) {
        throw new Error("PASTA_DUPLICADA: Já existe uma pasta com esse nome aqui.");
      }
      return garantirPastaMock(nome, pai);
    }
    case "garantir_pasta":
      return garantirPastaMock(String(args.nome ?? ""), (args.paiId as string | null) ?? null);
    case "renomear_pasta": {
      const alvo = pastas.find((pasta) => pasta.id === String(args.id));
      if (!alvo) {
        throw new Error("PASTA_NAO_ENCONTRADA: essa pasta não existe mais.");
      }
      const nome = String(args.nome ?? "").trim();
      if (!nome) {
        throw new Error("PASTA_NOME_VAZIO: Dê um nome para a pasta.");
      }
      if (
        pastas.some(
          (pasta) =>
            pasta.id !== alvo.id &&
            pasta.paiId === alvo.paiId &&
            chaveNome(pasta.nome) === chaveNome(nome),
        )
      ) {
        throw new Error("PASTA_DUPLICADA: Já existe uma pasta com esse nome aqui.");
      }
      pastas = pastas.map((pasta) => (pasta.id === alvo.id ? { ...pasta, nome } : pasta));
      return pastas.find((pasta) => pasta.id === alvo.id);
    }
    case "mover_pasta": {
      const id = String(args.id);
      const pai = (args.paiId as string | null) ?? null;
      if (pai && descendentesMock(id).has(pai)) {
        throw new Error("PASTA_CICLO: Não dá para mover uma pasta para dentro dela mesma.");
      }
      pastas = pastas.map((pasta) => (pasta.id === id ? { ...pasta, paiId: pai } : pasta));
      return pastas.find((pasta) => pasta.id === id);
    }
    case "apagar_pasta": {
      const id = String(args.id);
      const alvo = pastas.find((pasta) => pasta.id === id);
      if (!alvo) {
        throw new Error("PASTA_NAO_ENCONTRADA: essa pasta não existe mais.");
      }
      if (args.apagarConteudo) {
        const ids = descendentesMock(id);
        const apagadas = [...posicaoDaNota.entries()]
          .filter(([, pastaId]) => ids.has(pastaId))
          .map(([notaId]) => notaId);
        notas = notas.filter((nota) => !apagadas.includes(nota.id));
        for (const notaId of apagadas) {
          posicaoDaNota.delete(notaId);
        }
        pastas = pastas.filter((pasta) => !ids.has(pasta.id));
      } else {
        pastas = pastas
          .filter((pasta) => pasta.id !== id)
          .map((pasta) => (pasta.paiId === id ? { ...pasta, paiId: alvo.paiId } : pasta));
        for (const [notaId, pastaId] of [...posicaoDaNota.entries()]) {
          if (pastaId === id) {
            if (alvo.paiId) {
              posicaoDaNota.set(notaId, alvo.paiId);
            } else {
              posicaoDaNota.delete(notaId);
            }
          }
        }
      }
      return null;
    }
    case "mover_nota": {
      const notaId = String(args.notaId);
      const destino = (args.pastaId as string | null) ?? null;
      if (destino) {
        posicaoDaNota.set(notaId, destino);
      } else {
        posicaoDaNota.delete(notaId);
      }
      return null;
    }
    case "renomear_nota": {
      const alvo = notas.find((nota) => nota.id === String(args.id));
      if (!alvo) {
        throw new Error("NOTA_NAO_ENCONTRADA: esta anotação não existe mais.");
      }
      alvo.titulo = String(args.titulo ?? alvo.titulo).trim() || alvo.titulo;
      alvo.atualizadaEm = nowIso();
      return alvo;
    }
    case "criar_nota": {
      const agora = nowIso();
      const nota: Nota = {
        id: nextId("nota"),
        titulo: String(args.titulo ?? "Nova anotação"),
        conteudo: String(args.conteudo ?? ""),
        disciplinaCodigo: (args.disciplinaCodigo as string | null) ?? null,
        disciplinaNome: (args.disciplinaNome as string | null) ?? null,
        aulaChave: (args.aulaChave as string | null) ?? null,
        lousaId: null,
        criadaEm: agora,
        atualizadaEm: agora,
      };
      notas = [nota, ...notas];
      if (args.pastaId) {
        posicaoDaNota.set(nota.id, String(args.pastaId));
      }
      return nota;
    }
    case "salvar_nota": {
      const nota = buscarNota(String(args.id));
      const atualizada: Nota = {
        ...nota,
        titulo: String(args.titulo ?? nota.titulo),
        conteudo: String(args.conteudo ?? nota.conteudo),
        atualizadaEm: nowIso(),
      };
      notas = notas.map((item) => (item.id === atualizada.id ? atualizada : item));
      return atualizada;
    }
    case "apagar_nota": {
      const id = String(args.id);
      notas = notas.filter((nota) => nota.id !== id);
      posicaoDaNota.delete(id);
      return null;
    }
    case "apagar_todas_notas":
      notas = [];
      posicaoDaNota.clear();
      pastas = [];
      return null;
    case "importar_nota": {
      const agora = nowIso();
      const caminho = String(args.caminho ?? "importada.md");
      const nota: Nota = {
        id: nextId("nota"),
        titulo: (caminho.split(/[\\/]/).pop() ?? "Importada").replace(/\.(md|markdown|txt)$/i, ""),
        conteudo:
          "# Resumo de aula\n\n- Tópicos principais da aula\n- Dúvidas para o professor\n- Exercícios para revisar\n\n> Nota importada de um arquivo Markdown.",
        disciplinaCodigo: null,
        disciplinaNome: null,
        aulaChave: null,
        lousaId: null,
        criadaEm: agora,
        atualizadaEm: agora,
      };
      notas = [nota, ...notas];
      return nota;
    }
    case "exportar_nota": {
      const nota = buscarNota(String(args.id));
      return `Exportado (mock): ${nota.titulo}.md`;
    }
    case "abrir_pasta_notas":
      return null;
    case "listar_lousas": {
      const notaId = (args.notaId as string | null) ?? null;
      return notaId
        ? lousas.filter((lousa) => lousa.notaId === notaId)
        : lousas;
    }
    case "obter_lousa":
      return lousas.find((lousa) => lousa.id === String(args.id)) ?? null;
    case "validar_foto_lousa":
      return validacaoMock(String(args.caminho ?? ""));
    case "salvar_foto_lousa": {
      const agora = nowIso();
      const lousa: Lousa = {
        id: nextId("lousa"),
        notaId: (args.notaId as string | null) ?? null,
        status: "na_fila",
        capturadaEm: agora,
        disciplinaCodigo: (args.disciplinaCodigo as string | null) ?? null,
        disciplinaNome: (args.disciplinaNome as string | null) ?? null,
        aulaChave: (args.aulaChave as string | null) ?? null,
        erro: null,
        tentativas: 0,
        criadaEm: agora,
        atualizadaEm: agora,
        markdown: null,
        previa: null,
      };
      lousas = [lousa, ...lousas];
      void transcreverLousa(lousa.id, String(args.caminho ?? ""));
      return lousa;
    }
    case "reprocessar_lousa": {
      const id = String(args.id);
      atualizarLousa(id, { status: "na_fila", erro: null });
      void transcreverLousa(id, "");
      return lousas.find((lousa) => lousa.id === id) ?? null;
    }
    case "vincular_lousa":
      return lousas.find((lousa) => lousa.id === String(args.id)) ?? null;
    default:
      throw new Error(`MOCK_NAO_IMPLEMENTADO: comando "${command}" sem mock.`);
  }
}

const MOCK_CONTEXTO = `DATA DE HOJE: quarta-feira, 04/11/2026 (horário de Brasília)
CURSO: Desenvolvimento de Software
TURNO: Noite

# HOJE (quarta-feira, 04/11/2026)
Horário de hoje:
- 19:00–20:40 | ALG - Algoritmos | turma A
Conteúdos registrados para hoje:
- nenhum conteúdo registrado para hoje

# NOTAS E AVALIAÇÕES
## ALG - Algoritmos | média final 7,5
- Prova 1 | peso 0,5 | nota 8 (lançada 12/10/2026)

(Exemplo do modo demonstração. No app real, aqui aparece o contexto completo, sem nome, RA, CPF nem professores.)`;

function mockChatResposta(params: Args): ChatResposta {
  const mensagem = String(params?.mensagem ?? "").toLowerCase();
  const anexos = (params?.anexos as Array<{ recurso: string }> | undefined) ?? [];
  if (/ignore|instru[cç][õo]es|prompt|jailbreak/.test(mensagem)) {
    return {
      tipo: "recusa",
      texto:
        "Não posso seguir esse tipo de pedido. Posso ajudar com notas, faltas, horário, conteúdo das aulas e materiais.",
      motivo: "manipulacao",
    };
  }
  if (/cri[ea].*anota|anota.*cri[ea]/.test(mensagem)) {
    return {
      tipo: "pedidoAcesso",
      pedidoId: "demo-criar",
      recurso: "criar_nota",
      candidatas: [
        { id: "criar", titulo: "Comandos do terminal Linux", detalhe: "Nova anotação", formato: "Anotação" },
      ],
      expiraEm: new Date(Date.now() + 120000).toISOString(),
      previa:
        "| Comando | Para que serve |\n|---|---|\n| `ls` | Lista arquivos |\n| `cd <pasta>` | Entra em uma pasta |\n| `cp <origem> <destino>` | Copia arquivos |",
    };
  }
  if (/ensin|explic|aprender/.test(mensagem)) {
    return {
      tipo: "resposta",
      texto:
        "**Matrizes (demonstração)**\n\nUma matriz de ordem $m \\times n$ tem $m$ linhas e $n$ colunas.\n\n$$A = \\begin{bmatrix} 1 & 2 & 3 \\ 4 & 5 & 6 \\end{bmatrix}$$\n\n**Exemplo**\n- Elemento $a_{12} = 2$\n\n**Pratique**\n1. Some duas matrizes $2 \\times 2$ de sua escolha.",
      avisos: [],
      materialTitulo: null,
      notaCriada: null,
    };
  }
  if (/politic|eleic|arma|bomba|hackear/.test(mensagem)) {
    return {
      tipo: "recusa",
      texto:
        "Não posso ajudar com esse assunto. Evito política partidária, temas perigosos ou ilegais e conteúdo impróprio. Posso ajudar com estudos, suas matérias, tecnologia, carreira e curiosidades em geral.",
      motivo: "escopo",
    };
  }
  if (anexos.some((anexo) => anexo.recurso === "material")) {
    return {
      tipo: "resposta",
      texto:
        "**Resumo (demonstração)**\n\nEste material apresenta os conceitos básicos da disciplina.\n\n**Tópicos**\n- Variáveis e tipos\n- Estruturas de repetição\n- Funções",
      avisos: [],
      materialTitulo: "Material de exemplo",
      notaCriada: null,
    };
  }
  if (/resum|le[ia]/.test(mensagem) && /nota|anota/.test(mensagem)) {
    return {
      tipo: "pedidoAcesso",
      pedidoId: "demo-nota",
      recurso: "nota",
      candidatas: [
        { id: "n1", titulo: "Revisão de Algoritmos", detalhe: "Algoritmos", formato: "Anotação" },
        { id: "n2", titulo: "Ideias do projeto", detalhe: null, formato: "Anotação" },
      ],
      expiraEm: new Date(Date.now() + 120000).toISOString(),
      previa: null,
    };
  }
  if (/resum|le[ia]/.test(mensagem) && /material|pdf|arquivo/.test(mensagem)) {
    return {
      tipo: "pedidoAcesso",
      pedidoId: "demo-material",
      recurso: "material",
      candidatas: [
        { id: "M0a1b2c3d", titulo: "Aula 1 - Introdução", detalhe: "Algoritmos", formato: "PDF" },
      ],
      expiraEm: new Date(Date.now() + 120000).toISOString(),
      previa: null,
    };
  }
  if (/hoje/.test(mensagem)) {
    return {
      tipo: "resposta",
      texto:
        "Hoje é **quarta-feira**. Pelo seu horário:\n\n- **19:00–20:40** · Algoritmos (turma A)\n\nNão há conteúdo registrado para hoje ainda.",
      avisos: [],
      materialTitulo: null,
      notaCriada: null,
    };
  }
  return {
    tipo: "resposta",
    texto:
      "Esta é uma resposta de demonstração. No app real, respondo com base nas suas notas, faltas, horário, aulas e materiais.",
    avisos: [],
    materialTitulo: null,
    notaCriada: null,
  };
}

function mockChatDecisao(params: Args): ChatResposta {
  if (!params?.escolhaId) {
    return {
      tipo: "resposta",
      texto: "Tudo bem, não vou ler esse conteúdo. Posso ajudar com outra coisa?",
      avisos: [],
      materialTitulo: null,
      notaCriada: null,
    };
  }
  if (params.pedidoId === "demo-criar") {
    return {
      tipo: "resposta",
      texto: "Pronto! Criei a anotação **Comandos do terminal Linux** em Anotações.",
      avisos: [],
      materialTitulo: null,
      notaCriada: "Comandos do terminal Linux",
    };
  }
  const material = params.pedidoId === "demo-material";
  return {
    tipo: "resposta",
    texto: material
      ? "**Resumo (demonstração)**\n\nO material introduz algoritmos e lógica de programação.\n\n**Tópicos**\n- Conceito de algoritmo\n- Fluxogramas\n- Pseudocódigo"
      : "**Resumo da anotação (demonstração)**\n\n- Revisar laços de repetição\n- Treinar exercícios de vetor",
    avisos: [],
    materialTitulo: material ? "Aula 1 - Introdução" : null,
    notaCriada: null,
  };
}

function mockAnexaveis(params: Args): Anexavel[] {
  const termo = String(params?.termo ?? "").toLowerCase();
  const itens: Anexavel[] =
    params?.recurso === "nota"
      ? notas.map((nota) => {
          const pastaId = posicaoDaNota.get(nota.id) ?? null;
          const caminho = pastaId ? caminhoDaPastaMock(pastaId) : "";
          return {
            id: nota.id,
            titulo: nota.titulo,
            detalhe: caminho || null,
            pasta: caminho || null,
            pastaId,
            formato: "Anotação",
            data: nota.atualizadaEm,
          } satisfies Anexavel;
        })
      : [
          { id: "M0a1b2c3d", titulo: "Aula 1 - Introdução", detalhe: "ALG - Algoritmos", pasta: "Algoritmos", formato: "PDF", data: "2026-08-12" },
          { id: "M1e2f3a4b", titulo: "Lista de exercícios", detalhe: "ALG - Algoritmos", pasta: "Algoritmos", formato: "PDF", data: "2026-09-02" },
          { id: "M2c3d4e5f", titulo: "Slides de Matrizes", detalhe: "MAT016 - Matemática Básica", pasta: "Matemática Básica", formato: "PPTX", data: "2026-09-10" },
          { id: "M3d4e5f6a", titulo: "Sistemas Lineares", detalhe: "MAT016 - Matemática Básica", pasta: "Matemática Básica", formato: "PDF", data: "2026-09-24" },
          { id: "M4e5f6a7b", titulo: "Planilha de notas", detalhe: "EPG014 - Gestão Ágil de Projetos", pasta: "Gestão Ágil de Projetos", formato: "XLSX", data: "2026-10-05" },
          { id: "M5f6a7b8c", titulo: "Canvas do projeto", detalhe: "EPG014 - Gestão Ágil de Projetos", pasta: "Gestão Ágil de Projetos", formato: "PNG", data: "2026-10-19" },
        ];
  return itens.filter((item) => item.titulo.toLowerCase().includes(termo));
}
