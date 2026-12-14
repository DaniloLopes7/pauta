import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import "./App.css";
import "./styles/discens.css";
import type { SessionStatus, StudentData } from "./types";
import {
  absenceSummary,
  ehPrimeiroSemestreCienciaDeDados,
  type Screen,
} from "./lib/academic";
import { AppContext, type AppContextValue } from "./lib/appContext";
import {
  clockFromDate,
  initials,
  parseDate,
  sameDay,
  shortDate,
  firstName,
  shortName,
} from "./lib/format";
import { useSeenCount, useViewportWidth } from "./lib/hooks";
import { isDownloadable, materialKey, useOffline } from "./lib/offline";
import {
  loadPreferences,
  savePreferences,
  type Preferences,
} from "./lib/prefs";
import {
  CONTRAST_STORAGE_KEY,
  THEME_STORAGE_KEY,
  isDarkTheme,
  resolveTheme,
  storedContrast,
  storedTheme,
  type ThemeId,
} from "./lib/theme";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { Ic } from "./components/Ic";
import { Sidebar } from "./components/Sidebar";
import { PageSkeleton } from "./components/PageSkeleton";
import {
  ASSIST_IDLE,
  type AssistChallenge,
  type AssistStage,
  type AssistState,
} from "./lib/loginAssist";
import { useRadar } from "./lib/useRadar";
import { useCompromissos } from "./lib/compromissos";
import { Login } from "./pages/Login";
import { Onboarding } from "./pages/Onboarding";
import { Home } from "./pages/Home";
import { Agenda } from "./pages/Agenda";
import { Absences } from "./pages/Absences";
import { Materials } from "./pages/Materials";
import { Notes } from "./pages/Notes";
import { Integrations } from "./pages/Integrations";
import { Anotacoes } from "./pages/Anotacoes";
import { Chat } from "./pages/Chat";
import { Settings } from "./pages/Settings";

