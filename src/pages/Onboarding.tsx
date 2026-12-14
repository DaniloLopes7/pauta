import { useRef, useState, type KeyboardEvent } from "react";
import {
  HOME_CARDS,
  START_SCREENS,
  type HomeCardKey,
  type Preferences,
  type StartScreen,
} from "../lib/prefs";
import { type ThemeId } from "../lib/theme";
import { BrandLock, BrandMark } from "../components/Brand";
import { Collapse } from "../components/Bar";
import { Ic } from "../components/Ic";
import { Seg } from "../components/Seg";
import { SwitchRow } from "../components/SwitchRow";

type OnboardingProps = {
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  prefs: Preferences;
  onChange: (patch: Partial<Preferences>) => void;
  onFinish: () => void;
  offlineFiles: number;
};

const STEPS = ["Aparência", "Início", "Comportamento"];

const TEMAS: Array<{ id: ThemeId; titulo: string; dica: string }> = [
  { id: "claro", titulo: "Claro", dica: "Nítido e leve, para o dia a dia" },
  { id: "escuro", titulo: "Escuro", dica: "Descansa a vista à noite" },
  { id: "auto", titulo: "Automático", dica: "Acompanha o seu sistema" },
];

const TITULOS = [
  {
    h: "Escolha a aparência",
    p: "A mudança é imediata. Dá para trocar depois, na barra lateral.",
  },
  {
    h: "O que aparece ao abrir",
    p: "Escolha os cartões do Início e a tela inicial. A próxima aula e os avisos ficam sempre.",
  },
  {
    h: "Como a Pauta trabalha por você",
    p: "Tudo isso pode ser mudado depois, em Configurações.",
  },
];

type Skeleton = {
  key: HomeCardKey | "hero" | "att";
  label: string;
  lines: number;
  strong?: boolean;
  always?: boolean;
};

const LEFT: Skeleton[] = [
  { key: "hero", label: "Próxima aula", lines: 2, strong: true, always: true },
  { key: "semana", label: "Esta semana", lines: 3 },
  { key: "entregas", label: "Próximas entregas", lines: 2 },
];
const RIGHT: Skeleton[] = [
  { key: "att", label: "Atenção", lines: 2, strong: true, always: true },
  { key: "resumo", label: "Resumo do semestre", lines: 2 },
  { key: "faltas", label: "Faltas", lines: 3 },
  { key: "recente", label: "Recente", lines: 2 },
];

const NAV_ICONS: Array<{ id: StartScreen; icon: string }> = [
  { id: "inicio", icon: "home" },
  { id: "agenda", icon: "calendar" },
  { id: "faltas", icon: "check" },
  { id: "notas", icon: "chart" },
];

