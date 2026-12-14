export type ProbeResult = {
  status: number;
  finalUrl: string;
  title: string | null;
  bytes: number;
  looksAuthenticated: boolean;
  message: string;
};

export type SessionStatus = {
  loggedIn: boolean;
  cookieCount: number;
  probe: ProbeResult | null;
};

export type LabelValue = {
  label: string;
  value: string;
};

export type StudentProfile = {
  name: string | null;
  ra: string | null;
  status: string | null;
  course: string | null;
  shift: string | null;
  unit: string | null;
  indexes: LabelValue[];
};

export type Assessment = {
  title: string | null;
  suffix: string | null;
  weight: string | null;
  expectedAt: string | null;
  examAt: string | null;
  publishedAt: string | null;
  grade: number | null;
  gradeAt: string | null;
};

export type DisciplineGrades = {
  code: string | null;
  name: string | null;
  professor: string | null;
  finalGrade: number | null;
  assessments: Assessment[];
};

export type DisciplineAbsences = {
  code: string | null;
  name: string | null;
  professor: string | null;
  classes: number;
  classesGiven: number;
  absences: number;
  presences: number;
  presenceRate: number | null;
  totalWorkload?: number;
};

export type ScheduleSlot = {
  day: string | null;
  start: string | null;
  end: string | null;
  code: string | null;
  name: string | null;
  professor: string | null;
  classLetter: string | null;
  unit: string | null;
};

export type HistoryEntry = {
  code: string | null;
  name: string | null;
  finalGrade: number | null;
  frequency: number | null;
  absences: number | null;
  approved: boolean | null;
  observation: string | null;
};

export type Material = {
  id: string | null;
  title: string | null;
  description: string | null;
  kind: string | null;
  url: string | null;
  downloadRef: string | null;
  fileName: string | null;
  publishedAt: string | null;
  disciplineCode: string | null;
  disciplineName: string | null;
};

export type LessonContent = {
  id: string | null;
  disciplineCode: string | null;
  disciplineName: string | null;
  title: string | null;
  description: string | null;
  summary: string | null;
  objective: string | null;
  forAbsent: string | null;
  date: string | null;
  realizedAt: string | null;
  classCount: number;
  absences: number;
};

export type StudentData = {
  fetchedAt: string;
  profile: StudentProfile | null;
  grades: DisciplineGrades[];
  absences: DisciplineAbsences[];
  schedule: ScheduleSlot[];
  history: HistoryEntry[];
  materials: Material[];
  lessons: LessonContent[];
  errors: string[];
};

export type NotaResumo = {
  id: string;
  titulo: string;
  trecho: string;
  disciplinaCodigo: string | null;
  disciplinaNome: string | null;
  lousaId: string | null;
  criadaEm: string;
  atualizadaEm: string;
};

export type Nota = {
  id: string;
  titulo: string;
  conteudo: string;
  disciplinaCodigo: string | null;
  disciplinaNome: string | null;
  aulaChave: string | null;
  lousaId: string | null;
  criadaEm: string;
  atualizadaEm: string;
};

export type GoogleIaStatus = {
  lousaDisponivel: boolean;
  conectado: boolean;
  chaveConfigurada: boolean;
  chaveMascarada: string | null;
  recursoLousa: boolean;
  recursoChat: boolean;
  ultimoErro: string | null;
  validadoEm: string | null;
  privacidadeAceitaEm: string | null;
};

export type AulaCandidata = {
  chave: string;
  rotulo: string;
  disciplinaCodigo: string | null;
  disciplinaNome: string | null;
};

export type ValidacaoLousa = {
  estado: "aceita" | "aviso" | "recusada";
  motivos: string[];
  porcentagemCoberta: number;
  precisaAjuste: boolean;
  confianca: number;
  cantos: Array<[number, number]>;
  previa: string;
  original: string;
  mascara: string;
  capturadaEm: string;
  aulas: AulaCandidata[];
  permitirAceitar: boolean;
};

export type Lousa = {
  id: string;
  notaId: string | null;
  status: "na_fila" | "processando" | "pronta" | "erro";
  capturadaEm: string;
  disciplinaCodigo: string | null;
  disciplinaNome: string | null;
  aulaChave: string | null;
  erro: string | null;
  tentativas: number;
  criadaEm: string;
  atualizadaEm: string;
  markdown: string | null;
  previa: string | null;
};

export type ChatTurno = {
  papel: "usuario" | "ia" | "material";
  texto: string;
};

export type Anexavel = {
  id: string;
  titulo: string;
  detalhe: string | null;
  formato: string | null;
  data?: string | null;
  pasta?: string | null;
  pastaId?: string | null;
};

export type AnexoEscolhido = {
  recurso: "nota" | "material";
  id: string;
};

export type ChatResposta =
  | {
      tipo: "resposta";
      texto: string;
      avisos: string[];
      materialTitulo: string | null;
      notaCriada: string | null;
    }
  | { tipo: "recusa"; texto: string; motivo: string }
  | {
      tipo: "pedidoAcesso";
      pedidoId: string;
      recurso: "nota" | "material" | "criar_nota";
      candidatas: Anexavel[];
      expiraEm: string;
      previa: string | null;
    };

export type Pasta = {
  id: string;
  nome: string;
  paiId: string | null;
  criadaEm: string;
};

export type Posicao = {
  notaId: string;
  pastaId: string;
};

export type EstruturaNotas = {
  pastas: Pasta[];
  posicoes: Posicao[];
};