function concise(text: string, limit = 200): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit).trimEnd()}…` : clean;
}

function errorsMessage(errors: string[]): string {
  if (errors.length === 0) {
    return "";
  }
  const first = concise(errors[0], 180);
  if (errors.length === 1) {
    return first;
  }
  return `${first} (+${errors.length - 1})`;
}

function errorMessage(error: unknown): string {
  if (typeof error === "string") {
    return concise(error);
  }
  if (error instanceof Error) {
    return concise(error.message);
  }
  return "Não foi possível concluir a ação.";
}

function isSessionExpired(error: unknown): boolean {
  const text =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : "";
  return text.startsWith("SESSION_EXPIRED");
}

function isErrorNotice(text: string): boolean {
  return /não foi possível|expirou|expirada|erro|falha/i.test(text);
}

const DEV_UNLOCK = import.meta.env.VITE_PAUTA_DEV_UNLOCK === "1";

function Shell() {
  const [status, setStatus] = useState<SessionStatus | null>(null);
  const [data, setData] = useState<StudentData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>(
    () => loadPreferences().startScreen,
  );
  const [theme, setTheme] = useState<ThemeId>(storedTheme);
  const [contrast, setContrast] = useState<boolean>(storedContrast);
  const [now, setNow] = useState(() => new Date());
  const [loginRequired, setLoginRequired] = useState(false);
  const [assist, setAssist] = useState<AssistState>(ASSIST_IDLE);
  const [prefs, setPrefs] = useState<Preferences>(loadPreferences);
  const [setupOpen, setSetupOpen] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);
  const [manualCollapse, setManualCollapse] = useState(false);
  const width = useViewportWidth();
  const autoChecked = useRef(false);
  const renewedSession = useRef(false);
  const notificationsRequested = useRef(false);
  const startApplied = useRef(true);
  const firstSetup = useRef(!loadPreferences().setupDone);
  const salvarAntesDeSair = useRef<(() => Promise<boolean>) | null>(null);
  const navegacao = useRef(0);
  const navegar = useCallback(async (destino: Screen) => {
    const pedido = ++navegacao.current;
    if (salvarAntesDeSair.current && !(await salvarAntesDeSair.current())) return;
    if (pedido === navegacao.current) setScreen(destino);
  }, []);

  const loggedIn = Boolean(status?.loggedIn);
  const offline = useOffline(data, loggedIn, prefs);
  const radar = useRadar(data, now);
  const compromissos = useCompromissos(
    now,
    data ? ehPrimeiroSemestreCienciaDeDados(data) : null,
  );
  const attention = data ? absenceSummary(data.absences).attention : 0;
  const alertCount = useSeenCount(
    "discens-faltas-vistas",
    attention,
    data !== null,
    screen === "faltas",
  );

  const updatePrefs = useCallback((patch: Partial<Preferences>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      savePreferences(next);
      return next;
    });
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await invoke<SessionStatus>("get_status"));
    } catch (error) {
      setNotice(errorMessage(error));
    }
  }, []);

  const fetchAndStore = useCallback(async () => {
    const result = await invoke<StudentData>("fetch_student_data");
    setData(result);
    if (result.errors.length > 0) {
      setNotice(errorsMessage(result.errors));
    } else {
      renewedSession.current = false;
      setLoginRequired(false);
    }
    return result;
  }, []);

  const renewSession = useCallback(async () => {
    const next = await invoke<SessionStatus>("renew_session");
    setStatus(next);
    setLoginRequired(false);
    setNotice(null);
    return next;
  }, []);

  const loadData = useCallback(async () => {
    setBusy("data");
    setNotice(null);
    try {
      await fetchAndStore();
    } catch (error) {
      if (isSessionExpired(error) && !renewedSession.current) {
        renewedSession.current = true;
        setNotice("Sessão do SIGA expirada. Renovando automaticamente…");
        try {
          await renewSession();
        } catch (renewError) {
          setLoginRequired(true);
          setNotice(
            `Não foi possível renovar a sessão: ${errorMessage(renewError)}`,
          );
          return;
        }
        try {
          await fetchAndStore();
        } catch (retryError) {
          setLoginRequired(true);
          setNotice(
            isSessionExpired(retryError)
              ? "A sessão do SIGA expirou. Entre novamente para atualizar os dados."
              : errorMessage(retryError),
          );
        }
        return;
      }
      if (isSessionExpired(error)) {
        setLoginRequired(true);
        setNotice("A sessão do SIGA expirou. Entre novamente.");
        return;
      }
      setNotice(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }, [fetchAndStore, renewSession]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const resolved = resolveTheme(theme);
      root.dataset.theme = resolved;
      root.style.colorScheme = isDarkTheme(resolved) ? "dark" : "light";
    };
    apply();
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      void error;
    }
    if (theme !== "auto") {
      return;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (contrast) {
      root.dataset.contrast = "alto";
    } else {
      delete root.dataset.contrast;
    }
    try {
      localStorage.setItem(CONTRAST_STORAGE_KEY, contrast ? "1" : "0");
    } catch (error) {
      void error;
    }
  }, [contrast]);

  // Troca de tema com crossfade único (View Transitions): a tela inteira é
  // fotografada antes e depois, então fundo, texto e bordas mudam juntos.
  // Sem suporte (ou com movimento reduzido), a troca é instantânea.
  const runThemeChange = useCallback((update: () => void) => {
    const root = document.documentElement;
    const doc = document as Document & {
      startViewTransition?: (callback: () => void) => { finished: Promise<unknown> };
    };
    const done = () => root.classList.remove("d-theme-fade");
    root.classList.add("d-theme-fade");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (typeof doc.startViewTransition === "function" && !reduce) {
      try {
        const transition = doc.startViewTransition(() => flushSync(update));
        void transition.finished.then(done, done);
        return;
      } catch (error) {
        void error;
      }
    }
    update();
    window.requestAnimationFrame(() => window.requestAnimationFrame(done));
  }, []);

  const changeTheme = useCallback(
    (next: ThemeId) => runThemeChange(() => setTheme(next)),
    [runThemeChange],
  );

  const changeContrast = useCallback(
    (next: boolean) => runThemeChange(() => setContrast(next)),
    [runThemeChange],
  );


  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    void invoke("definir_preferencias", {
      atualizarSozinho: prefs.autoRefresh,
      avisarMudancas: prefs.notify,
    }).catch(() => undefined);
  }, [prefs.autoRefresh, prefs.notify]);

  useEffect(() => {
    if (!status?.loggedIn || !prefs.notify || notificationsRequested.current) {
      return;
    }
    notificationsRequested.current = true;
    void invoke<boolean>("request_notification_permission").catch(() => {
      // Notificações são opcionais; a permissão pode ser negada pelo sistema.
    });
  }, [status, prefs.notify]);

  useEffect(() => {
    if (status?.loggedIn && !startApplied.current) {
      startApplied.current = true;
      setScreen(prefs.startScreen);
    }
    if (status && !status.loggedIn) {
      startApplied.current = false;
    }
  }, [status, prefs.startScreen]);

  useEffect(() => {
    let disposed = false;
    void (async () => {
      try {
        const cached = await invoke<StudentData | null>("get_cached_data");
        if (!disposed && cached) {
          setData(cached);
          if (cached.errors[0]?.startsWith("Atualização parcial.")) setNotice(errorsMessage(cached.errors));
        }
      } catch (error) {
        if (!disposed) {
          setNotice(errorMessage(error));
        }
      }
      try {
        const current = await invoke<SessionStatus>("get_status");
        if (!disposed) {
          setStatus(current);
        }
      } catch (error) {
        if (!disposed) {
          setNotice(errorMessage(error));
        }
      }
    })();
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];

    const register = async () => {
      const add = async <T,>(
        event: string,
        handler: (payload: T) => void,
      ) => {
        const unlisten = await listen<T>(event, (payload) =>
          handler(payload.payload),
        );
        if (disposed) {
          unlisten();
        } else {
          unlisteners.push(unlisten);
        }
      };

      await add<AssistStage>("siga://assist-progress", (stage) => {
        setAssist((current) => ({ ...current, stage, challenge: null }));
      });
      await add<AssistChallenge>("siga://assist-challenge", (challenge) => {
        setAssist((current) => ({ ...current, challenge }));
      });
      await add<string>("siga://assist-fallback", (fallback) => {
        setAssist((current) => ({ ...current, fallback, challenge: null }));
      });
      await add<SessionStatus>("siga://login-success", (payload) => {
        setAssist((current) => ({ ...ASSIST_IDLE, supported: current.supported }));
        setStatus(payload);
        setLoginRequired(false);
        setNotice(null);
        void loadData();
      });
      await add<string>("siga://login-error", (payload) => {
        setAssist((current) => ({ ...ASSIST_IDLE, supported: current.supported }));
        setBusy(null);
        setLoginRequired(true);
        setNotice(`Não foi possível entrar: ${concise(payload)}`);
      });
      await add<null>("siga://login-closed", () => {
        setAssist((current) => ({ ...ASSIST_IDLE, supported: current.supported }));
        setBusy((current) => (current === "login" ? null : current));
      });
      await add<null>("siga://session-cleared", () => {
        setData(null);
        setScreen("inicio");
        void refreshStatus();
      });
      await add<StudentData>("siga://data-updated", (payload) => {
        setData(payload);
        setBusy(null);
        if (payload.errors.length > 0) {
          setNotice(errorsMessage(payload.errors));
        }
      });
      await add<string>("siga://data-error", (payload) => {
        setBusy(null);
        setNotice(concise(payload));
      });
    };

    void register().catch((error) => {
      if (!disposed) {
        setNotice(errorMessage(error));
      }
    });

    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [loadData, refreshStatus]);

  useEffect(() => {
    if (autoChecked.current || !status) {
      return;
    }
    autoChecked.current = true;
    if (DEV_UNLOCK) {
      return;
    }
    void (async () => {
      let pendingError: string | null = null;
      try {
        pendingError = await invoke<string | null>("take_login_error");
      } catch (error) {
        void error;
      }
      if (pendingError) {
        setLoginRequired(true);
        setNotice(`Não foi possível entrar: ${concise(pendingError)}`);
        return;
      }
      if (status.loggedIn) {
        await loadData();
        return;
      }
      if (status.cookieCount === 0) {
        setLoginRequired(true);
        return;
      }
      setBusy("renew");
      setNotice("Renovando a sessão salva…");
      try {
        await renewSession();
        await loadData();
      } catch (error) {
        setLoginRequired(true);
        setNotice(
          `Não foi possível renovar a sessão automaticamente: ${errorMessage(error)}`,
        );
      } finally {
        setBusy(null);
      }
    })();
  }, [loadData, renewSession, status]);

  const handleRefresh = useCallback(() => {
    renewedSession.current = false;
    setLoginRequired(false);
    void loadData();
  }, [loadData]);

  const handleLogin = useCallback(async () => {
    setBusy("login");
    setNotice(null);
    try {
      await invoke("open_login");
    } catch (error) {
      setBusy(null);
      setNotice(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    invoke<boolean>("login_assist_supported")
      .then((supported) => {
        if (alive) {
          setAssist((current) => ({ ...current, supported }));
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const handleCode = useCallback(async (code: string) => {
    try {
      await invoke("login_submit_code", { code });
      setAssist((current) => ({ ...current, stage: "verify", challenge: null }));
    } catch (error) {
      setAssist((current) =>
        current.challenge
          ? {
              ...current,
              challenge: { ...current.challenge, error: errorMessage(error) },
            }
          : current,
      );
    }
  }, []);

  const handleAssistCancel = useCallback(async () => {
    try {
      await invoke("login_assist_cancel");
    } catch (error) {
      void error;
    }
    setBusy(null);
    setAssist((current) => ({ ...ASSIST_IDLE, supported: current.supported }));
  }, []);

  const handleCheck = useCallback(async () => {
    setBusy("check");
    setNotice(null);
    try {
      const next = await invoke<SessionStatus>("check_session");
      setStatus(next);
      if (!next.loggedIn) {
        setNotice(next.probe?.message ?? "A sessão não está autenticada.");
      }
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }, []);

  const handleLogout = useCallback(async () => {
    if (salvarAntesDeSair.current && !(await salvarAntesDeSair.current())) return;
    setBusy("logout");
    try {
      const next = await invoke<SessionStatus>("logout");
      setStatus(next);
      setData(null);
      setNotice(null);
      setLoginRequired(false);
      setScreen("inicio");
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }, []);

  const handleClearData = useCallback(async () => {
    setWipeOpen(false);
    if (salvarAntesDeSair.current && !(await salvarAntesDeSair.current())) return;
    setBusy("clear");
    offline.clear();
    compromissos.clear();
    try {
      const next = await invoke<SessionStatus>("clear_local_data");
      setStatus(next);
      setData(null);
      setNotice("Dados locais apagados.");
      setLoginRequired(false);
      setScreen("inicio");
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }, [offline, compromissos]);

  const finishSetup = useCallback(() => {
    updatePrefs({ setupDone: true });
    const first = firstSetup.current;
    firstSetup.current = false;
    setSetupOpen(false);
    void navegar(first ? prefs.startScreen : "configuracoes");
  }, [prefs.startScreen, updatePrefs, navegar]);

  const updatedAt = parseDate(data?.fetchedAt);
  const updatedLabel = updatedAt
    ? `${sameDay(updatedAt, now) ? "hoje" : shortDate(updatedAt)}, ${clockFromDate(updatedAt)}`
    : null;

  const context = useMemo<AppContextValue>(
    () => ({
      now,
      busy,
      updatedLabel,
      refresh: handleRefresh,
      navigate: navegar,
      prefs,
      updatePrefs,
      offline,
      openSetup: () => {
        firstSetup.current = false;
        setSetupOpen(true);
      },
      radar,
      compromissos,
    }),
    [
      now,
      busy,
      updatedLabel,
      navegar,
      handleRefresh,
      prefs,
      updatePrefs,
      offline,
      radar,
      compromissos,
    ],
  );

  if (!status) {
    return (
      <>
        <div className="d-app d-full d-boot">
          {notice ? (
            <div className="d-banner d-banner-top" role="status">
              <div className="d-grow">{notice}</div>
            </div>
          ) : (
            <span className="d-mut d-sm">Carregando…</span>
          )}
        </div>
      </>
    );
  }

  if (!DEV_UNLOCK && (loginRequired || (!status.loggedIn && data === null))) {
    return (
      <>
        <div className="d-app d-full">
          <Login
            onLogin={() => void handleLogin()}
            assist={assist}
            onCode={(code) => void handleCode(code)}
            onCancel={() => void handleAssistCancel()}
            busy={busy}
            notice={notice}
            theme={theme}
            onThemeChange={changeTheme}
            returning={
              data?.profile?.name
                ? {
                    name: shortName(data.profile.name),
                    initials: initials(data.profile.name),
                  }
                : null
            }
          />
        </div>
      </>
    );
  }

  if ((status.loggedIn || DEV_UNLOCK) && (!prefs.setupDone || setupOpen)) {
    return (
      <AppContext.Provider value={context}>
        <div className="d-app d-full">
          <Onboarding
            theme={theme}
            onThemeChange={changeTheme}
            prefs={prefs}
            onChange={updatePrefs}
            onFinish={finishSetup}
            offlineFiles={Object.keys(offline.files).length}
          />
        </div>
      </AppContext.Provider>
    );
  }

  const collapsed = manualCollapse || width < 1100;
  const downloadable = data ? data.materials.filter(isDownloadable) : [];
  const downloaded = downloadable.filter(
    (material) => offline.files[materialKey(material)],
  ).length;

  return (
    <AppContext.Provider value={context}>
      <div className={`d-app${collapsed ? " d-rail-min" : ""}`}>
        <Sidebar
          screen={screen}
          onNavigate={navegar}
          theme={theme}
          onThemeChange={changeTheme}
          profileName={shortName(data?.profile?.name) || "Estudante"}
          profileInitials={initials(data?.profile?.name) || "—"}
          alertCount={alertCount}
          loggedIn={status.loggedIn}
          cookieCount={status.cookieCount}
          busy={busy}
          collapsed={collapsed}
          onToggleCollapse={() => setManualCollapse((value) => !value)}
          onRefresh={handleRefresh}
          onCheck={() => void handleCheck()}
          onLogin={() => void handleLogin()}
          onLogout={() => void handleLogout()}
          onClearData={() => setWipeOpen(true)}
        />

        <main className={`d-main${screen === "chat" ? " d-main-chat" : ""}`} id="main">
          {notice ? (
            <div
              className={`d-banner d-banner-top${isErrorNotice(notice) ? " d-err" : ""}`}
              role="status"
            >
              {busy === "renew" || busy === "data" ? (
                <span className="d-spin" style={{ color: "var(--accent)" }}>
                  <Ic name="refresh" size={18} />
                </span>
              ) : (
                <span style={{ color: isErrorNotice(notice) ? "var(--warn)" : "var(--accent)" }}>
                  <Ic name="info" size={18} />
                </span>
              )}
              <div className="d-grow">{notice}</div>
              <button
                type="button"
                className="d-iconbtn"
                aria-label="Fechar aviso"
                onClick={() => setNotice(null)}
              >
                <Ic name="x" size={16} />
              </button>
            </div>
          ) : null}

          {screen === "configuracoes" ? (
            <Settings
              theme={theme}
              onThemeChange={changeTheme}
              contrast={contrast}
              onContrastChange={changeContrast}
              loggedIn={status.loggedIn}
              downloadable={downloadable.length}
              downloaded={downloaded}
              onLogout={() => void handleLogout()}
              onClearData={() => setWipeOpen(true)}
            />
          ) : screen === "integracoes" ? (
            <Integrations data={data} now={now} />
          ) : screen === "anotacoes" && (status.loggedIn || DEV_UNLOCK) ? (
            <Anotacoes salvarAntesDeSair={salvarAntesDeSair} />
          ) : screen === "chat" && (status.loggedIn || DEV_UNLOCK) ? (
            <Chat firstName={firstName(data?.profile?.name)} data={data} />
          ) : data ? (
            <>
              {screen === "inicio" ? <Home data={data} /> : null}
              {screen === "agenda" ? <Agenda data={data} /> : null}
              {screen === "faltas" ? <Absences data={data} /> : null}
              {screen === "materiais" ? <Materials data={data} /> : null}
              {screen === "notas" ? <Notes data={data} /> : null}
            </>
          ) : busy === "data" || busy === "renew" ? (
            <PageSkeleton screen={screen} />
          ) : (
            <div className="d-page">
              <div className="d-card">
                <div className="d-mut d-sm" style={{ lineHeight: 1.5 }}>
                  Nenhum dado carregado ainda.{" "}
                  {status.loggedIn
                    ? "Use “Atualizar dados” no menu da conta para buscar as informações do SIGA."
                    : "Entre com sua conta para carregar as informações do SIGA."}
                </div>
              </div>
            </div>
          )}
        </main>

        <ConfirmDialog
          open={wipeOpen}
          title="Apagar dados deste aparelho?"
          description="Você sai da conta e a Pauta esquece o que guardou aqui."
          details={[
            "Apaga: notas, faltas e agenda salvas, capturas, materiais baixados e a conexão com o Google.",
            "Mantém: suas anotações.",
          ]}
          confirmLabel="Apagar dados"
          onConfirm={() => void handleClearData()}
          onCancel={() => setWipeOpen(false)}
        />
      </div>
    </AppContext.Provider>
  );
}

function App() {
  return <Shell />;
}

export default App;
