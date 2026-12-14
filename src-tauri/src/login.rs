use crate::session::{APP_URL, AppState, CapturedCookie, LOGIN_URL, SessionStatus, probe_session};
use std::collections::HashMap;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use url::Url;

#[cfg(desktop)]
use crate::session::LOGIN_USER_AGENT;
#[cfg(desktop)]
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
#[cfg(desktop)]
use tauri::{WebviewUrl, WebviewWindowBuilder, webview::PageLoadEvent};

#[cfg(desktop)]
const COOKIE_CLEANUP_SCRIPT: &str = r#"
(function () {
  try {
    var parts = document.cookie.split(";");
    for (var index = 0; index < parts.length; index++) {
      var name = parts[index].split("=")[0].trim();
      if (name.indexOf("capc_") === 0 || name.indexOf("capn_") === 0) {
        document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
      }
    }
  } catch (error) {}
})();
"#;

const DOMAIN_GUARD_JS: &str = r#"(function () {
  if (window.__pautaGuard) { return; }
  window.__pautaGuard = true;
  var DOMINIO = "@aluno.cps.sp.gov.br";
  var AVISO = "Só é possível entrar com o e-mail de aluno (@aluno.cps.sp.gov.br).";
  function valido(valor) {
    var v = String(valor || "").trim().toLowerCase();
    var i = v.lastIndexOf(DOMINIO);
    return i > 0 && i === v.length - DOMINIO.length && v.indexOf("@") === i;
  }
  function campo() { return document.querySelector('input[name="loginfmt"], input[type="email"]'); }
  function mostrar(alvo) {
    var aviso = document.getElementById("pauta-aviso-dominio");
    if (!aviso) {
      aviso = document.createElement("div");
      aviso.id = "pauta-aviso-dominio";
      aviso.setAttribute("role", "alert");
      aviso.style.cssText = "margin:10px 0;padding:10px 12px;border-radius:8px;background:#FCEBDD;color:#9A3412;font:600 13px/1.4 system-ui,sans-serif";
      aviso.textContent = AVISO;
      var ref = alvo || campo();
      if (ref && ref.parentNode) { ref.parentNode.insertBefore(aviso, ref.nextSibling); }
      else { document.body.insertBefore(aviso, document.body.firstChild); }
    }
  }
  function bloquear(evento, alvo) {
    evento.preventDefault();
    evento.stopImmediatePropagation();
    mostrar(alvo);
  }
  function campoInvalido() {
    var c = campo();
    return c && c.offsetParent !== null && c.value && !valido(c.value) ? c : null;
  }
  document.addEventListener("click", function (evento) {
    var botao = evento.target.closest && evento.target.closest('#idSIButton9, input[type="submit"], button[type="submit"]');
    if (botao) {
      var c = campoInvalido();
      if (c) { bloquear(evento, c); return; }
    }
    var conta = evento.target.closest && evento.target.closest('[role="button"], [role="listitem"], .table, .tile');
    if (conta && /@/.test(conta.textContent || "")) {
      var achado = (conta.textContent || "").match(/[^\s@]+@[^\s@]+/);
      if (achado && !valido(achado[0])) { bloquear(evento, conta); }
    }
  }, true);
  document.addEventListener("keydown", function (evento) {
    if (evento.key === "Enter" && campoInvalido()) { bloquear(evento, campo()); }
  }, true);
  document.addEventListener("submit", function (evento) {
    if (campoInvalido()) { bloquear(evento, campo()); }
  }, true);
})();"#;

fn is_microsoft_url(url: &Url) -> bool {
    url.host_str()
        .is_some_and(crate::login_assist::is_microsoft_host)
}

#[cfg(desktop)]
const LOGIN_WINDOW_LABEL: &str = "siga-login";

pub(crate) static CANCEL_LOGIN: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

static LAST_LOGIN_ERROR: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

