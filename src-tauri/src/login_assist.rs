use serde::Serialize;
use tauri::AppHandle;

#[cfg(desktop)]
use crate::login::{build_login_window, is_siga_app_url};
#[cfg(desktop)]
use crate::session::AppState;
#[cfg(desktop)]
use std::sync::{
    Mutex,
    atomic::{AtomicBool, Ordering},
};
#[cfg(desktop)]
use std::time::{Duration, Instant};
#[cfg(desktop)]
use tauri::{Emitter, Manager, WebviewWindow};

#[cfg(desktop)]
const ASSIST_WINDOW_LABEL: &str = "siga-login-assist";
#[cfg(desktop)]
const TICK: Duration = Duration::from_millis(700);
#[cfg(desktop)]
const MAX_DURATION: Duration = Duration::from_secs(300);
#[cfg(desktop)]
const UNKNOWN_LIMIT: Duration = Duration::from_secs(25);

#[cfg(desktop)]
static ACTIVE: AtomicBool = AtomicBool::new(false);
#[cfg(desktop)]
static CANCEL: AtomicBool = AtomicBool::new(false);
#[cfg(desktop)]
static CODE: Mutex<Option<String>> = Mutex::new(None);

#[cfg(desktop)]
const STATE_JS: &str = r#"(function () {
  try {
    var vis = function (e) {
      return !!e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden';
    };
    var q = function (s) { return document.querySelector(s); };
    var txt = function (s) {
      var e = q(s);
      return e && vis(e) ? (e.innerText || '').trim() : '';
    };
    var out = { kind: 'unknown' };
    var pass = q('input[name="passwd"]');
    var mail = q('input[name="loginfmt"]');
    var otc = q('input[name="otc"]');
    var sign = txt('#idRichContext_DisplaySign');
    if (sign) {
      out = { kind: 'number', number: sign };
    } else if (vis(otc)) {
      out = {
        kind: 'otc',
        hint: txt('#idDiv_SAOTCC_Description') || txt('#idDiv_SAOTCS_Title'),
        error: txt('#idSpan_SAOTCC_Error_OTC') || txt('#idTD_SAOTCC_Error')
      };
    } else if (vis(pass)) {
      out = { kind: 'password', error: txt('#passwordError') };
    } else if (vis(mail)) {
      out = { kind: 'email', error: txt('#usernameError') };
    } else if (q('#KmsiCheckboxField') || q('#KmsiDescription')) {
      out = { kind: 'kmsi' };
    } else if (q('#idDiv_SAOTCS_Proofs')) {
      out = { kind: 'proofs' };
    } else if (q('#idDiv_SAOTCAS_Title') || q('#idDiv_SAASDS_Title') || q('#idDiv_SAASTO_Title')) {
      out = { kind: 'push' };
    }
    return out;
  } catch (e) {
    return { kind: 'unknown' };
  }
})()"#;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistChallenge {
    pub kind: String,
    pub number: Option<String>,
    pub hint: Option<String>,
    pub error: Option<String>,
}

pub fn valid_email(value: &str) -> bool {
    let value = value.trim();
    let Some((user, domain)) = value.split_once('@') else {
        return false;
    };
    value.len() <= 254
        && !user.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !value
            .chars()
            .any(|ch| ch.is_whitespace() || ch.is_control())
}

pub const DOMINIO_ALUNO: &str = "@aluno.cps.sp.gov.br";

pub const ERRO_DOMINIO_ALUNO: &str =
    "Só é possível entrar com o e-mail de aluno (@aluno.cps.sp.gov.br).";

pub fn email_de_aluno(value: &str) -> bool {
    let value = value.trim().to_lowercase();
    valid_email(&value)
        && value
            .strip_suffix(DOMINIO_ALUNO)
            .is_some_and(|user| !user.is_empty() && !user.contains('@'))
}

pub fn is_microsoft_host(host: &str) -> bool {
    matches!(
        host,
        "login.microsoftonline.com" | "login.microsoft.com" | "login.live.com"
    )
}

pub fn clean_code(value: &str) -> Option<String> {
    let code: String = value.chars().filter(|ch| !ch.is_whitespace()).collect();
    if (4..=10).contains(&code.len()) && code.chars().all(|ch| ch.is_ascii_digit()) {
        Some(code)
    } else {
        None
    }
}

