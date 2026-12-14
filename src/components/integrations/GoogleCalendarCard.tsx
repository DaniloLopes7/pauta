import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConfirmDialog } from "../ConfirmDialog";
import { GoogleCalendarIcon } from "../Icons";
import {
  buildGoogleCalendarEvents,
  defaultCalendarName,
} from "../../lib/googleCalendar";
import { EVENTO_GOOGLE_ATUALIZADO } from "../../lib/compromissos";
import type { StudentData } from "../../types";

type GoogleStatus = {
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

type CalendarInfo = {
  id: string;
  name: string;
  primary: boolean;
  selected: boolean;
};

type Busy =
  | "connect"
  | "disconnect"
  | "export"
  | "save"
  | "calendars"
  | "import"
  | null;

function notifyChange() {
  window.dispatchEvent(new Event(EVENTO_GOOGLE_ATUALIZADO));
}

function friendlyError(error: unknown): string {
  const text = errorMessage(error);
  const index = text.indexOf(": ");
  return text.startsWith("GOOGLE_") && index >= 0 ? text.slice(index + 2) : text;
}

type GoogleCalendarCardProps = {
  data: StudentData | null;
  now: Date;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function GoogleCalendarCard({ data, now }: GoogleCalendarCardProps) {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [calendars, setCalendars] = useState<CalendarInfo[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [calendarName, setCalendarName] = useState(() =>
    defaultCalendarName(now),
  );

  const events = useMemo(
    () => (data ? buildGoogleCalendarEvents(data, now) : []),
    [data, now],
  );
  const classSeries = events.filter(
    (event) => event.recurrence.length > 0,
  ).length;
  const deadlineCount = events.length - classSeries;

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await invoke<GoogleStatus>(
        "get_google_calendar_status",
      );
      setStatus(next);
    } catch (loadError) {
      setError(
        `Não foi possível consultar o Google Calendar: ${errorMessage(loadError)}`,
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const refreshStatusSilently = async () => {
    try {
      const next = await invoke<GoogleStatus>(
        "get_google_calendar_status",
      );
      setStatus(next);
    } catch {
      // Keep the last known status when the background refresh fails.
    }
  };

  const saveCredentials = async () => {
    if (!clientId.trim()) {
      setError("Informe o Client ID do Google.");
      return;
    }
    setBusy("save");
    setError(null);
    setMessage(null);
    try {
      const next = await invoke<GoogleStatus>(
        "save_google_calendar_credentials",
        {
          clientId: clientId.trim(),
          clientSecret,
        },
      );
      setStatus(next);
      setClientSecret("");
      setMessage("Credenciais salvas. Agora conecte sua conta Google.");
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setBusy(null);
    }
  };

  const connect = async () => {
    setBusy("connect");
    setError(null);
    setMessage("Abrindo o Google no navegador…");
    try {
      const next = await invoke<GoogleStatus>("connect_google_calendar");
      setStatus(next);
      setMessage(
        next.canRead
          ? "Google Calendar conectado."
          : "Google Calendar conectado, mas sem permissão para ler seus calendários. Conecte de novo e aceite a leitura.",
      );
      notifyChange();
    } catch (connectError) {
      setMessage(null);
      setError(errorMessage(connectError));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setConfirmDisconnect(false);
    setBusy("disconnect");
    setError(null);
    setMessage(null);
    try {
      const next = await invoke<GoogleStatus>(
        "disconnect_google_calendar",
      );
      setStatus(next);
      setCalendars(null);
      setMessage("Google Calendar desconectado.");
      notifyChange();
    } catch (disconnectError) {
      setError(errorMessage(disconnectError));
    } finally {
      setBusy(null);
    }
  };

  const exportCalendar = async () => {
    if (!data) {
      setError(
        "Entre no SIGA e carregue seus dados antes de exportar o calendário.",
      );
      return;
    }
    if (events.length === 0) {
      setError("Não há aulas ou prazos para exportar.");
      return;
    }
    setBusy("export");
    setError(null);
    setMessage("Criando o calendário e os eventos no Google…");
    try {
      const next = await invoke<GoogleStatus>("export_google_calendar", {
        events,
        calendarName: calendarName.trim() || "Pauta",
      });
      setStatus(next);
      setMessage(
        `Calendário criado com ${next.eventCount ?? events.length} eventos.`,
      );
    } catch (exportError) {
      setMessage(null);
      setError(errorMessage(exportError));
      void refreshStatusSilently();
    } finally {
      setBusy(null);
    }
  };

  const chooseCalendars = async () => {
    setBusy("calendars");
    setError(null);
    setMessage(null);
    try {
      const list = await invoke<CalendarInfo[]>("listar_calendarios_google");
      setCalendars(list);
      setPicked(
        new Set(list.filter((item) => item.selected).map((item) => item.id)),
      );
    } catch (listError) {
      setError(friendlyError(listError));
    } finally {
      setBusy(null);
    }
  };

  const saveImport = async () => {
    if (!calendars) {
      return;
    }
    setBusy("import");
    setError(null);
    try {
      const chosen = calendars
        .filter((item) => picked.has(item.id))
        .map((item) => ({ id: item.id, name: item.name }));
      const next = await invoke<GoogleStatus>("definir_calendarios_importados", {
        calendarios: chosen,
      });
      setStatus(next);
      setCalendars(null);
      setMessage(
        chosen.length === 0
          ? "Importação desligada. Nenhum calendário selecionado."
          : `Importando compromissos de ${chosen.length} ${
              chosen.length === 1 ? "calendário" : "calendários"
            }.`,
      );
      notifyChange();
    } catch (saveError) {
      setError(friendlyError(saveError));
    } finally {
      setBusy(null);
    }
  };

  const togglePicked = (id: string) => {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const openCalendar = async () => {
    if (!status?.calendarUrl) {
      return;
    }
    try {
      await invoke("open_material_link", { url: status.calendarUrl });
    } catch (openError) {
      setError(
        `Não foi possível abrir o calendário: ${errorMessage(openError)}`,
      );
    }
  };

  const connected = Boolean(status?.connected);

  return (
    <section className="d-card d-int">
      <header className="d-int-head">
        <div className="d-int-logo" aria-hidden="true">
          <GoogleCalendarIcon />
        </div>
        <div className="d-int-t">
          <h2>Google Calendar</h2>
          <p>Exporte suas aulas e prazos para o Google e traga seus compromissos para a agenda.</p>
        </div>
        {status ? (
          <span className={`d-pill${connected ? " d-ok" : ""}`}>
            {connected ? "Conectado" : "Não conectado"}
          </span>
        ) : null}
      </header>

      {loading ? (
        <p className="d-mut d-sm">Verificando conexão…</p>
      ) : status ? (
        <>
          {!status.configured ? (
            <div className="d-int-body">
              <details className="d-int-how">
                <summary>Como configurar</summary>
                <p>
                  Crie um cliente OAuth do tipo{" "}
                  <strong>App para computador</strong> no Google Cloud, ative a{" "}
                  <strong>Google Calendar API</strong> e cole o Client ID
                  abaixo. Se o app estiver em modo de teste, adicione sua conta
                  como usuário de teste.
                </p>
              </details>
              <label className="d-int-field">
                <span>Client ID</span>
                <input
                  type="text"
                  value={clientId}
                  onChange={(event) => setClientId(event.target.value)}
                  placeholder="1234567890-abc.apps.googleusercontent.com"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <label className="d-int-field">
                <span>Client secret</span>
                <input
                  type="password"
                  value={clientSecret}
                  onChange={(event) => setClientSecret(event.target.value)}
                  placeholder="Preencha se o seu cliente OAuth tiver segredo"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <div className="d-int-acts">
                <button
                  type="button"
                  className="d-btn d-pri"
                  disabled={busy !== null}
                  onClick={() => void saveCredentials()}
                >
                  {busy === "save" ? "Salvando…" : "Salvar credenciais"}
                </button>
              </div>
            </div>
          ) : null}

          {status.configured && !connected ? (
            <div className="d-int-body">
              <p className="d-mut d-sm">
                Conecte sua conta Google para criar um calendário com as aulas
                recorrentes do semestre e os prazos da Pauta. O app só mexe
                no calendário que ele mesmo cria.
              </p>
              <div className="d-int-acts">
                <button
                  type="button"
                  className="d-btn d-pri"
                  disabled={busy !== null}
                  onClick={() => void connect()}
                >
                  {busy === "connect"
                    ? "Aguardando o Google…"
                    : "Conectar Google Calendar"}
                </button>
              </div>
            </div>
          ) : null}

          {connected ? (
            <div className="d-int-body">
              <div className="d-int-account">
                <span className="d-int-dot" aria-hidden="true" />
                <span>
                  {status.email
                    ? `Conectado como ${status.email}`
                    : "Conta Google conectada"}
                </span>
              </div>

              <div className="d-int-stats">
                <div className="d-int-stat">
                  <b>{data ? classSeries : "—"}</b>
                  <span>séries de aulas</span>
                </div>
                <div className="d-int-stat">
                  <b>{data ? deadlineCount : "—"}</b>
                  <span>prazos</span>
                </div>
              </div>
              {data ? null : (
                <p className="d-mut d-sm">
                  Entre no SIGA para carregar a agenda do semestre.
                </p>
              )}

              <label className="d-int-field">
                <span>Nome do novo calendário</span>
                <input
                  type="text"
                  value={calendarName}
                  onChange={(event) => setCalendarName(event.target.value)}
                  placeholder="Pauta · 2026 · 1º semestre"
                />
              </label>

              <div className="d-int-acts">
                <button
                  type="button"
                  className="d-btn d-pri"
                  disabled={busy !== null || !data || events.length === 0}
                  onClick={() => void exportCalendar()}
                >
                  {busy === "export"
                    ? "Exportando…"
                    : "Exportar para o Google Calendar"}
                </button>
                {status.calendarUrl ? (
                  <button
                    type="button"
                    className="d-btn"
                    disabled={busy !== null}
                    onClick={() => void openCalendar()}
                  >
                    Abrir calendário
                  </button>
                ) : null}
                <button
                  type="button"
                  className="d-btn d-dg d-int-end"
                  disabled={busy !== null}
                  onClick={() => setConfirmDisconnect(true)}
                >
                  Desconectar
                </button>
              </div>

              {status.calendarName ? (
                <p className="d-mut d-sm">
                  Último calendário: {status.calendarName}
                  {status.exportedAt
                    ? ` · ${formatDateTime(status.exportedAt)}`
                    : ""}
                  {status.eventCount ? ` · ${status.eventCount} eventos` : ""}
                </p>
              ) : null}

              <div className="d-int-sep" />
              <div className="d-int-import">
                <div className="d-int-sub">
                  <b>Importar compromissos</b>
                  <p className="d-mut d-sm">
                    Traga os eventos dos seus calendários do Google para a
                    agenda semanal, a do semestre e os próximos agendamentos.
                    Eles ficam só neste aparelho e não vão para a IA.
                  </p>
                </div>
                {!status.canRead ? (
                  <>
                    <div className="d-notice d-neutral">
                      <span className="d-grow">
                        Para ler seus calendários, conecte de novo e aceite a
                        permissão de leitura.
                      </span>
                    </div>
                    <div className="d-int-acts">
                      <button
                        type="button"
                        className="d-btn d-pri"
                        disabled={busy !== null}
                        onClick={() => void connect()}
                      >
                        {busy === "connect"
                          ? "Aguardando o Google…"
                          : "Conectar de novo e liberar leitura"}
                      </button>
                    </div>
                  </>
                ) : calendars ? (
                  <>
                    {calendars.length === 0 ? (
                      <p className="d-mut d-sm">
                        Nenhum calendário encontrado nesta conta.
                      </p>
                    ) : (
                      <div className="d-int-list" role="group" aria-label="Calendários">
                        {calendars.map((item) => (
                          <label className="d-int-check" key={item.id}>
                            <input
                              type="checkbox"
                              checked={picked.has(item.id)}
                              onChange={() => togglePicked(item.id)}
                            />
                            <span>
                              {item.name}
                              {item.primary ? (
                                <small className="d-mut"> · principal</small>
                              ) : null}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                    <div className="d-int-acts">
                      <button
                        type="button"
                        className="d-btn d-pri"
                        disabled={busy !== null}
                        onClick={() => void saveImport()}
                      >
                        {busy === "import" ? "Salvando…" : "Salvar seleção"}
                      </button>
                      <button
                        type="button"
                        className="d-btn"
                        disabled={busy !== null}
                        onClick={() => setCalendars(null)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="d-sm">
                      {status.importCalendars.length > 0
                        ? `Importando de: ${status.importCalendars
                            .map((item) => item.name)
                            .join(", ")}`
                        : "Nenhum calendário selecionado."}
                    </p>
                    <div className="d-int-acts">
                      <button
                        type="button"
                        className="d-btn d-pri"
                        disabled={busy !== null}
                        onClick={() => void chooseCalendars()}
                      >
                        {busy === "calendars"
                          ? "Carregando…"
                          : status.importCalendars.length > 0
                            ? "Alterar calendários"
                            : "Escolher calendários"}
                      </button>
                      {status.importCalendars.length > 0 ? (
                        <button
                          type="button"
                          className="d-btn"
                          disabled={busy !== null}
                          onClick={() => {
                            notifyChange();
                            setMessage("Atualizando compromissos…");
                          }}
                        >
                          Atualizar agora
                        </button>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <div className="d-int-acts">
          <button type="button" className="d-btn" onClick={() => void loadStatus()}>
            Tentar novamente
          </button>
        </div>
      )}

      {error ? (
        <div className="d-notice" role="alert">
          <span className="d-grow">{error}</span>
        </div>
      ) : null}
      {message ? (
        <div className="d-notice d-neutral" role="status">
          <span className="d-grow">{message}</span>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDisconnect}
        title="Desconectar o Google Calendar?"
        description="A Pauta deixa de acessar sua conta Google. Os calendários já criados continuam no Google."
        confirmLabel="Desconectar"
        onConfirm={() => void disconnect()}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </section>
  );
}