#[allow(dead_code)]
fn stash_login_error(message: &str) {
    if let Ok(mut guard) = LAST_LOGIN_ERROR.lock() {
        *guard = Some(message.to_string());
    }
}

#[tauri::command]
pub fn take_login_error() -> Option<String> {
    LAST_LOGIN_ERROR
        .lock()
        .ok()
        .and_then(|mut guard| guard.take())
}

#[allow(dead_code)]
const ERROR_PROBE_JS: &str = r#"(function (appHost) {
  try {
    if (location.hostname === appHost) {
      return { msg: '', aad: '', title: '', bad: false };
    }
    var q = function (s) {
      var e = document.querySelector(s);
      return e && e.offsetParent !== null ? (e.innerText || '').trim() : '';
    };
    var title = (document.title || '').trim();
    var msg = q('#usernameError') || q('#passwordError') || q('#service_exception_message') ||
      q('#errorDescription') || q('#ErrorDescription') || q('.ErrorViewer');
    var body = ((document.body && document.body.innerText) || '').slice(0, 4000);
    var aad = body.match(/AADSTS\d{4,}/);
    var bad = /(^|\D)(4\d\d|5\d\d)(\D|$)|erro|error|unavailable|indispon|manuten|bad gateway|timeout|n[ãa]o dispon[íi]vel|not available|net::err/i.test(title);
    return { msg: msg || '', aad: aad ? aad[0] : '', title: title, bad: bad };
  } catch (e) {
    return { msg: '', aad: '', title: '', bad: false };
  }
})"#;

#[allow(dead_code)]
fn cancel_button_js(app_url: &str) -> String {
    let url = serde_json::to_string(app_url).unwrap_or_else(|_| "\"\"".to_string());
    let host = Url::parse(app_url)
        .ok()
        .and_then(|parsed| parsed.host_str().map(str::to_string))
        .unwrap_or_default();
    let host = serde_json::to_string(&host).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        "(function(u,h){{if(location.hostname===h||document.getElementById('__discens_cancel'))return;\
         var b=document.createElement('button');b.id='__discens_cancel';b.type='button';\
         b.textContent='← Voltar à Pauta';\
         b.style.cssText='position:fixed;z-index:2147483647;left:50%;bottom:calc(18px + env(safe-area-inset-bottom,0px));\
         transform:translateX(-50%);padding:13px 22px;border-radius:999px;border:1px solid rgba(0,0,0,.18);\
         background:#fff;color:#1a1a1a;font:600 15px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.28)';\
         b.onclick=function(){{location.href=u;}};\
         (document.body||document.documentElement).appendChild(b);}})({url},{host})"
    )
}

#[allow(dead_code)]
fn describe_page_error(value: &serde_json::Value) -> Option<String> {
    let text = |key: &str| {
        value
            .get(key)
            .and_then(|item| item.as_str())
            .map(str::trim)
            .filter(|item| !item.is_empty())
            .map(str::to_string)
    };
    if let Some(code) = text("aad") {
        return Some(format!("A Microsoft recusou o login ({code})."));
    }
    if let Some(message) = text("msg") {
        let short: String = message.chars().take(140).collect();
        return Some(format!("A página de login informou: {short}"));
    }
    if value.get("bad").and_then(|item| item.as_bool()) == Some(true) {
        let title = text("title").unwrap_or_default();
        let short: String = title.chars().take(80).collect();
        return Some(if short.is_empty() {
            "A página de login não carregou. O SIGA pode estar fora do ar.".to_string()
        } else {
            format!("A página de login não carregou ({short}). O SIGA pode estar fora do ar.")
        });
    }
    None
}

