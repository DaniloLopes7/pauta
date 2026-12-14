use crate::secrets;
use chrono::{DateTime, Utc};
use reqwest::cookie::Jar;
use serde::{Deserialize, Serialize};
use std::sync::{
    Arc, Mutex, RwLock,
    atomic::{AtomicBool, Ordering},
};
use std::time::Duration;
use tokio::sync::{Mutex as AsyncMutex, MutexGuard};
use url::Url;

pub const APP_URL: &str = "https://siga.cps.sp.gov.br/sigaaluno/app.aspx";
pub const LOGIN_URL: &str = "https://siga.cps.sp.gov.br/sigaaluno/applogin.aspx";
pub const LOGIN_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15";
const KEYRING_SERVICE: &str = "app.pauta";
const KEYRING_USER: &str = "siga-session";

static SIGA_IO: AsyncMutex<()> = AsyncMutex::const_new(());

pub async fn lock_siga_io() -> MutexGuard<'static, ()> {
    SIGA_IO.lock().await
}

#[derive(Clone, Serialize, Deserialize)]
pub struct CapturedCookie {
    pub name: String,
    pub value: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub domain: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub checked_at: String,
    pub status: u16,
    pub final_url: String,
    pub title: Option<String>,
    pub bytes: usize,
    pub looks_authenticated: bool,
    pub message: String,
}

#[derive(Default)]
struct SessionData {
    cookies: Vec<CapturedCookie>,
    captured_at: Option<DateTime<Utc>>,
    probe: Option<ProbeResult>,
}

struct HttpSession {
    client: reqwest::Client,
    jar: Arc<Jar>,
}

pub struct AppState {
    session: Mutex<SessionData>,
    http: RwLock<HttpSession>,
    login_in_progress: AtomicBool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStatus {
    pub logged_in: bool,
    pub cookie_count: usize,
    pub cookie_names: Vec<String>,
    pub captured_at: Option<String>,
    pub persisted: bool,
    pub probe: Option<ProbeResult>,
}

fn build_http() -> HttpSession {
    let jar = Arc::new(Jar::default());
    let client = reqwest::Client::builder()
        .user_agent(LOGIN_USER_AGENT)
        .cookie_provider(jar.clone())
        .timeout(Duration::from_secs(45))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .expect("falha ao criar o cliente HTTP");

    HttpSession { client, jar }
}

fn cookie_url(cookie: &CapturedCookie) -> Option<Url> {
    let domain = cookie.domain.as_deref()?.trim().trim_start_matches('.');
    if domain.is_empty() {
        return None;
    }
    let path = cookie
        .path
        .as_deref()
        .map(str::trim)
        .filter(|path| path.starts_with('/'))
        .unwrap_or("/");
    Url::parse(&format!("https://{domain}{path}")).ok()
}

fn apply_cookies(jar: &Jar, cookies: &[CapturedCookie]) {
    let fallback = Url::parse("https://siga.cps.sp.gov.br/").ok();
    for cookie in cookies {
        let Some(url) = cookie_url(cookie).or_else(|| fallback.clone()) else {
            continue;
        };
        let mut value = format!("{}={}", cookie.name, cookie.value);
        if let Some(path) = cookie
            .path
            .as_deref()
            .map(str::trim)
            .filter(|path| path.starts_with('/'))
        {
            value.push_str("; Path=");
            value.push_str(path);
        }
        if let Some(domain) = cookie
            .domain
            .as_deref()
            .map(str::trim)
            .filter(|domain| domain.starts_with('.'))
        {
            value.push_str("; Domain=");
            value.push_str(domain);
        }
        jar.add_cookie_str(&value, &url);
    }
}

impl AppState {
    pub fn new() -> Self {
        Self {
            session: Mutex::new(SessionData::default()),
            http: RwLock::new(build_http()),
            login_in_progress: AtomicBool::new(false),
        }
    }

    pub fn client(&self) -> reqwest::Client {
        self.http
            .read()
            .expect("cliente HTTP indisponivel")
            .client
            .clone()
    }

    pub fn restore_persisted(&self) -> bool {
        let cookies = match load_persisted_cookies() {
            Ok(Some(cookies)) => cookies,
            Ok(None) => return false,
            Err(error) => {
                eprintln!("sessao: falha ao restaurar cookies: {error}");
                return false;
            }
        };
        if cookies.is_empty() {
            return false;
        }
        eprintln!("sessao: {} cookies restaurados", cookies.len());

        let jar = self
            .http
            .read()
            .expect("cliente HTTP indisponivel")
            .jar
            .clone();
        apply_cookies(&jar, &cookies);

        let mut session = self.session.lock().expect("sessao indisponivel");
        session.cookies = cookies;
        session.captured_at = Some(Utc::now());
        session.probe = None;
        true
    }

    pub fn stage_cookies(&self, cookies: Vec<CapturedCookie>) -> SessionStatus {
        {
            let jar = self
                .http
                .read()
                .expect("cliente HTTP indisponivel")
                .jar
                .clone();
            apply_cookies(&jar, &cookies);
        }

        let mut session = self.session.lock().expect("sessao indisponivel");
        session.cookies = cookies;
        session.captured_at = Some(Utc::now());
        session.probe = None;
        drop(session);

        self.status()
    }