#[cfg(desktop)]
fn fill_js(selector: &str, value: &str, button: &str) -> String {
    let quote = |text: &str| serde_json::to_string(text).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        "(function(sel,value,btn){{var e=document.querySelector(sel);if(!e)return 'x';\
         var d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');\
         d.set.call(e,value);\
         e.dispatchEvent(new Event('input',{{bubbles:true}}));\
         e.dispatchEvent(new Event('change',{{bubbles:true}}));\
         setTimeout(function(){{var b=document.querySelector(btn);if(b)b.click();}},350);\
         return 'ok';}})({},{},{})",
        quote(selector),
        quote(value),
        quote(button)
    )
}

#[cfg(desktop)]
async fn probe_state(window: &WebviewWindow) -> Option<serde_json::Value> {
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = Mutex::new(Some(tx));
    window
        .eval_with_callback(STATE_JS, move |raw| {
            if let Ok(mut guard) = tx.lock() {
                if let Some(sender) = guard.take() {
                    let _ = sender.send(raw);
                }
            }
        })
        .ok()?;
    let raw = tokio::time::timeout(Duration::from_secs(3), rx)
        .await
        .ok()?
        .ok()?;
    serde_json::from_str(&raw).ok()
}

#[cfg(desktop)]
fn text_of(value: &serde_json::Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(|item| item.as_str())
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(str::to_string)
}

#[cfg(desktop)]
fn finish_with_error(app: &AppHandle, window: &WebviewWindow, message: &str) {
    let _ = app.emit("siga://login-error", message.to_string());
    let _ = window.close();
}