#[allow(dead_code)]
async fn probe_page_error(window: &WebviewWindow, app_host: &str) -> Option<String> {
    let host = serde_json::to_string(app_host).unwrap_or_else(|_| "\"\"".to_string());
    let script = format!("{ERROR_PROBE_JS}({host})");
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = std::sync::Mutex::new(Some(tx));
    window
        .eval_with_callback(script, move |raw| {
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
    let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    describe_page_error(&value)
}

pub(crate) fn is_siga_app_url(url: &Url) -> bool {
    url.host_str() == Some("siga.cps.sp.gov.br")
        && url.path().starts_with("/sigaaluno/")
        && !url.path().contains("applogin")
        && !url.path().contains("login")
}

#[cfg(desktop)]
pub(crate) fn build_login_window(
    app: &AppHandle,
    label: &str,
    visible: bool,
    handle_app_page: bool,
) -> Result<WebviewWindow, String> {
    let login_url = Url::parse(LOGIN_URL).map_err(|error| error.to_string())?;
    let app_handle = app.clone();
    let auto_clicked = Arc::new(AtomicBool::new(false));

    WebviewWindowBuilder::new(app, label, WebviewUrl::External(login_url))
        .title("Entrar no SIGA")
        .inner_size(520.0, 780.0)
        .min_inner_size(420.0, 620.0)
        .center()
        .visible(visible)
        .focused(visible)
        .user_agent(LOGIN_USER_AGENT)
        .initialization_script(COOKIE_CLEANUP_SCRIPT)
        .on_page_load(move |window, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            if is_microsoft_url(payload.url()) {
                let _ = window.eval(DOMAIN_GUARD_JS);
                return;
            }
            if payload.url().path().contains("applogin") {
                if !auto_clicked.swap(true, Ordering::Relaxed) {
                    let _ = window.eval(
                        "document.querySelector('[onclick*=\"bootstrapclick(\\'LOGIN\\')\"]')?.click()",
                    );
                }
                return;
            }
            if !handle_app_page || !is_siga_app_url(payload.url()) {
                return;
            }

            let app = app_handle.clone();
            tauri::async_runtime::spawn(async move {
                let _ = attempt_login(&app, &window, true, false).await;
            });
        })
        .build()
        .map_err(|error| format!("Nao foi possivel abrir a janela de login: {error}"))
}

#[cfg(desktop)]
fn show_login_window(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LOGIN_WINDOW_LABEL) {
        let _ = window.show();
        let _ = window.set_focus();
        return Ok(());
    }

    let window = build_login_window(app, LOGIN_WINDOW_LABEL, true, true)?;
    let app_handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            let state = app_handle.state::<AppState>();
            state.set_logging_in(false);
            let _ = app_handle.emit("siga://login-closed", ());
        }
    });

    Ok(())
}

#[cfg(desktop)]
async fn attempt_login(
    app: &AppHandle,
    window: &WebviewWindow,
    emit_events: bool,
    close_on_error: bool,
) -> Result<SessionStatus, String> {
    let state = app.state::<AppState>();
    if state.is_logging_in() {
        return Err("O login ja esta sendo processado.".to_string());
    }
    state.set_logging_in(true);

    let result = login_loop(app, window).await;
    state.set_logging_in(false);

    match result {
        Ok(status) => {
            if emit_events {
                let _ = app.emit("siga://login-success", status.clone());
            }
            let _ = window.close();
            Ok(status)
        }
        Err(error) => {
            if emit_events {
                let _ = app.emit("siga://login-error", error.clone());
            }
            if close_on_error {
                let _ = window.close();
            }
            Err(error)
        }
    }
}

