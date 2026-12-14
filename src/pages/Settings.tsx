import type { ReactNode } from "react";
import { useApp } from "../lib/appContext";
import {
  HOME_CARDS,
  START_SCREENS,
  type StartScreen,
} from "../lib/prefs";
import { type ThemeId } from "../lib/theme";
import { Bar } from "../components/Bar";
import { ThemeToggle } from "../components/ThemeToggle";
import { PageHeader } from "../components/PageHeader";
import { Seg } from "../components/Seg";
import { SwitchRow } from "../components/SwitchRow";
import { PreferenceRows } from "./Onboarding";

type SettingsProps = {
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  contrast: boolean;
  onContrastChange: (contrast: boolean) => void;
  loggedIn: boolean;
  downloadable: number;
  downloaded: number;
  onLogout: () => void;
  onClearData: () => void;
};

function Group({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="d-set">
      <header className="d-set-h">
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
      </header>
      <div className="d-set-card">{children}</div>
    </section>
  );
}

function Row({
  title,
  hint,
  danger,
  children,
}: {
  title: string;
  hint?: string;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="d-set-row">
      <div className="d-set-t">
        <b style={danger ? { color: "var(--warn)" } : undefined}>{title}</b>
        {hint ? <small>{hint}</small> : null}
      </div>
      <div className="d-set-ctl">{children}</div>
    </div>
  );
}

export function Settings({
  theme,
  onThemeChange,
  contrast,
  onContrastChange,
  loggedIn,
  downloadable,
  downloaded,
  onLogout,
  onClearData,
}: SettingsProps) {
  const { prefs, updatePrefs, offline, openSetup, busy } = useApp();
  const allDone = downloadable > 0 && downloaded >= downloadable;
  const themeHint =
    theme === "auto"
      ? "Automático: acompanha o claro ou escuro do aparelho."
      : theme === "escuro"
        ? "Escuro."
        : "Claro.";

  return (
    <div className="d-page d-narrow">
      <PageHeader title="Configurações" showRefresh={false} />

      <Group
        title="Aparência"
        description="O tema é aplicado na hora e fica salvo neste aparelho."
      >
        <Row title="Tema" hint={themeHint}>
          <ThemeToggle theme={theme} onChange={onThemeChange} size="md" />
        </Row>
        <SwitchRow
          label="Alto contraste"
          description="Texto mais escuro, bordas mais fortes e cores mais nítidas. Funciona no claro e no escuro."
          checked={contrast}
          onToggle={() => onContrastChange(!contrast)}
        />
      </Group>

      <Group
        title="Página inicial"
        description="A próxima aula e os avisos ficam sempre."
      >
        {HOME_CARDS.map((card) => (
          <SwitchRow
            key={card.key}
            label={card.label}
            checked={!prefs.hidden[card.key]}
            onToggle={() =>
              updatePrefs({
                hidden: { ...prefs.hidden, [card.key]: !prefs.hidden[card.key] },
              })
            }
          />
        ))}
        <Row title="Abrir o app em">
          <Seg<StartScreen>
            label="Abrir o app em"
            value={prefs.startScreen}
            onChange={(value) => updatePrefs({ startScreen: value })}
            options={START_SCREENS.map((item) => ({
              id: item.id,
              label: item.label,
            }))}
          />
        </Row>
      </Group>

      <Group title="Preferências">
        <PreferenceRows prefs={prefs} onChange={updatePrefs} />
      </Group>

      <Group
        title="Materiais offline"
        description="Arquivos guardados neste aparelho para abrir sem internet."
      >
        <div className="d-set-off">
          <div className="d-set-offh">
            <span>Disponíveis sem internet</span>
            <b>
              {downloaded} de {downloadable}
            </b>
          </div>
          <Bar pct={downloadable > 0 ? (downloaded / downloadable) * 100 : 0} />
          <button
            type="button"
            className="d-btn d-sm2"
            disabled={offline.running || allDone || downloadable === 0 || !loggedIn}
            onClick={offline.downloadAll}
          >
            {offline.running
              ? `Baixando… ${offline.done} de ${offline.total}`
              : allDone
                ? "Tudo baixado"
                : "Baixar todos agora"}
          </button>
        </div>
      </Group>

      <Group title="Dados e conta">
        <Row
          title="Configuração inicial"
          hint="Refazer o passo a passo de tema, início e preferências."
        >
          <button type="button" className="d-btn d-sm2" onClick={openSetup}>
            Refazer
          </button>
        </Row>
        <Row title="Sair" hint="Você continua com os dados salvos neste aparelho.">
          <button
            type="button"
            className="d-btn d-sm2"
            disabled={busy !== null || !loggedIn}
            onClick={onLogout}
          >
            Sair
          </button>
        </Row>
        <Row
          danger
          title="Sair e apagar dados locais"
          hint="Remove notas, faltas e agenda salvas. Suas anotações ficam."
        >
          <button
            type="button"
            className="d-btn d-sm2 d-danger"
            disabled={busy !== null}
            onClick={onClearData}
          >
            Apagar
          </button>
        </Row>
      </Group>
    </div>
  );
}