function ThemeChoices({
  theme,
  onChange,
}: {
  theme: ThemeId;
  onChange: (theme: ThemeId) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const move = (event: KeyboardEvent, index: number) => {
    let next = index;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      next = (index + 1) % TEMAS.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      next = (index + TEMAS.length - 1) % TEMAS.length;
    } else {
      return;
    }
    event.preventDefault();
    onChange(TEMAS[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div className="d-ob-opts" role="radiogroup" aria-label="Aparência">
      {TEMAS.map((item, index) => {
        const on = theme === item.id;
        return (
          <button
            key={item.id}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            className="d-ob-opt"
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => move(event, index)}
          >
            <span className="d-ob-sw" data-t={item.id} aria-hidden="true" />
            <span className="d-ob-opt-t">
              <b>{item.titulo}</b>
              <small>{item.dica}</small>
            </span>
            <span className="d-ob-radio" aria-hidden="true">
              <Ic name="tick" size={13} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function SkeletonCard({ item, prefs }: { item: Skeleton; prefs: Preferences }) {
  const open = item.always || !prefs.hidden[item.key as HomeCardKey];
  return (
    <Collapse open={Boolean(open)}>
      <div className={`d-sk${item.strong ? " d-strong" : ""}`}>
        <b>{item.label}</b>
        {Array.from({ length: item.lines }, (_, index) => (
          <i key={index} style={{ width: `${92 - index * 20}%` }} />
        ))}
      </div>
    </Collapse>
  );
}

function ListSkeleton({ kind }: { kind: StartScreen }) {
  return (
    <div className="d-pv-list" data-kind={kind}>
      {[0, 1, 2, 3].map((row) => (
        <div className="d-pv-row" key={row}>
          <u />
          <span>
            <i style={{ width: `${82 - row * 12}%` }} />
            <i style={{ width: `${48 - row * 5}%` }} />
          </span>
          <s style={{ ["--f" as string]: `${86 - row * 17}%` }} />
        </div>
      ))}
    </div>
  );
}

function Preview({ prefs }: { prefs: Preferences }) {
  const start = prefs.startScreen;
  const label = START_SCREENS.find((item) => item.id === start)?.label ?? "Início";
  return (
    <figure className="d-pv" aria-hidden="true">
      <div className="d-pv-rail">
        <BrandMark size={22} />
        {NAV_ICONS.map((item) => (
          <span key={item.id} className="d-pv-nav" data-on={start === item.id}>
            <Ic name={item.icon} size={16} />
          </span>
        ))}
      </div>
      <div className="d-pv-main">
        <div className="d-pv-head">
          <b key={label}>{label}</b>
          <span className="d-pv-chips">
            {prefs.autoRefresh ? (
              <span className="d-pv-chip" key="sync">
                <Ic name="refresh" size={12} />
                Sincronizado
              </span>
            ) : null}
            {prefs.notify ? (
              <span className="d-pv-chip d-pv-chip-on" key="avisos">
                <i />
                Avisos
              </span>
            ) : null}
            {prefs.autoDownload ? (
              <span className="d-pv-chip" key="dl">
                <Ic name="download" size={12} />
                {prefs.wifiOnly ? "Wi-Fi" : "Sempre"}
              </span>
            ) : null}
          </span>
        </div>
        {start === "inicio" ? (
          <div className="d-sk-cols">
            <div className="d-sk-col">
              {LEFT.map((item) => (
                <SkeletonCard key={item.key} item={item} prefs={prefs} />
              ))}
            </div>
            <div className="d-sk-col">
              {RIGHT.map((item) => (
                <SkeletonCard key={item.key} item={item} prefs={prefs} />
              ))}
            </div>
          </div>
        ) : (
          <ListSkeleton kind={start} />
        )}
      </div>
    </figure>
  );
}

export function Onboarding({
  theme,
  onThemeChange,
  prefs,
  onChange,
  onFinish,
  offlineFiles,
}: OnboardingProps) {
  const [step, setStep] = useState(1);
  const titulo = TITULOS[step - 1];

  return (
    <main className="d-ob" id="main">
      <section className="d-ob-main">
        <header className="d-ob-head">
          <BrandLock />
          <ol className="d-ob-steps" aria-label={`Etapa ${step} de ${STEPS.length}`}>
            {STEPS.map((label, index) => (
              <li
                key={label}
                data-on={step >= index + 1}
                aria-current={step === index + 1 ? "step" : undefined}
              >
                <i />
                <span className="d-sr">{label}</span>
              </li>
            ))}
          </ol>
        </header>

        <div className="d-ob-content">
          <div className="d-swap d-ob-stack" key={step}>
            <div className="d-ob-title">
              <h1>{titulo.h}</h1>
              <p>{titulo.p}</p>
            </div>

            {step === 1 ? (
              <ThemeChoices theme={theme} onChange={onThemeChange} />
            ) : null}

            {step === 2 ? (
              <>
                <div className="d-ob-list">
                  {HOME_CARDS.map((card) => (
                    <SwitchRow
                      key={card.key}
                      label={card.label}
                      checked={!prefs.hidden[card.key]}
                      onToggle={() =>
                        onChange({
                          hidden: {
                            ...prefs.hidden,
                            [card.key]: !prefs.hidden[card.key],
                          },
                        })
                      }
                    />
                  ))}
                </div>
                <div className="d-ob-field">
                  <span className="d-ob-lbl">Abrir o app em</span>
                  <Seg<StartScreen>
                    label="Abrir o app em"
                    value={prefs.startScreen}
                    onChange={(value) => onChange({ startScreen: value })}
                    options={START_SCREENS.map((item) => ({
                      id: item.id,
                      label: item.label,
                    }))}
                  />
                </div>
              </>
            ) : null}

            {step === 3 ? (
              <>
                <div className="d-ob-list">
                  <PreferenceRows prefs={prefs} onChange={onChange} />
                </div>
                <p className="d-ob-note">
                  <Ic name="info" size={16} />
                  <span>
                    Com o download automático ligado, os materiais publicados
                    são baixados depois que você entrar e ficam abertos mesmo
                    sem internet.
                    {offlineFiles > 0
                      ? ` Já há ${offlineFiles} ${offlineFiles === 1 ? "arquivo" : "arquivos"} neste aparelho.`
                      : ""}{" "}
                    Links continuam precisando de conexão.
                  </span>
                </p>
              </>
            ) : null}
          </div>
        </div>

        <footer className="d-ob-foot">
          {step > 1 ? (
            <button
              type="button"
              className="d-btn d-ob-back"
              onClick={() => setStep(step - 1)}
            >
              <Ic name="back" size={16} />
              Voltar
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            className="d-btn d-pri d-ob-go"
            onClick={() => (step < 3 ? setStep(step + 1) : onFinish())}
          >
            {step < 3 ? "Continuar" : "Concluir"}
          </button>
        </footer>
      </section>

      <aside className="d-ob-stage">
        <Preview prefs={prefs} />
        <p className="d-ob-cap">Prévia da sua Pauta</p>
      </aside>
    </main>
  );
}

export function PreferenceRows({
  prefs,
  onChange,
}: {
  prefs: Preferences;
  onChange: (patch: Partial<Preferences>) => void;
}) {
  return (
    <>
      <SwitchRow
        label="Baixar materiais automaticamente"
        description="Os arquivos ficam disponíveis sem internet, em Downloads/Discens."
        checked={prefs.autoDownload}
        onToggle={() => onChange({ autoDownload: !prefs.autoDownload })}
      />
      <SwitchRow
        sub
        label="Baixar só no Wi-Fi"
        description="Evita gastar seu plano de dados."
        checked={prefs.autoDownload && prefs.wifiOnly}
        disabled={!prefs.autoDownload}
        onToggle={() => onChange({ wifiOnly: !prefs.wifiOnly })}
      />
      <SwitchRow
        label="Avisar quando algo mudar"
        description="Notas, faltas, horário e materiais novos."
        checked={prefs.notify}
        onToggle={() => onChange({ notify: !prefs.notify })}
      />
      <SwitchRow
        label="Atualizar os dados sozinho"
        description="A cada 30 minutos, com o app aberto."
        checked={prefs.autoRefresh}
        onToggle={() => onChange({ autoRefresh: !prefs.autoRefresh })}
      />
    </>
  );
}