async fn login_loop(app: &AppHandle, window: &WebviewWindow) -> Result<SessionStatus, String> {
    let state = app.state::<AppState>();
    let mut last_error = "Nao foi possivel confirmar a sessao.".to_string();

    for attempt in 0..4 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(900)).await;
        }

        let cookies = match capture_cookies_async(window.clone()).await {
            Ok(cookies) => cookies,
            Err(error) => {
                last_error = error;
                continue;
            }
        };

        if cookies.is_empty() {
            last_error = "Nenhum cookie do SIGA foi encontrado ainda.".to_string();
            continue;
        }

        eprintln!("login: {} cookies capturados", cookies.len());
        state.stage_cookies(cookies);

        match probe_session(state.inner()).await {
            Ok(probe) if probe.looks_authenticated => {
                eprintln!(
                    "login: sessao validada status={} url={} bytes={}",
                    probe.status, probe.final_url, probe.bytes
                );
                if let Err(error) = state.persist_current() {
                    eprintln!("login: falha ao persistir cookies: {error}");
                }
                return Ok(state.status());
            }
            Ok(probe) => {
                eprintln!(
                    "login: sessao nao autenticada status={} url={} title={:?} bytes={} msg={}",
                    probe.status, probe.final_url, probe.title, probe.bytes, probe.message
                );
                last_error = probe.message;
            }
            Err(error) => {
                eprintln!("login: falha ao validar sessao: {error}");
                last_error = error;
            }
        }
    }

    Err(last_error)
}

async fn capture_cookies_async(window: WebviewWindow) -> Result<Vec<CapturedCookie>, String> {
    tauri::async_runtime::spawn_blocking(move || capture_cookies(&window))
        .await
        .map_err(|error| format!("Falha ao ler os cookies: {error}"))?
}

fn capture_cookies(window: &WebviewWindow) -> Result<Vec<CapturedCookie>, String> {
    let url = Url::parse(APP_URL).map_err(|error| error.to_string())?;
    let mut cookies = window
        .cookies_for_url(url)
        .map_err(|error| format!("Falha ao ler os cookies da sessao: {error}"))?;

    if cookies.is_empty() {
        cookies = window
            .cookies()
            .map_err(|error| format!("Falha ao ler os cookies da janela: {error}"))?;
        cookies.retain(|cookie| crate::session::is_siga_cookie_domain(cookie.domain()));
    }

    let mut unique = HashMap::new();
    for cookie in cookies {
        let name = cookie.name().to_string();
        let domain = cookie.domain().map(str::to_string);
        let path = cookie.path().map(str::to_string);
        unique.insert(
            (name.clone(), domain.clone(), path.clone()),
            CapturedCookie {
                name,
                value: cookie.value().to_string(),
                domain,
                path,
            },
        );
    }

    let mut cookies = unique.into_values().collect::<Vec<_>>();
    cookies.sort_by(|left, right| {
        (&left.name, &left.domain, &left.path).cmp(&(&right.name, &right.domain, &right.path))
    });
    Ok(cookies)
}