#[cfg(desktop)]
async fn drive(app: AppHandle, email: String, password: String) {
    let started = Instant::now();
    let mut last_action = Instant::now() - Duration::from_secs(10);
    let mut unknown_since: Option<Instant> = None;
    let mut email_fills = 0u8;
    let mut password_fills = 0u8;
    let mut fallback = false;
    let mut asked_code = false;
    let mut code_sent_at: Option<Instant> = None;
    let mut last_number: Option<String> = None;
    let mut asked_push = false;
    let mut kmsi_clicks = 0u8;
    let mut reached_siga = false;

    loop {
        if CANCEL.load(Ordering::Relaxed) {
            if let Some(window) = app.get_webview_window(ASSIST_WINDOW_LABEL) {
                let _ = window.close();
            }
            break;
        }
        let Some(window) = app.get_webview_window(ASSIST_WINDOW_LABEL) else {
            break;
        };
        if started.elapsed() > MAX_DURATION {
            finish_with_error(&app, &window, "O tempo para entrar acabou. Tente de novo.");
            break;
        }
        tokio::time::sleep(TICK).await;

        let Ok(url) = window.url() else {
            continue;
        };

        if is_siga_app_url(&url) {
            if !reached_siga {
                reached_siga = true;
                let _ = app.emit("siga://assist-progress", "siga");
            }
            continue;
        }

        if fallback {
            continue;
        }

        let host = url.host_str().unwrap_or("").to_string();
        if !is_microsoft_host(&host) {
            let since = *unknown_since.get_or_insert_with(Instant::now);
            if since.elapsed() > UNKNOWN_LIMIT && !url.path().contains("applogin") {
                fallback = true;
                let _ = window.show();
                let _ = window.set_focus();
                let _ = app.emit(
                    "siga://assist-fallback",
                    "A página de login pediu algo que a Pauta não consegue fazer sozinho. Termine o login na janela que abriu.",
                );
            }
            continue;
        }

        let Some(state) = probe_state(&window).await else {
            continue;
        };
        let kind = state
            .get("kind")
            .and_then(|item| item.as_str())
            .unwrap_or("unknown")
            .to_string();

        if kind != "unknown" {
            unknown_since = None;
        }

        match kind.as_str() {
            "email" => {
                if text_of(&state, "error").is_some() {
                    finish_with_error(
                        &app,
                        &window,
                        "A Microsoft não reconheceu esse e-mail. Confira e tente de novo.",
                    );
                    break;
                }
                if last_action.elapsed() < Duration::from_millis(1800) {
                    continue;
                }
                if email_fills >= 2 {
                    fallback = true;
                    let _ = window.show();
                    let _ = window.set_focus();
                    let _ = app.emit(
                        "siga://assist-fallback",
                        "Não consegui enviar o e-mail automaticamente. Continue na janela que abriu.",
                    );
                    continue;
                }
                email_fills += 1;
                last_action = Instant::now();
                let _ = app.emit("siga://assist-progress", "email");
                let _ = window.eval(fill_js("input[name=\"loginfmt\"]", &email, "#idSIButton9"));
            }
            "password" => {
                if text_of(&state, "error").is_some() {
                    finish_with_error(
                        &app,
                        &window,
                        "A senha está incorreta. Confira e tente de novo.",
                    );
                    break;
                }
                if last_action.elapsed() < Duration::from_millis(1800) {
                    continue;
                }
                if password_fills >= 2 {
                    fallback = true;
                    let _ = window.show();
                    let _ = window.set_focus();
                    let _ = app.emit(
                        "siga://assist-fallback",
                        "Não consegui enviar a senha automaticamente. Continue na janela que abriu.",
                    );
                    continue;
                }
                password_fills += 1;
                last_action = Instant::now();
                let _ = app.emit("siga://assist-progress", "password");
                let _ = window.eval(fill_js("input[name=\"passwd\"]", &password, "#idSIButton9"));
            }
            "otc" => {
                let page_error = text_of(&state, "error");
                if let Some(code) = CODE.lock().ok().and_then(|mut guard| guard.take()) {
                    last_action = Instant::now();
                    code_sent_at = Some(Instant::now());
                    asked_code = true;
                    let _ = app.emit("siga://assist-progress", "verify");
                    let _ = window.eval(fill_js(
                        "input[name=\"otc\"]",
                        &code,
                        "#idSubmit_SAOTCC_Continue",
                    ));
                    continue;
                }
                let waiting_result = code_sent_at
                    .map(|at| at.elapsed() < Duration::from_secs(4))
                    .unwrap_or(false);
                if waiting_result {
                    continue;
                }
                if !asked_code || (page_error.is_some() && code_sent_at.is_some()) {
                    asked_code = true;
                    let wrong = code_sent_at.is_some() && page_error.is_some();
                    code_sent_at = None;
                    let _ = app.emit(
                        "siga://assist-challenge",
                        AssistChallenge {
                            kind: "code".to_string(),
                            number: None,
                            hint: text_of(&state, "hint"),
                            error: wrong
                                .then(|| "Código incorreto. Confira e tente de novo.".to_string()),
                        },
                    );
                }
            }
            "number" => {
                let number = text_of(&state, "number");
                if number.is_some() && number != last_number {
                    last_number = number.clone();
                    let _ = app.emit(
                        "siga://assist-challenge",
                        AssistChallenge {
                            kind: "number".to_string(),
                            number,
                            hint: None,
                            error: None,
                        },
                    );
                }
            }
            "push" => {
                if !asked_push {
                    asked_push = true;
                    let _ = app.emit(
                        "siga://assist-challenge",
                        AssistChallenge {
                            kind: "push".to_string(),
                            number: None,
                            hint: None,
                            error: None,
                        },
                    );
                }
            }
            "kmsi" => {
                if last_action.elapsed() >= Duration::from_millis(1800) && kmsi_clicks < 3 {
                    kmsi_clicks += 1;
                    last_action = Instant::now();
                    let _ = window.eval(
                        "(document.querySelector('#idBtn_Back')||document.querySelector('#idSIButton9'))?.click()",
                    );
                }
            }
            "proofs" => {
                fallback = true;
                let _ = window.show();
                let _ = window.set_focus();
                let _ = app.emit(
                    "siga://assist-fallback",
                    "A Microsoft pediu para escolher o método de verificação. Escolha na janela que abriu.",
                );
            }
            _ => {
                let since = *unknown_since.get_or_insert_with(Instant::now);
                if since.elapsed() > UNKNOWN_LIMIT {
                    fallback = true;
                    let _ = window.show();
                    let _ = window.set_focus();
                    let _ = app.emit(
                        "siga://assist-fallback",
                        "A página de login pediu algo que a Pauta não consegue fazer sozinho. Termine o login na janela que abriu.",
                    );
                }
            }
        }
    }

    if let Ok(mut guard) = CODE.lock() {
        *guard = None;
    }
    ACTIVE.store(false, Ordering::Relaxed);
    let state = app.state::<AppState>();
    if !state.is_logging_in() {
        let _ = app.emit("siga://login-closed", ());
    }
}