    pub fn persist_current(&self) -> Result<(), String> {
        let cookies = self
            .session
            .lock()
            .expect("sessao indisponivel")
            .cookies
            .clone();
        if cookies.is_empty() {
            return Ok(());
        }
        persist_cookies(&cookies)
    }

    pub fn set_probe(&self, probe: ProbeResult) {
        let mut session = self.session.lock().expect("sessao indisponivel");
        session.probe = Some(probe);
    }

    pub fn cookie_count(&self) -> usize {
        self.session
            .lock()
            .expect("sessao indisponivel")
            .cookies
            .len()
    }

    pub fn clear(&self) {
        {
            let mut session = self.session.lock().expect("sessao indisponivel");
            *session = SessionData::default();
        }
        {
            let mut http = self.http.write().expect("cliente HTTP indisponivel");
            *http = build_http();
        }
        let _ = clear_persisted_cookies();
    }

    pub fn status(&self) -> SessionStatus {
        let session = self.session.lock().expect("sessao indisponivel");
        SessionStatus {
            logged_in: session
                .probe
                .as_ref()
                .map(|probe| probe.looks_authenticated)
                .unwrap_or(false),
            cookie_count: session.cookies.len(),
            cookie_names: session
                .cookies
                .iter()
                .map(|cookie| cookie.name.clone())
                .collect(),
            captured_at: session.captured_at.map(|date| date.to_rfc3339()),
            persisted: has_persisted_cookies(),
            probe: session.probe.clone(),
        }
    }

    pub fn is_logging_in(&self) -> bool {
        self.login_in_progress.load(Ordering::SeqCst)
    }

    pub fn set_logging_in(&self, value: bool) {
        self.login_in_progress.store(value, Ordering::SeqCst);
    }
}

fn persist_cookies(cookies: &[CapturedCookie]) -> Result<(), String> {
    let payload = serde_json::to_string(cookies).map_err(|error| error.to_string())?;
    secrets::save(KEYRING_SERVICE, KEYRING_USER, &payload)
}

fn load_persisted_cookies() -> Result<Option<Vec<CapturedCookie>>, String> {
    match secrets::load_migrating(KEYRING_SERVICE, KEYRING_USER)? {
        Some(payload) => {
            let cookies = serde_json::from_str(&payload).map_err(|error| error.to_string())?;
            Ok(Some(cookies))
        }
        None => Ok(None),
    }
}

fn clear_persisted_cookies() -> Result<(), String> {
    secrets::clear_all(KEYRING_SERVICE, KEYRING_USER)
}

fn has_persisted_cookies() -> bool {
    matches!(load_persisted_cookies(), Ok(Some(cookies)) if !cookies.is_empty())
}

pub async fn probe_session(state: &AppState) -> Result<ProbeResult, String> {
    let _guard = lock_siga_io().await;
    if state.cookie_count() == 0 {
        return Err("Nenhum cookie de sessao capturado.".to_string());
    }

    let response = state
        .client()
        .get(APP_URL)
        .header(reqwest::header::REFERER, LOGIN_URL)
        .header(
            reqwest::header::ACCEPT,
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        )
        .header(reqwest::header::ACCEPT_LANGUAGE, "pt-BR,pt;q=0.9,en;q=0.8")
        .send()
        .await
        .map_err(|error| format!("Falha ao consultar o SIGA: {error}"))?;

    let status = response.status().as_u16();
    let final_url = response.url().to_string();
    let body = response
        .text()
        .await
        .map_err(|error| format!("Falha ao ler a resposta do SIGA: {error}"))?;
    let bytes = body.len();
    let title = extract_title(&body);
    let looks_authenticated = status == 200
        && !final_url.contains("applogin")
        && !final_url.contains("login.aspx")
        && title.as_deref() != Some("applogin")
        && !body.contains("Ingressar no sistema");

    let message = if looks_authenticated {
        "Sessao autenticada e resposta recebida do SIGA.".to_string()
    } else if final_url.contains("applogin") || final_url.contains("login.aspx") {
        "O SIGA redirecionou para a tela de login. A sessao ainda nao esta autenticada.".to_string()
    } else if status != 200 {
        format!("O SIGA respondeu com HTTP {status}.")
    } else {
        "A resposta nao parece ser a area autenticada do aluno.".to_string()
    };

    let probe = ProbeResult {
        checked_at: Utc::now().to_rfc3339(),
        status,
        final_url,
        title,
        bytes,
        looks_authenticated,
        message,
    };

    state.set_probe(probe.clone());
    Ok(probe)
}

fn extract_title(html: &str) -> Option<String> {
    let document = scraper::Html::parse_document(html);
    let selector = scraper::Selector::parse("title").ok()?;
    document
        .select(&selector)
        .next()
        .map(|element| element.text().collect::<String>().trim().to_string())
        .filter(|title| !title.is_empty())
}

#[tauri::command]
pub fn get_status(state: tauri::State<'_, AppState>) -> SessionStatus {
    state.status()
}

#[tauri::command]
pub async fn check_session(state: tauri::State<'_, AppState>) -> Result<SessionStatus, String> {
    probe_session(state.inner()).await?;
    Ok(state.status())
}

pub(crate) fn is_siga_cookie_domain(domain: Option<&str>) -> bool {
    let Some(domain) = domain else {
        return false;
    };
    let domain = domain.trim_start_matches('.').to_ascii_lowercase();
    domain == "siga.cps.sp.gov.br"
        || domain.ends_with(".siga.cps.sp.gov.br")
        || domain == "cps.sp.gov.br"
}

fn clear_siga_cookies(window: &tauri::WebviewWindow) -> Result<usize, String> {
    let mut cookies = match Url::parse(LOGIN_URL)
        .map_err(|error| error.to_string())
        .and_then(|url| {
            window
                .cookies_for_url(url)
                .map_err(|error| error.to_string())
        }) {
        Ok(cookies) => cookies,
        Err(_) => window
            .cookies()
            .map_err(|error| format!("ler cookies da janela: {error}"))?,
    };

    cookies.retain(|cookie| is_siga_cookie_domain(cookie.domain()));

    let mut removed = 0;
    for cookie in cookies {
        window
            .delete_cookie(cookie)
            .map_err(|error| format!("apagar cookie da janela: {error}"))?;
        removed += 1;
    }
    Ok(removed)
}

pub async fn logout_inner(
    app: &tauri::AppHandle,
    state: &AppState,
) -> Result<SessionStatus, String> {
    use tauri::{Emitter, Manager};

    let mut removed = 0;
    for label in ["main", "siga-login", "siga-login-auto"] {
        if let Some(count) = app
            .get_webview_window(label)
            .and_then(|window| clear_siga_cookies(&window).ok())
        {
            removed += count;
        }
    }

    for label in ["siga-login", "siga-login-auto"] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.close();
        }
    }

    state.clear();
    crate::chat::limpar_pendentes();
    if removed == 0 {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.clear_all_browsing_data();
        }
    }
    tokio::time::sleep(Duration::from_millis(if removed == 0 { 500 } else { 100 })).await;

    let _ = app.emit("siga://session-cleared", ());
    Ok(state.status())
}