#[cfg(mobile)]
async fn start_mobile_login(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "A janela principal nao esta disponivel.".to_string())?;
    let state = app.state::<AppState>();

    if state.is_logging_in() {
        return Err("O login ja esta sendo processado.".to_string());
    }

    let app_url = window
        .url()
        .map_err(|error| format!("Nao foi possivel identificar a janela do app: {error}"))?
        .to_string();
    let login_url = Url::parse(LOGIN_URL).map_err(|error| error.to_string())?;

    state.set_logging_in(true);
    if let Err(error) = window.navigate(login_url) {
        state.set_logging_in(false);
        return Err(format!("Nao foi possivel abrir o login do SIGA: {error}"));
    }

    tauri::async_runtime::spawn(async move {
        let state = app.state::<AppState>();
        let app_host = Url::parse(&app_url)
            .ok()
            .and_then(|parsed| parsed.host_str().map(str::to_string))
            .unwrap_or_default();
        CANCEL_LOGIN.store(false, std::sync::atomic::Ordering::Relaxed);
        let mut left_app = false;
        let mut cancelled = false;
        let mut error_hits = 0u8;
        let mut blank_hits = 0u8;
        let mut login_clicks = 0;
        let mut last_error = "Nao foi possivel confirmar a sessao.".to_string();
        let mut success = None;

        tokio::time::sleep(Duration::from_millis(800)).await;

        for _ in 0..900 {
            if CANCEL_LOGIN.load(std::sync::atomic::Ordering::Relaxed) {
                cancelled = true;
                last_error = "Login cancelado.".to_string();
                break;
            }
            let Some(window) = app.get_webview_window("main") else {
                last_error = "A janela principal foi fechada.".to_string();
                break;
            };
            let Ok(current) = window.url() else {
                tokio::time::sleep(Duration::from_millis(500)).await;
                continue;
            };

            if current.as_str() != app_url.as_str() {
                left_app = true;
            }
            if left_app && current.as_str() == app_url.as_str() {
                cancelled = true;
                last_error = "Login cancelado.".to_string();
                break;
            }

            if is_microsoft_url(&current) {
                let _ = window.eval(DOMAIN_GUARD_JS);
            }

            if left_app && !is_siga_app_url(&current) {
                let _ = window.eval(cancel_button_js(&app_url));

                if !matches!(current.scheme(), "http" | "https") {
                    blank_hits += 1;
                    if blank_hits >= 6 {
                        last_error =
                            "A página de login não carregou. O SIGA pode estar fora do ar."
                                .to_string();
                        break;
                    }
                } else {
                    blank_hits = 0;
                    match probe_page_error(&window, &app_host).await {
                        Some(message) => {
                            error_hits += 1;
                            if error_hits >= 2 {
                                last_error = message;
                                break;
                            }
                        }
                        None => error_hits = 0,
                    }
                }
            }

            if current.path().contains("applogin") && login_clicks < 20 {
                login_clicks += 1;
                let _ = window.eval(
                    "window.open = function (url) { if (url) { window.location.assign(url); } return window; }; \
                     document.querySelector('[onclick*=\"bootstrapclick\"]')?.click()",
                );
            }

            if is_siga_app_url(&current) {
                match login_loop(&app, &window).await {
                    Ok(status) => {
                        success = Some(status);
                        break;
                    }
                    Err(error) => last_error = error,
                }
            }

            tokio::time::sleep(Duration::from_millis(500)).await;
        }

        state.set_logging_in(false);

        if success.is_none() && !cancelled {
            stash_login_error(&last_error);
        }

        if let Some(window) = app.get_webview_window("main") {
            if let Ok(url) = Url::parse(&app_url) {
                let _ = window.navigate(url);
            }
        }

        match success {
            Some(status) => {
                let _ = app.emit("siga://login-success", status);
            }
            None if cancelled => {
                let _ = app.emit("siga://login-closed", ());
            }
            None => {
                let _ = app.emit("siga://login-error", last_error);
            }
        }
    });

    Ok(())
}

#[tauri::command]
pub async fn open_login(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        show_login_window(&app)
    }

    #[cfg(mobile)]
    {
        start_mobile_login(app).await
    }
}

#[tauri::command]
pub async fn renew_session(app: AppHandle) -> Result<SessionStatus, String> {
    #[cfg(desktop)]
    {
        let state = app.state::<AppState>();
        if state.cookie_count() == 0 {
            return Err("Nenhuma sessao salva para renovar.".to_string());
        }
        if state.is_logging_in() {
            return Err("O login ja esta sendo processado.".to_string());
        }

        match probe_session(state.inner()).await {
            Ok(probe) if probe.looks_authenticated => Ok(state.status()),
            Ok(_) => {
                state.clear();
                Err("A sessao salva expirou. Entre novamente.".to_string())
            }
            Err(error) => Err(format!(
                "Nao foi possivel verificar a sessao salva: {error}"
            )),
        }
    }

    #[cfg(mobile)]
    {
        let state = app.state::<AppState>();
        if state.cookie_count() == 0 {
            return Err("Nenhuma sessao salva para renovar.".to_string());
        }
        let probe = probe_session(state.inner()).await?;
        if probe.looks_authenticated {
            Ok(state.status())
        } else {
            Err("A sessao do SIGA expirou. Entre novamente.".to_string())
        }
    }
}