#[tauri::command]
pub fn login_assist_supported() -> bool {
    cfg!(desktop)
}

#[tauri::command]
pub async fn login_credentials(
    app: AppHandle,
    email: String,
    password: String,
) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let email = email.trim().to_string();
        if !valid_email(&email) {
            return Err("Digite o e-mail completo da sua conta Microsoft.".to_string());
        }
        if !email_de_aluno(&email) {
            return Err(ERRO_DOMINIO_ALUNO.to_string());
        }
        if password.is_empty() || password.len() > 256 {
            return Err("Digite a senha da sua conta Microsoft.".to_string());
        }
        if app.state::<AppState>().is_logging_in() || ACTIVE.swap(true, Ordering::Relaxed) {
            return Err("O login já está em andamento.".to_string());
        }
        CANCEL.store(false, Ordering::Relaxed);
        if let Ok(mut guard) = CODE.lock() {
            *guard = None;
        }
        if let Some(window) = app.get_webview_window(ASSIST_WINDOW_LABEL) {
            let _ = window.close();
        }
        if let Err(error) = build_login_window(&app, ASSIST_WINDOW_LABEL, false, true) {
            ACTIVE.store(false, Ordering::Relaxed);
            return Err(error);
        }
        tauri::async_runtime::spawn(drive(app, email, password));
        Ok(())
    }

    #[cfg(mobile)]
    {
        let _ = (app, email, password);
        Err("Neste aparelho o login é feito pela página do SIGA.".to_string())
    }
}

#[tauri::command]
pub fn login_submit_code(code: String) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let Some(code) = clean_code(&code) else {
            return Err("Digite apenas os números do código.".to_string());
        };
        if !ACTIVE.load(Ordering::Relaxed) {
            return Err("Não há login em andamento.".to_string());
        }
        if let Ok(mut guard) = CODE.lock() {
            *guard = Some(code);
        }
        Ok(())
    }

    #[cfg(mobile)]
    {
        let _ = code;
        Err("Neste aparelho o login é feito pela página do SIGA.".to_string())
    }
}

#[tauri::command]
pub fn login_assist_cancel(app: AppHandle) {
    crate::login::CANCEL_LOGIN.store(true, std::sync::atomic::Ordering::Relaxed);
    #[cfg(desktop)]
    {
        if let Some(window) = app.get_webview_window("siga-login") {
            let _ = window.close();
        }
        CANCEL.store(true, Ordering::Relaxed);
        if let Some(window) = app.get_webview_window(ASSIST_WINDOW_LABEL) {
            let _ = window.close();
        }
    }

    #[cfg(mobile)]
    {
        let _ = app;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_email_shape() {
        assert!(valid_email("aluno@fatec.sp.gov.br"));
        assert!(valid_email("  aluno@etec.sp.gov.br "));
        assert!(!valid_email("aluno"));
        assert!(!valid_email("@fatec.sp.gov.br"));
        assert!(!valid_email("aluno@fatec"));
        assert!(!valid_email("a luno@fatec.sp.gov.br"));
    }

    #[test]
    fn only_trusts_microsoft_login_hosts() {
        assert!(email_de_aluno("maria.silva@aluno.cps.sp.gov.br"));
        assert!(email_de_aluno("  Maria.Silva@ALUNO.CPS.SP.GOV.BR "));
        assert!(!email_de_aluno("maria@cps.sp.gov.br"));
        assert!(!email_de_aluno("maria@gmail.com"));
        assert!(!email_de_aluno("@aluno.cps.sp.gov.br"));
        assert!(!email_de_aluno("maria@aluno.cps.sp.gov.br.evil.test"));
        assert!(!email_de_aluno("a@b@aluno.cps.sp.gov.br"));
        assert!(is_microsoft_host("login.microsoftonline.com"));
        assert!(!is_microsoft_host("login.microsoftonline.com.evil.test"));
        assert!(!is_microsoft_host("evil.test"));
        assert!(!is_microsoft_host("siga.cps.sp.gov.br"));
    }

    #[test]
    fn cleans_verification_codes() {
        assert_eq!(clean_code("123 456"), Some("123456".to_string()));
        assert_eq!(clean_code("12"), None);
        assert_eq!(clean_code("12a456"), None);
    }
}
