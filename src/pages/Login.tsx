import { useState, type FormEvent } from "react";
import { type ThemeId } from "../lib/theme";
import { ThemeToggle } from "../components/ThemeToggle";
import { BrandLock } from "../components/Brand";
import { Collapse } from "../components/Bar";
import { Ic } from "../components/Ic";
import type { AssistState } from "../lib/loginAssist";

type LoginProps = {
  onLogin: () => void;
  assist: AssistState;
  onCode: (code: string) => void;
  onCancel: () => void;
  busy: string | null;
  notice: string | null;
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  returning: { name: string; initials: string } | null;
};

const STEPS = [
  "Abrindo o SIGA",
  "Aguardando o seu login",
  "Carregando seus dados",
];

const RENEW_STEPS = ["Verificando a sessão salva"];

const ASSIST_STEPS = [
  "Enviando o e-mail",
  "Verificando a senha",
  "Confirmando a verificação",
  "Carregando seus dados",
];

export function Login({
  onLogin,
  assist,
  onCode,
  onCancel,
  busy,
  notice,
  theme,
  onThemeChange,
  returning,
}: LoginProps) {
  const working = busy === "login" || busy === "renew" || busy === "data";
  const steps = busy === "renew" ? RENEW_STEPS : STEPS;
  const step = busy === "data" ? 3 : busy === "login" ? 2 : busy === "renew" ? 1 : 0;
  const showAssist =
    assist.supported && (assist.stage !== null || assist.challenge !== null);
  const assistStep =
    busy === "data"
      ? 4
      : assist.challenge
        ? 3
      : assist.stage === "siga"
        ? 4
        : assist.stage === "verify"
          ? 3
          : assist.stage === "password"
            ? 2
            : 1;

  const [code, setCode] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);

  const submitCode = (event: FormEvent) => {
    event.preventDefault();
    const clean = code.replace(/\s/g, "");
    if (!clean) {
      return;
    }
    onCode(clean);
    setCode("");
  };

  return (
    <main className="d-login2" id="main">
      <div className="d-login-top">
        <ThemeToggle theme={theme} onChange={onThemeChange} />
      </div>

      <section className="d-lg-brand">
        <BrandLock />
        <div className="d-lg-lines" aria-hidden="true">
          <i />
          <i />
          <div>
            <i />
            <b />
          </div>
        </div>
        <div>
          <h1>Seu semestre em linhas claras.</h1>
          <p className="d-sub" style={{ marginTop: 12 }}>
            Notas, faltas, horário e materiais do SIGA num lugar só,
            atualizados sem você precisar abrir o portal e guardados só no seu
            aparelho.
          </p>
        </div>
      </section>

      <section className="d-lg-side">
        <div className="d-lg-card">
          {returning ? (
            <div className="d-lg-who">
              <span className="d-avatar">{returning.initials}</span>
              <div>
                <b>{returning.name}</b>
                <small>Dados salvos neste aparelho</small>
              </div>
            </div>
          ) : null}
          <div>
            <h2>{returning ? "Bem-vindo de volta" : "Entrar"}</h2>
            <p className="d-mut" style={{ marginTop: 4 }}>
              {returning
                ? "Entre de novo para atualizar seus dados."
                : "Use seu e-mail de aluno @aluno.cps.sp.gov.br."}
            </p>
          </div>
          {notice ? (
            <div className="d-banner d-err" role="alert">
              <span style={{ color: "var(--warn)" }}>
                <Ic name="info" size={18} />
              </span>
              <div className="d-grow">{notice}</div>
            </div>
          ) : (
            <span hidden />
          )}
          {showAssist ? (
            <>
              {assist.fallback ? (
                <div className="d-lg-hint d-lg-warn" role="status">
                  <Ic name="info" size={16} />
                  <span>{assist.fallback}</span>
                </div>
              ) : null}

              {assist.challenge?.kind === "code" ? (
                <form className="d-lg-form" onSubmit={submitCode}>
                  <label className="d-lg-field">
                    <span>Código de verificação</span>
                    <input
                      className="d-lg-input d-lg-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={10}
                      autoFocus
                      value={code}
                      placeholder="000000"
                      onChange={(event) =>
                        setCode(event.target.value.replace(/[^\d\s]/g, ""))
                      }
                    />
                  </label>
                  <p className="d-mut d-sm" style={{ margin: 0 }}>
                    Abra o aplicativo Microsoft Authenticator no celular e digite
                    o código de 6 dígitos que aparece para a sua conta.
                  </p>
                  {assist.challenge.error ? (
                    <p className="d-lg-err" role="alert">
                      {assist.challenge.error}
                    </p>
                  ) : null}
                  <button
                    type="submit"
                    className="d-btn d-pri"
                    disabled={code.replace(/\s/g, "").length < 4}
                  >
                    Confirmar
                  </button>
                </form>
              ) : null}

              {assist.challenge?.kind === "number" ? (
                <div className="d-lg-challenge" role="status">
                  <span>No Microsoft Authenticator, digite este número:</span>
                  <b>{assist.challenge.number}</b>
                  <small className="d-mut">
                    Depois é só aprovar no celular. A Pauta continua sozinha.
                  </small>
                </div>
              ) : null}

              {assist.challenge?.kind === "push" ? (
                <div className="d-lg-challenge" role="status">
                  <span>Aprove a solicitação no seu celular.</span>
                  <small className="d-mut">
                    Abra o Microsoft Authenticator e toque em Aprovar.
                  </small>
                </div>
              ) : null}

              {!working ? null : (
                <>
                  {assist.challenge?.kind === "code" ? null : (
                  <ol className="d-lg-steps" aria-live="polite">
                    {ASSIST_STEPS.map((label, index) => {
                      const number = index + 1;
                      const state =
                        number < assistStep
                          ? "done"
                          : number === assistStep
                            ? "now"
                            : "wait";
                      return (
                        <li key={label} data-st={state}>
                          <span className="d-st">
                            {state === "now" ? (
                              <span className="d-spin">
                                <Ic name="refresh" size={13} />
                              </span>
                            ) : (
                              <Ic name="tick" size={13} />
                            )}
                          </span>
                          {label}
                          {number === assistStep ? "…" : ""}
                        </li>
                      );
                    })}
                  </ol>
                  )}
                  {busy === "login" ? (
                    <button type="button" className="d-btn" onClick={onCancel}>
                      Cancelar
                    </button>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <>
          <button
            type="button"
            className="d-btn d-pri"
            disabled={busy !== null}
            onClick={onLogin}
          >
            {working ? (
              <>
                <span className="d-spin">
                  <Ic name="refresh" size={18} />
                </span>
                Entrando…
              </>
            ) : (
              <>
                <Ic name="lock" size={18} />
                Entrar com Microsoft
              </>
            )}
          </button>
          {working ? (
            <ol className="d-lg-steps" aria-live="polite">
              {steps.map((label, index) => {
                const number = index + 1;
                const state =
                  number < step ? "done" : number === step ? "now" : "wait";
                return (
                  <li key={label} data-st={state}>
                    <span className="d-st">
                      {state === "now" ? (
                        <span className="d-spin">
                          <Ic name="refresh" size={13} />
                        </span>
                      ) : (
                        <Ic name="tick" size={13} />
                      )}
                    </span>
                    {label}
                    {number === step ? "…" : ""}
                  </li>
                );
              })}
            </ol>
          ) : null}
              {busy === "login" ? (
                <button type="button" className="d-btn" onClick={onCancel}>
                  Cancelar
                </button>
              ) : null}
            </>
          )}
          <div className="d-lg-help" data-open={helpOpen}>
            <button
              type="button"
              className="d-lg-helpbtn"
              aria-expanded={helpOpen}
              aria-controls="login-help"
              onClick={() => setHelpOpen((value) => !value)}
            >
              <span>Dúvidas</span>
              <Ic name="chev" size={16} />
            </button>
            <Collapse open={helpOpen}>
              <div id="login-help" className="d-lg-helplist">
                <div className="d-lg-helpi">
                  <span className="d-lg-helpic" aria-hidden="true">
                    <Ic name="shield" size={16} />
                  </span>
                  <div>
                    <b>Seus dados ficam no aparelho</b>
                    <p>
                      Sessão, notas, faltas e anotações são guardadas aqui. Não
                      existe servidor da Pauta.
                    </p>
                  </div>
                </div>
                <div className="d-lg-helpi">
                  <span className="d-lg-helpic" aria-hidden="true">
                    <Ic name="info" size={16} />
                  </span>
                  <div>
                    <b>Não consegue entrar?</b>
                    <p>
                      Confira a internet e use a conta institucional. O SIGA às
                      vezes fica fora do ar.
                    </p>
                  </div>
                </div>
              </div>
            </Collapse>
          </div>
          <p className="d-fine d-lg-legal">
            App não oficial. Sem vínculo com o Centro Paula Souza.
          </p>
        </div>
      </section>
    </main>
  );
}
