import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { GeminiIcon } from "../Icons";
import type { GoogleIaStatus } from "../../types";

type Busy = "connect" | "test" | "disconnect" | "toggle" | null;

const AI_STUDIO_URL = "https://aistudio.google.com/app/apikey";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function friendly(error: string): string {
  const index = error.indexOf(": ");
  return index >= 0 ? error.slice(index + 2) : error;
}

export function GoogleIaCard() {
  const [status, setStatus] = useState<GoogleIaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Busy>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [chave, setChave] = useState("");
  const [mostrarChave, setMostrarChave] = useState(false);
  const [aceite, setAceite] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const next = await invoke<GoogleIaStatus>("get_google_ia_status");
      setStatus(next);
      setEditando(!next.conectado);
    } catch (error) {
      setErro(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const conectar = async () => {
    if (!chave.trim()) {
      setErro("Informe a chave de API do Google.");
      return;
    }
    if (!aceite) {
      setErro("Aceite o aviso de privacidade para conectar sua chave.");
      return;
    }
    setBusy("connect");
    setErro(null);
    setMensagem(null);
    try {
      const next = await invoke<GoogleIaStatus>("conectar_google_ia", {
        chave: chave.trim(),
        aceitePrivacidade: aceite,
      });
      setStatus(next);
      setChave("");
      setEditando(false);
      setAceite(false);
      setMensagem("Chave validada e guardada no cofre do sistema.");
    } catch (error) {
      setErro(errorMessage(error));
      void carregar();
    } finally {
      setBusy(null);
    }
  };

  const testar = async () => {
    setBusy("test");
    setErro(null);
    setMensagem(null);
    try {
      const next = await invoke<GoogleIaStatus>("testar_google_ia");
      setStatus(next);
      setMensagem("Conexão validada com o Google.");
    } catch (error) {
      setErro(errorMessage(error));
      void carregar();
    } finally {
      setBusy(null);
    }
  };

  const desconectar = async () => {
    const confirmed = window.confirm(
      "Desconectar a chave do Google?\n\nAs anotações e fotos da lousa continuam salvas neste aparelho.",
    );
    if (!confirmed) {
      return;
    }
    setBusy("disconnect");
    setErro(null);
    setMensagem(null);
    try {
      const next = await invoke<GoogleIaStatus>("desconectar_google_ia", {
        apagarNotas: false,
      });
      setStatus(next);
      setEditando(true);
      setChave("");
      setAceite(false);
    } catch (error) {
      setErro(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const alternarRecurso = async (recurso: "foto_lousa" | "chat") => {
    if (!status) {
      return;
    }
    setBusy("toggle");
    setErro(null);
    try {
      const next = await invoke<GoogleIaStatus>("definir_recurso_google_ia", {
        recurso,
        ativo: recurso === "chat" ? !status.recursoChat : !status.recursoLousa,
      });
      setStatus(next);
    } catch (error) {
      setErro(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const conectado = Boolean(status?.conectado);
  const erroStatus = status?.ultimoErro ? friendly(status.ultimoErro) : null;

  return (
    <section className="card integration-card">
      <div className="integration-head">
        <div className="integration-logo" aria-hidden="true">
          <GeminiIcon />
        </div>
        <div>
          <div className="integration-title">Google (IA)</div>
          <div className="integration-sub">
            Conecte sua chave para usar a foto da lousa e o chat com a IA.
          </div>
        </div>
        {status ? (
          <span className={`integration-status${conectado ? " connected" : ""}`}>
            <span className="integration-dot" aria-hidden="true" />
            {conectado ? "Conectado" : "Não conectado"}
          </span>
        ) : null}
      </div>

      {loading ? (
        <div className="mut sm">Verificando conexão…</div>
      ) : !status ? (
        <div className="integration-actions">
          <button type="button" className="integration-secondary" onClick={() => void carregar()}>
            Tentar novamente
          </button>
        </div>
      ) : (
        <>
          {conectado ? (
            <div className="integration-body">
              <div className="integration-account">
                <span className="integration-dot connected" aria-hidden="true" />
                <span>
                  Conectado · chave {status.chaveMascarada ?? "••••"}
                </span>
              </div>

              <div className="integration-feature">
                <div>
                  <div className="integration-feature-title">Foto da lousa</div>
                  <div className="mut sm">
                    Transcreve a lousa em Markdown e cria ou complementa uma
                    anotação.
                  </div>
                </div>
                {status.lousaDisponivel ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={status.recursoLousa}
                    aria-label="Ativar foto da lousa"
                    className={`switch${status.recursoLousa ? " on" : ""}`}
                    disabled={busy !== null}
                    onClick={() => void alternarRecurso("foto_lousa")}
                  >
                    <span className="switch-thumb" />
                  </button>
                ) : (
                  <span className="mut sm">Só no computador</span>
                )}
              </div>

              <div className="integration-feature">
                <div>
                  <div className="integration-feature-title">Chat com a IA</div>
                  <div className="mut sm">
                    Tire dúvidas sobre notas, faltas, horário, aulas e
                    materiais. A IA recebe só dados escolares: nunca seu nome,
                    RA, CPF ou os professores. Anotações e materiais só são
                    lidos com a sua permissão, uma vez por vez.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={status.recursoChat}
                  aria-label="Ativar chat com a IA"
                  className={`switch${status.recursoChat ? " on" : ""}`}
                  disabled={busy !== null}
                  onClick={() => void alternarRecurso("chat")}
                >
                  <span className="switch-thumb" />
                </button>
              </div>

              <div className="integration-account">
                <span>Modelo: Gemini 3.1 Flash-Lite (fixo para todos os recursos)</span>
              </div>

              <div className="integration-actions">
                <button
                  type="button"
                  className="integration-secondary"
                  disabled={busy !== null}
                  onClick={() => void testar()}
                >
                  {busy === "test" ? "Testando…" : "Testar conexão"}
                </button>
                <button
                  type="button"
                  className="integration-link"
                  disabled={busy !== null}
                  onClick={() => {
                    setEditando((current) => !current);
                    setErro(null);
                    setMensagem(null);
                  }}
                >
                  Trocar chave
                </button>
                <button
                  type="button"
                  className="integration-link"
                  disabled={busy !== null}
                  onClick={() => void desconectar()}
                >
                  Desconectar
                </button>
              </div>
            </div>
          ) : null}

          {erroStatus ? (
            <div className="notice" role="alert">
              {erroStatus}
              {status.chaveConfigurada ? (
                <button
                  type="button"
                  className="notice-action"
                  onClick={() => void testar()}
                >
                  Tentar de novo
                </button>
              ) : null}
            </div>
          ) : null}

          {editando || !conectado ? (
            <div className="integration-form">
              <details className="integration-details">
                <summary>Como conseguir sua chave</summary>
                <div className="integration-note">
                  <ol>
                    <li>Abra o Google AI Studio e entre com sua conta.</li>
                    <li>Clique em “Get API key” e crie uma chave.</li>
                    <li>Copie a chave e cole no campo abaixo.</li>
                  </ol>
                  <button
                    type="button"
                    className="integration-link"
                    onClick={() => void openUrl(AI_STUDIO_URL)}
                  >
                    Abrir Google AI Studio
                  </button>
                  <div className="mut sm">
                    Se você compartilhar a chave ou um print dela, revogue no AI
                    Studio e crie outra.
                  </div>
                </div>
              </details>

              <label className="integration-field">
                <span>Chave de API</span>
                <div className="integration-key">
                  <input
                    type={mostrarChave ? "text" : "password"}
                    value={chave}
                    onChange={(event) => setChave(event.target.value)}
                    placeholder="AIza…"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className="integration-link"
                    onClick={() => setMostrarChave((current) => !current)}
                  >
                    {mostrarChave ? "Ocultar" : "Mostrar"}
                  </button>
                </div>
              </label>

              <label className="integration-privacy">
                <input
                  type="checkbox"
                  checked={aceite}
                  onChange={(event) => setAceite(event.target.checked)}
                />
                <span>
                  As imagens, as perguntas do chat e os arquivos que eu permitir
                  irão ao Google. No plano gratuito, o Google pode usar esse
                  conteúdo para melhorar seus produtos.
                </span>
              </label>

              <div className="integration-actions">
                <button
                  type="button"
                  className="integration-primary"
                  disabled={busy !== null}
                  onClick={() => void conectar()}
                >
                  {busy === "connect" ? "Validando…" : "Validar e conectar"}
                </button>
                {conectado ? (
                  <button
                    type="button"
                    className="integration-link"
                    onClick={() => setEditando(false)}
                  >
                    Cancelar
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      )}

      {erro ? (
        <div className="notice" role="alert">
          {friendly(erro)}
        </div>
      ) : null}
      {mensagem ? (
        <div className="integration-message" role="status">
          {mensagem}
        </div>
      ) : null}
    </section>
  );
}