#[tauri::command]
pub async fn logout(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<SessionStatus, String> {
    logout_inner(&app, state.inner()).await
}

#[cfg(test)]
mod tests {
    use super::{CapturedCookie, apply_cookies, cookie_url, is_siga_cookie_domain};
    use reqwest::cookie::{CookieStore, Jar};
    use url::Url;

    fn cookie(domain: Option<&str>, path: Option<&str>) -> CapturedCookie {
        CapturedCookie {
            name: "s".to_string(),
            value: "1".to_string(),
            domain: domain.map(str::to_string),
            path: path.map(str::to_string),
        }
    }

    #[test]
    fn matches_only_siga_cookie_domains() {
        assert!(is_siga_cookie_domain(Some("siga.cps.sp.gov.br")));
        assert!(is_siga_cookie_domain(Some(".siga.cps.sp.gov.br")));
        assert!(is_siga_cookie_domain(Some("cps.sp.gov.br")));
        assert!(is_siga_cookie_domain(Some(".cps.sp.gov.br")));
        assert!(!is_siga_cookie_domain(Some("notsiga.cps.sp.gov.br")));
        assert!(!is_siga_cookie_domain(Some("example.com")));
        assert!(!is_siga_cookie_domain(None));
    }

    #[test]
    fn cookie_url_uses_domain_and_path() {
        let url = cookie_url(&cookie(Some(".siga.cps.sp.gov.br"), Some("/sigaaluno")));
        assert_eq!(
            url.map(|url| url.to_string()),
            Some("https://siga.cps.sp.gov.br/sigaaluno".to_string())
        );
        assert!(cookie_url(&cookie(None, None)).is_none());
        assert!(cookie_url(&cookie(Some("   "), None)).is_none());
        assert_eq!(
            cookie_url(&cookie(Some("siga.cps.sp.gov.br"), Some("relativo")))
                .map(|url| url.path().to_string()),
            Some("/".to_string())
        );
    }

    #[test]
    fn apply_cookies_keeps_cookie_out_of_other_domains() {
        let jar = Jar::default();
        apply_cookies(
            &jar,
            &[cookie(Some(".siga.cps.sp.gov.br"), Some("/sigaaluno"))],
        );

        let inside = Url::parse("https://siga.cps.sp.gov.br/sigaaluno/app.aspx").unwrap();
        let outside = Url::parse("https://example.com/").unwrap();
        assert_eq!(
            jar.cookies(&inside)
                .map(|value| value.to_str().unwrap_or_default().to_string()),
            Some("s=1".to_string())
        );
        assert!(jar.cookies(&outside).is_none());
    }

    #[test]
    fn apply_cookies_falls_back_without_domain() {
        let jar = Jar::default();
        apply_cookies(&jar, &[cookie(None, None)]);
        let inside = Url::parse("https://siga.cps.sp.gov.br/sigaaluno/app.aspx").unwrap();
        assert!(jar.cookies(&inside).is_some());
    }
}
