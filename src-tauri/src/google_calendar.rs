use crate::secrets;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::Mutex as AsyncMutex,
};
use url::Url;

const KEYRING_SERVICE: &str = "app.pauta";
const KEYRING_USER: &str = "google-calendar";
const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL: &str = "https://www.googleapis.com/oauth2/v3/userinfo";
const CALENDAR_API: &str = "https://www.googleapis.com/calendar/v3";
const CALENDAR_SCOPE: &str = "https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.readonly openid email profile";
const READ_SCOPE: &str = "calendar.readonly";
const MAX_IMPORTED_CALENDARS: usize = 20;
const MAX_EVENT_PAGES: usize = 4;
const TIME_ZONE: &str = "America/Sao_Paulo";
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(300);

const DEFAULT_CLIENT_ID: &str = match option_env!("PAUTA_GOOGLE_CLIENT_ID") {
    Some(value) => value,
    None => "",
};
const DEFAULT_CLIENT_SECRET: &str = match option_env!("PAUTA_GOOGLE_CLIENT_SECRET") {
    Some(value) => value,
    None => "",
};

static GOOGLE_IO: AsyncMutex<()> = AsyncMutex::const_new(());

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoogleStore {
    #[serde(default)]
    client_id: Option<String>,
    #[serde(default)]
    client_secret: Option<String>,
    #[serde(default)]
    access_token: Option<String>,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_at: Option<i64>,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    calendar_id: Option<String>,
    #[serde(default)]
    calendar_name: Option<String>,
    #[serde(default)]
    calendar_url: Option<String>,
    #[serde(default)]
    exported_at: Option<String>,
    #[serde(default)]
    event_count: Option<usize>,
    #[serde(default)]
    can_read: bool,
    #[serde(default)]
    import_calendars: Vec<ImportedCalendar>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedCalendar {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleCalendarInfo {
    pub id: String,
    pub name: String,
    pub primary: bool,
    pub selected: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAppointment {
    pub id: String,
    pub calendar_id: String,
    pub calendar_name: String,
    pub title: String,
    pub start: String,
    pub end: String,
    pub all_day: bool,
    pub location: Option<String>,
    pub link: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleStatus {
    pub configured: bool,
    pub connected: bool,
    pub email: Option<String>,
    pub calendar_name: Option<String>,
    pub calendar_url: Option<String>,
    pub exported_at: Option<String>,
    pub event_count: Option<usize>,
    pub can_read: bool,
    pub import_calendars: Vec<ImportedCalendar>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEventInput {
    pub summary: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub location: Option<String>,
    pub start: String,
    pub end: String,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub recurrence: Vec<String>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_in: Option<i64>,
    #[serde(default)]
    scope: Option<String>,
}

#[derive(Deserialize)]
struct CalendarResponse {
    id: String,
    #[serde(default)]
    summary: Option<String>,
}

fn load_store() -> Result<GoogleStore, String> {
    match secrets::load_migrating(KEYRING_SERVICE, KEYRING_USER)? {
        Some(payload) => serde_json::from_str(&payload)
            .map_err(|error| format!("Ler credenciais do Google: {error}")),
        None => Ok(GoogleStore::default()),
    }
}

fn save_store(store: &GoogleStore) -> Result<(), String> {
    let payload = serde_json::to_string(store).map_err(|error| error.to_string())?;
    secrets::save(KEYRING_SERVICE, KEYRING_USER, &payload)
}

pub fn clear_store() -> Result<(), String> {
    secrets::clear_all(KEYRING_SERVICE, KEYRING_USER)
}

fn env_value(keys: &[&str]) -> Option<String> {
    keys.iter().find_map(|key| {
        std::env::var(key)
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
    })
}

fn compiled_client_id() -> Option<&'static str> {
    let value = DEFAULT_CLIENT_ID.trim();
    if value.is_empty() { None } else { Some(value) }
}

fn configured(store: &GoogleStore) -> bool {
    compiled_client_id().is_some()
        || store
            .client_id
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .is_some()
        || env_value(&["PAUTA_GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_ID"]).is_some()
}

fn client_credentials(store: &GoogleStore) -> Result<(String, String), String> {
    if let Some(client_id) = compiled_client_id() {
        return Ok((
            client_id.to_string(),
            DEFAULT_CLIENT_SECRET.trim().to_string(),
        ));
    }

    let client_id = store
        .client_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| env_value(&["PAUTA_GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_ID"]))
        .ok_or_else(|| "Google Calendar não está configurado neste build da Pauta.".to_string())?;
    let client_secret = store
        .client_secret
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| env_value(&["PAUTA_GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_SECRET"]))
        .unwrap_or_default();
    Ok((client_id, client_secret))
}

fn status_from_store(store: &GoogleStore) -> GoogleStatus {
    GoogleStatus {
        configured: configured(store),
        connected: store.access_token.is_some() || store.refresh_token.is_some(),
        email: store.email.clone(),
        calendar_name: store.calendar_name.clone(),
        calendar_url: store.calendar_url.clone(),
        exported_at: store.exported_at.clone(),
        event_count: store.event_count,
        can_read: store.can_read,
        import_calendars: store.import_calendars.clone(),
    }
}

fn clear_tokens(store: &mut GoogleStore) {
    store.access_token = None;
    store.refresh_token = None;
    store.expires_at = None;
    store.email = None;
    store.calendar_id = None;
    store.calendar_name = None;
    store.calendar_url = None;
    store.exported_at = None;
    store.event_count = None;
    store.can_read = false;
    store.import_calendars = Vec::new();
}

fn random_urlsafe(bytes: usize) -> Result<String, String> {
    let mut buffer = vec![0u8; bytes];
    getrandom::fill(&mut buffer).map_err(|error| format!("Gerar código seguro: {error}"))?;
    Ok(URL_SAFE_NO_PAD.encode(buffer))
}

fn pkce_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

fn build_auth_url(
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    challenge: &str,
) -> Result<Url, String> {
    let mut url = Url::parse(AUTH_URL).map_err(|error| error.to_string())?;
    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", CALENDAR_SCOPE)
        .append_pair("state", state)
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent")
        .append_pair("include_granted_scopes", "true");
    Ok(url)
}

#[derive(Clone, Copy)]
enum CallbackTone {
    Ok,
    Wait,
    Error,
}

fn callback_page(title: &str, message: &str, tone: CallbackTone) -> String {
    let (class, icon) = match tone {
        CallbackTone::Ok => ("ok", r#"<path d="M20 6L9 17l-5-5"/>"#),
        CallbackTone::Wait => (
            "wait",
            r#"<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>"#,
        ),
        CallbackTone::Error => (
            "error",
            r#"<circle cx="12" cy="12" r="9"/><path d="M12 8v4.5M12 16.5v.01"/>"#,
        ),
    };
    format!(
        r#"<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>{title}</title>
<style>
:root {{
  --bg:#F6F6F3; --surface:#FDFDFB; --border:#E3E3DE;
  --text:#2B2D31; --muted:#62666D; --accent:#3A6A9E; --on-accent:#FFFFFF;
  --ok:#3B7C55; --caution:#8C6820; --warn:#AD5049;
  --rc:16px; --ease:cubic-bezier(.22,.8,.24,1);
}}
@media (prefers-color-scheme:dark) {{
  :root {{
    --bg:#1C1D21; --surface:#232428; --border:#34363C;
    --text:#DEDFE3; --muted:#9B9EA6; --accent:#86A9D4; --on-accent:#17191D;
    --ok:#82BE98; --caution:#D3B26E; --warn:#DE8F88;
  }}
}}
*{{box-sizing:border-box}}
body{{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text);font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:14px;line-height:1.55;-webkit-font-smoothing:antialiased}}
main{{width:min(420px,100%);padding:28px;border-radius:var(--rc);border:1px solid var(--border);background:var(--surface);box-shadow:0 1px 2px rgba(0,0,0,.04),0 18px 48px rgba(0,0,0,.08)}}
.badge{{display:grid;place-items:center;width:48px;height:48px;margin-bottom:18px;border-radius:50%;background:color-mix(in srgb,var(--tone) 14%,var(--surface));color:var(--tone)}}
.badge svg{{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}}
h1{{margin:0 0 8px;font-size:20px;font-weight:650;letter-spacing:-.02em;line-height:1.3}}
p{{margin:0;color:var(--muted)}}
footer{{display:flex;align-items:center;gap:10px;margin-top:24px;padding-top:18px;border-top:1px solid var(--border);color:var(--muted);font-size:12.5px;font-weight:500}}
.mark{{display:grid;place-items:center;width:24px;height:24px;flex:none;border-radius:7px;background:var(--accent);color:var(--on-accent)}}
.mark svg{{width:24px;height:24px}}
.ok{{--tone:var(--ok)}}
.wait{{--tone:var(--caution)}}
.error{{--tone:var(--warn)}}
@media (prefers-reduced-motion:no-preference){{
  main{{animation:rise .45s var(--ease) both}}
  @keyframes rise{{from{{opacity:0;transform:translateY(8px)}}to{{opacity:1;transform:none}}}}
}}
</style>
</head>
<body>
<main class="{class}">
  <div class="badge" aria-hidden="true"><svg viewBox="0 0 24 24">{icon}</svg></div>
  <h1>{title}</h1>
  <p>{message}</p>
  <footer><span class="mark" aria-hidden="true"><svg viewBox="0 0 40 40"><rect x="9" y="11" width="22" height="4" rx="2" fill="currentColor"/><rect x="9" y="18" width="15" height="4" rx="2" fill="currentColor"/><rect x="9" y="25" width="9" height="4" rx="2" fill="currentColor"/><circle cx="25" cy="27" r="3.2" fill="currentColor"/></svg></span>Pauta</footer>
</main>
</body>
</html>"#
    )
}

async fn respond(socket: &mut tokio::net::TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.as_bytes().len()
    );
    let _ = socket.write_all(response.as_bytes()).await;
    let _ = socket.shutdown().await;
}

async fn wait_for_callback(listener: TcpListener, expected_state: &str) -> Result<String, String> {
    let deadline = tokio::time::Instant::now() + CALLBACK_TIMEOUT;
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err("Tempo esgotado aguardando a autorização do Google.".to_string());
        }

        let (mut socket, _) = tokio::time::timeout(remaining, listener.accept())
            .await
            .map_err(|_| "Tempo esgotado aguardando a autorização do Google.".to_string())?
            .map_err(|error| format!("Receber autorização do Google: {error}"))?;

        let mut buffer = vec![0u8; 8192];
        let read =
            match tokio::time::timeout(Duration::from_secs(5), socket.read(&mut buffer)).await {
                Ok(Ok(read)) => read,
                _ => continue,
            };
        let request = String::from_utf8_lossy(&buffer[..read]);
        let path = request
            .lines()
            .next()
            .and_then(|line| line.split_whitespace().nth(1))
            .unwrap_or("/");

        if path.starts_with("/favicon.ico") {
            respond(&mut socket, "204 No Content", "").await;
            continue;
        }

        let callback = Url::parse(&format!("http://127.0.0.1{path}"))
            .map_err(|error| format!("Callback do Google inválido: {error}"))?;
        let mut code = None;
        let mut error = None;
        let mut state = None;
        for (key, value) in callback.query_pairs() {
            match key.as_ref() {
                "code" => code = Some(value.into_owned()),
                "error" => error = Some(value.into_owned()),
                "state" => state = Some(value.into_owned()),
                _ => {}
            }
        }

        if code.is_none() && error.is_none() {
            let body = callback_page(
                "Aguardando o Google",
                "Volte à Pauta e tente conectar novamente.",
                CallbackTone::Wait,
            );
            respond(&mut socket, "404 Not Found", &body).await;
            continue;
        }

        if state.as_deref() != Some(expected_state) {
            let body = callback_page(
                "Não foi possível conectar",
                "A resposta do Google não confere com esta solicitação. Tente novamente pela Pauta.",
                CallbackTone::Error,
            );
            respond(&mut socket, "400 Bad Request", &body).await;
            return Err("A resposta do Google não confere com a solicitação.".to_string());
        }

        if let Some(error) = error {
            let body = callback_page(
                "Conexão cancelada",
                "A autorização do Google não foi concluída. Você pode tentar novamente pela Pauta.",
                CallbackTone::Error,
            );
            respond(&mut socket, "200 OK", &body).await;
            return Err(format!("Autorização do Google cancelada: {error}"));
        }

        if let Some(code) = code {
            let body = callback_page(
                "Google Calendar conectado",
                "Pode fechar esta aba e voltar para a Pauta.",
                CallbackTone::Ok,
            );
            respond(&mut socket, "200 OK", &body).await;
            return Ok(code);
        }

        let body = callback_page(
            "Aguardando o Google",
            "Volte à Pauta e tente conectar novamente.",
            CallbackTone::Wait,
        );
        respond(&mut socket, "404 Not Found", &body).await;
    }
}

async fn google_error(response: reqwest::Response) -> String {
    let status = response.status();
    let text = response.text().await.unwrap_or_default();
    if let Ok(value) = serde_json::from_str::<Value>(&text) {
        if let Some(message) = value
            .pointer("/error/message")
            .and_then(Value::as_str)
            .filter(|message| !message.is_empty())
        {
            return format!("Google: {message}");
        }
        if let Some(message) = value
            .get("error_description")
            .and_then(Value::as_str)
            .filter(|message| !message.is_empty())
        {
            return format!("Google: {message}");
        }
        if let Some(message) = value
            .get("error")
            .and_then(Value::as_str)
            .filter(|message| !message.is_empty())
        {
            return format!("Google: {message}");
        }
    }
    format!("Google respondeu HTTP {status}.")
}

async fn exchange_code(
    client: &reqwest::Client,
    client_id: &str,
    client_secret: &str,
    code: &str,
    verifier: &str,
    redirect_uri: &str,
) -> Result<TokenResponse, String> {
    let mut form = vec![
        ("client_id", client_id.to_string()),
        ("code", code.to_string()),
        ("code_verifier", verifier.to_string()),
        ("grant_type", "authorization_code".to_string()),
        ("redirect_uri", redirect_uri.to_string()),
    ];
    if !client_secret.is_empty() {
        form.push(("client_secret", client_secret.to_string()));
    }

    let response = client
        .post(TOKEN_URL)
        .form(&form)
        .send()
        .await
        .map_err(|error| format!("Trocar autorização do Google: {error}"))?;
    if !response.status().is_success() {
        return Err(google_error(response).await);
    }
    response
        .json::<TokenResponse>()
        .await
        .map_err(|error| format!("Ler token do Google: {error}"))
}

async fn fetch_email(client: &reqwest::Client, access_token: &str) -> Option<String> {
    let response = client
        .get(USERINFO_URL)
        .bearer_auth(access_token)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let value = response.json::<Value>().await.ok()?;
    value
        .get("email")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|email| !email.is_empty())
        .map(ToOwned::to_owned)
}

async fn ensure_access_token(
    client: &reqwest::Client,
    store: &mut GoogleStore,
    client_id: &str,
    client_secret: &str,
) -> Result<String, String> {
    let now = Utc::now().timestamp();
    if let (Some(token), Some(expires_at)) = (&store.access_token, store.expires_at) {
        if expires_at > now + 60 {
            return Ok(token.clone());
        }
    }

    let refresh_token = store
        .refresh_token
        .clone()
        .ok_or_else(|| "A sessão do Google expirou. Conecte novamente.".to_string())?;
    let mut form = vec![
        ("client_id", client_id.to_string()),
        ("refresh_token", refresh_token),
        ("grant_type", "refresh_token".to_string()),
    ];
    if !client_secret.is_empty() {
        form.push(("client_secret", client_secret.to_string()));
    }

    let response = client
        .post(TOKEN_URL)
        .form(&form)
        .send()
        .await
        .map_err(|error| format!("Renovar acesso ao Google: {error}"))?;
    if !response.status().is_success() {
        let message = google_error(response).await;
        clear_tokens(store);
        let _ = save_store(store);
        return Err(format!(
            "Não foi possível renovar o acesso ao Google. {message}"
        ));
    }
    let token = response
        .json::<TokenResponse>()
        .await
        .map_err(|error| format!("Ler token renovado do Google: {error}"))?;
    store.access_token = Some(token.access_token.clone());
    store.expires_at = Some(now + token.expires_in.unwrap_or(3600) - 60);
    if let Some(refresh_token) = token.refresh_token {
        store.refresh_token = Some(refresh_token);
    }
    save_store(store)?;
    Ok(token.access_token)
}

fn encode_path(value: &str) -> String {
    url::form_urlencoded::byte_serialize(value.as_bytes()).collect()
}

fn calendar_url(calendar_id: &str) -> String {
    let cid = URL_SAFE_NO_PAD.encode(calendar_id.as_bytes());
    format!("https://calendar.google.com/calendar/u/0/r?cid={cid}")
}

fn valid_date(value: &str) -> bool {
    NaiveDate::parse_from_str(value, "%Y-%m-%d").is_ok()
}

fn calendar_event_body(event: &CalendarEventInput) -> Result<Value, String> {
    let summary = event.summary.trim();
    if summary.is_empty() {
        return Err("Evento sem título.".to_string());
    }

    let (start, end) = if event.all_day {
        if !valid_date(event.start.trim()) || !valid_date(event.end.trim()) {
            return Err("Evento de dia inteiro com data inválida.".to_string());
        }
        (
            json!({ "date": event.start.trim() }),
            json!({ "date": event.end.trim() }),
        )
    } else {
        DateTime::parse_from_rfc3339(event.start.trim())
            .map_err(|_| "Evento com horário inicial inválido.".to_string())?;
        DateTime::parse_from_rfc3339(event.end.trim())
            .map_err(|_| "Evento com horário final inválido.".to_string())?;
        (
            json!({ "dateTime": event.start.trim(), "timeZone": TIME_ZONE }),
            json!({ "dateTime": event.end.trim(), "timeZone": TIME_ZONE }),
        )
    };

    let mut body = json!({
        "summary": summary,
        "start": start,
        "end": end,
    });
    if let Some(description) = event
        .description
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body["description"] = json!(description);
    }
    if let Some(location) = event
        .location
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        body["location"] = json!(location);
    }
    let recurrence = event
        .recurrence
        .iter()
        .map(|rule| rule.trim())
        .filter(|rule| rule.starts_with("RRULE:") || rule.starts_with("RDATE:"))
        .map(ToOwned::to_owned)
        .collect::<Vec<_>>();
    if !recurrence.is_empty() {
        body["recurrence"] = json!(recurrence);
    }
    Ok(body)
}

#[tauri::command]
pub fn get_google_calendar_status() -> Result<GoogleStatus, String> {
    Ok(status_from_store(&load_store()?))
}

#[tauri::command]
pub fn save_google_calendar_credentials(
    client_id: String,
    client_secret: String,
) -> Result<GoogleStatus, String> {
    let client_id = client_id.trim().to_string();
    if client_id.is_empty() {
        return Err("Informe o Client ID do Google.".to_string());
    }
    let client_secret = client_secret.trim().to_string();
    let mut store = load_store()?;
    let changed = store.client_id.as_deref() != Some(client_id.as_str());
    store.client_id = Some(client_id);
    store.client_secret = if client_secret.is_empty() {
        None
    } else {
        Some(client_secret)
    };
    if changed {
        clear_tokens(&mut store);
    }
    save_store(&store)?;
    Ok(status_from_store(&store))
}

#[tauri::command]
pub async fn disconnect_google_calendar() -> Result<GoogleStatus, String> {
    let _guard = GOOGLE_IO.lock().await;
    let mut store = load_store()?;
    if let Some(token) = store
        .refresh_token
        .as_deref()
        .or(store.access_token.as_deref())
    {
        let _ = reqwest::Client::new()
            .post(REVOKE_URL)
            .form(&[("token", token)])
            .send()
            .await;
    }
    clear_tokens(&mut store);
    save_store(&store)?;
    Ok(status_from_store(&store))
}

async fn connect_with_loopback(app: &AppHandle) -> Result<GoogleStatus, String> {
    let _guard = GOOGLE_IO.lock().await;
    let mut store = load_store()?;
    let (client_id, client_secret) = client_credentials(&store)?;

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|error| format!("Abrir retorno do Google: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Identificar retorno do Google: {error}"))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}");
    let state = random_urlsafe(32)?;
    let verifier = random_urlsafe(64)?;
    let challenge = pkce_challenge(&verifier);
    let auth_url = build_auth_url(&client_id, &redirect_uri, &state, &challenge)?;

    app.opener()
        .open_url(auth_url.as_str(), None::<&str>)
        .map_err(|error| format!("Abrir o navegador para o Google: {error}"))?;

    let code = wait_for_callback(listener, &state).await?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|error| format!("Criar cliente do Google: {error}"))?;
    let token = exchange_code(
        &client,
        &client_id,
        &client_secret,
        &code,
        &verifier,
        &redirect_uri,
    )
    .await?;
    let email = fetch_email(&client, &token.access_token).await;
    let expires_in = token.expires_in.unwrap_or(3600);

    store.access_token = Some(token.access_token);
    store.refresh_token = token.refresh_token.or_else(|| store.refresh_token.clone());
    store.expires_at = Some(Utc::now().timestamp() + expires_in - 60);
    store.email = email;
    store.can_read = token
        .scope
        .as_deref()
        .is_some_and(|scope| scope.contains(READ_SCOPE));
    save_store(&store)?;
    Ok(status_from_store(&store))
}

#[tauri::command]
pub async fn connect_google_calendar(app: AppHandle) -> Result<GoogleStatus, String> {
    connect_with_loopback(&app).await
}

#[tauri::command]
pub async fn export_google_calendar(
    events: Vec<CalendarEventInput>,
    calendar_name: String,
) -> Result<GoogleStatus, String> {
    let _guard = GOOGLE_IO.lock().await;
    if events.is_empty() {
        return Err("Nenhum evento para exportar.".to_string());
    }
    if events.len() > 2000 {
        return Err("Há eventos demais para exportar de uma vez.".to_string());
    }

    let mut store = load_store()?;
    let (client_id, client_secret) = client_credentials(&store)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|error| format!("Criar cliente do Google: {error}"))?;
    let access_token = ensure_access_token(&client, &mut store, &client_id, &client_secret).await?;

    let name = calendar_name.trim();
    let name = if name.is_empty() { "Pauta" } else { name };
    let response = client
        .post(format!("{CALENDAR_API}/calendars"))
        .bearer_auth(&access_token)
        .json(&json!({ "summary": name, "timeZone": TIME_ZONE }))
        .send()
        .await
        .map_err(|error| format!("Criar calendário no Google: {error}"))?;
    if !response.status().is_success() {
        return Err(google_error(response).await);
    }
    let calendar = response
        .json::<CalendarResponse>()
        .await
        .map_err(|error| format!("Ler calendário criado no Google: {error}"))?;

    let events_url = format!(
        "{CALENDAR_API}/calendars/{}/events?sendUpdates=none",
        encode_path(&calendar.id)
    );
    for event in &events {
        let body = match calendar_event_body(event) {
            Ok(body) => body,
            Err(error) => {
                let _ = delete_calendar(&client, &access_token, &calendar.id).await;
                return Err(error);
            }
        };
        let response = client
            .post(&events_url)
            .bearer_auth(&access_token)
            .json(&body)
            .send()
            .await
            .map_err(|error| format!("Criar evento no Google: {error}"))?;
        if !response.status().is_success() {
            let message = google_error(response).await;
            let _ = delete_calendar(&client, &access_token, &calendar.id).await;
            return Err(format!("Falha ao criar evento no Google. {message}"));
        }
    }

    let summary = calendar.summary.unwrap_or_else(|| name.to_string());
    store.calendar_id = Some(calendar.id.clone());
    store.calendar_name = Some(summary);
    store.calendar_url = Some(calendar_url(&calendar.id));
    store.exported_at = Some(Utc::now().to_rfc3339());
    store.event_count = Some(events.len());
    save_store(&store)?;
    Ok(status_from_store(&store))
}

async fn delete_calendar(
    client: &reqwest::Client,
    access_token: &str,
    calendar_id: &str,
) -> Result<(), String> {
    let response = client
        .delete(format!(
            "{CALENDAR_API}/calendars/{}",
            encode_path(calendar_id)
        ))
        .bearer_auth(access_token)
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if response.status().is_success() {
        Ok(())
    } else {
        Err(google_error(response).await)
    }
}

async fn read_error(response: reqwest::Response, store: &mut GoogleStore) -> String {
    if response.status() == reqwest::StatusCode::FORBIDDEN {
        let message = google_error(response).await;
        if message.to_lowercase().contains("scope") {
            store.can_read = false;
            let _ = save_store(store);
            return "GOOGLE_SEM_LEITURA: Conecte o Google de novo para liberar a leitura dos seus calendários.".to_string();
        }
        return message;
    }
    google_error(response).await
}

async fn read_session(store: &mut GoogleStore) -> Result<(reqwest::Client, String), String> {
    if !store.can_read {
        return Err("GOOGLE_SEM_LEITURA: Conecte o Google de novo para liberar a leitura dos seus calendários.".to_string());
    }
    let (client_id, client_secret) = client_credentials(store)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(45))
        .build()
        .map_err(|error| format!("Criar cliente do Google: {error}"))?;
    let token = ensure_access_token(&client, store, &client_id, &client_secret).await?;
    Ok((client, token))
}

#[tauri::command]
pub async fn listar_calendarios_google() -> Result<Vec<GoogleCalendarInfo>, String> {
    let _guard = GOOGLE_IO.lock().await;
    let mut store = load_store()?;
    let (client, token) = read_session(&mut store).await?;
    let response = client
        .get(format!("{CALENDAR_API}/users/me/calendarList"))
        .bearer_auth(&token)
        .query(&[("minAccessRole", "reader"), ("maxResults", "250")])
        .send()
        .await
        .map_err(|error| format!("Listar calendários do Google: {error}"))?;
    if !response.status().is_success() {
        return Err(read_error(response, &mut store).await);
    }
    let body = response
        .json::<Value>()
        .await
        .map_err(|error| format!("Ler calendários do Google: {error}"))?;
    let mut list = Vec::new();
    for item in body
        .get("items")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
    {
        let Some(id) = item.get("id").and_then(Value::as_str) else {
            continue;
        };
        if store.calendar_id.as_deref() == Some(id) {
            continue;
        }
        let name = item
            .get("summaryOverride")
            .and_then(Value::as_str)
            .or_else(|| item.get("summary").and_then(Value::as_str))
            .unwrap_or(id)
            .to_string();
        list.push(GoogleCalendarInfo {
            id: id.to_string(),
            name,
            primary: item
                .get("primary")
                .and_then(Value::as_bool)
                .unwrap_or(false),
            selected: store.import_calendars.iter().any(|saved| saved.id == id),
        });
    }
    list.sort_by(|left, right| {
        right
            .primary
            .cmp(&left.primary)
            .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
    });
    Ok(list)
}

#[tauri::command]
pub async fn definir_calendarios_importados(
    calendarios: Vec<ImportedCalendar>,
) -> Result<GoogleStatus, String> {
    let _guard = GOOGLE_IO.lock().await;
    let mut store = load_store()?;
    let mut chosen: Vec<ImportedCalendar> = Vec::new();
    for calendar in calendarios {
        let id = calendar.id.trim().to_string();
        if id.is_empty() || chosen.iter().any(|item| item.id == id) {
            continue;
        }
        let name = calendar.name.trim();
        chosen.push(ImportedCalendar {
            name: if name.is_empty() {
                id.clone()
            } else {
                name.to_string()
            },
            id,
        });
    }
    chosen.truncate(MAX_IMPORTED_CALENDARS);
    store.import_calendars = chosen;
    save_store(&store)?;
    Ok(status_from_store(&store))
}

fn appointment_from(item: &Value, calendar: &ImportedCalendar) -> Option<GoogleAppointment> {
    if item.get("status").and_then(Value::as_str) == Some("cancelled")
        || item.get("eventType").and_then(Value::as_str) == Some("workingLocation")
    {
        return None;
    }
    let pick = |key: &str| -> Option<(String, bool)> {
        let node = item.get(key)?;
        if let Some(value) = node.get("dateTime").and_then(Value::as_str) {
            Some((value.to_string(), false))
        } else {
            node.get("date")
                .and_then(Value::as_str)
                .map(|value| (value.to_string(), true))
        }
    };
    let (start, all_day) = pick("start")?;
    let (end, _) = pick("end")?;
    let title = item
        .get("summary")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("(sem título)")
        .to_string();
    Some(GoogleAppointment {
        id: item.get("id").and_then(Value::as_str)?.to_string(),
        calendar_id: calendar.id.clone(),
        calendar_name: calendar.name.clone(),
        title,
        start,
        end,
        all_day,
        location: item
            .get("location")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        link: item
            .get("htmlLink")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAppointments {
    items: Vec<GoogleAppointment>,
    failed_calendar_ids: Vec<String>,
    error: Option<String>,
}

#[tauri::command]
pub async fn buscar_compromissos_google(
    time_min: String,
    time_max: String,
) -> Result<GoogleAppointments, String> {
    DateTime::parse_from_rfc3339(&time_min)
        .map_err(|_| "Período inválido para buscar compromissos.".to_string())?;
    DateTime::parse_from_rfc3339(&time_max)
        .map_err(|_| "Período inválido para buscar compromissos.".to_string())?;
    let _guard = GOOGLE_IO.lock().await;
    let mut store = load_store()?;
    if store.import_calendars.is_empty() {
        return Ok(GoogleAppointments::default());
    }
    let (client, token) = read_session(&mut store).await?;
    let calendars = store.import_calendars.clone();
    let mut all: Vec<GoogleAppointment> = Vec::new();
    let mut failure: Option<String> = None;
    let mut failed_calendar_ids = Vec::new();
    for calendar in &calendars {
        let inicio = all.len();
        let url = format!(
            "{CALENDAR_API}/calendars/{}/events",
            encode_path(&calendar.id)
        );
        let mut page: Option<String> = None;
        let mut ok = true;
        for _ in 0..MAX_EVENT_PAGES {
            let mut query = vec![
                ("singleEvents", "true".to_string()),
                ("orderBy", "startTime".to_string()),
                ("timeMin", time_min.clone()),
                ("timeMax", time_max.clone()),
                ("maxResults", "250".to_string()),
            ];
            if let Some(token) = &page {
                query.push(("pageToken", token.clone()));
            }
            let response = match client
                .get(&url)
                .bearer_auth(&token)
                .query(&query)
                .send()
                .await
            {
                Ok(response) => response,
                Err(error) => {
                    failure = Some(format!("Buscar compromissos no Google: {error}"));
                    ok = false;
                    break;
                }
            };
            if !response.status().is_success() {
                failure = Some(read_error(response, &mut store).await);
                ok = false;
                break;
            }
            let body = match response.json::<Value>().await {
                Ok(body) => body,
                Err(error) => {
                    failure = Some(format!("Ler compromissos do Google: {error}"));
                    ok = false;
                    break;
                }
            };
            for item in body
                .get("items")
                .and_then(Value::as_array)
                .map(Vec::as_slice)
                .unwrap_or_default()
            {
                if let Some(appointment) = appointment_from(item, calendar) {
                    all.push(appointment);
                }
            }
            page = body
                .get("nextPageToken")
                .and_then(Value::as_str)
                .map(str::to_string);
            if page.is_none() {
                break;
            }
        }
        if !ok || page.is_some() || all.len() > 2000 {
            if ok {
                failure =
                    Some("Há compromissos demais para atualizar o período inteiro.".to_string());
            }
            all.truncate(inicio);
            failed_calendar_ids.push(calendar.id.clone());
        }
    }
    if let Some(message) = failure
        .as_ref()
        .filter(|s| s.contains("GOOGLE_SEM_LEITURA"))
    {
        return Err(message.clone());
    }
    Ok(GoogleAppointments {
        items: all,
        failed_calendar_ids,
        error: failure,
    })
}

#[cfg(test)]
mod tests {
    use super::{
        CalendarEventInput, ImportedCalendar, appointment_from, build_auth_url,
        calendar_event_body, pkce_challenge,
    };
    use serde_json::json;

    #[test]
    fn builds_pkce_challenge() {
        assert_eq!(
            pkce_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn builds_auth_url_with_offline_access() {
        let url = build_auth_url("client", "http://127.0.0.1:1234", "state", "challenge")
            .expect("auth url");
        let pairs = url.query_pairs().collect::<Vec<_>>();
        assert!(
            pairs
                .iter()
                .any(|(key, value)| key == "access_type" && value == "offline")
        );
        assert!(
            pairs
                .iter()
                .any(|(key, value)| key == "code_challenge_method" && value == "S256")
        );
        assert!(
            pairs
                .iter()
                .any(|(key, value)| key == "state" && value == "state")
        );
    }

    #[test]
    fn builds_all_day_event() {
        let event = CalendarEventInput {
            summary: "Prova".to_string(),
            description: Some("Conteúdo".to_string()),
            location: None,
            start: "2026-03-10".to_string(),
            end: "2026-03-11".to_string(),
            all_day: true,
            recurrence: Vec::new(),
        };
        let body = calendar_event_body(&event).expect("event body");
        assert_eq!(body["start"]["date"], "2026-03-10");
        assert_eq!(body["end"]["date"], "2026-03-11");
        assert!(body.get("recurrence").is_none());
    }

    #[test]
    fn builds_recurring_timed_event() {
        let event = CalendarEventInput {
            summary: "Aula".to_string(),
            description: None,
            location: Some("Sala 1".to_string()),
            start: "2026-03-09T19:00:00-03:00".to_string(),
            end: "2026-03-09T20:40:00-03:00".to_string(),
            all_day: false,
            recurrence: vec!["RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=18".to_string()],
        };
        let body = calendar_event_body(&event).expect("event body");
        assert_eq!(body["start"]["timeZone"], "America/Sao_Paulo");
        assert_eq!(body["recurrence"][0], "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=18");
    }

    fn agenda() -> ImportedCalendar {
        ImportedCalendar {
            id: "turma@group.calendar.google.com".to_string(),
            name: "Turma".to_string(),
        }
    }

    #[test]
    fn maps_timed_and_all_day_appointments() {
        let timed = appointment_from(
            &json!({
                "id": "a1",
                "summary": "  Seminário ",
                "location": "Sala 3",
                "start": { "dateTime": "2026-11-12T19:00:00-03:00" },
                "end": { "dateTime": "2026-11-12T20:30:00-03:00" }
            }),
            &agenda(),
        )
        .expect("timed");
        assert_eq!(timed.title, "Seminário");
        assert!(!timed.all_day);
        assert_eq!(timed.calendar_name, "Turma");
        assert_eq!(timed.location.as_deref(), Some("Sala 3"));

        let all_day = appointment_from(
            &json!({
                "id": "a2",
                "start": { "date": "2026-11-15" },
                "end": { "date": "2026-11-16" }
            }),
            &agenda(),
        )
        .expect("all day");
        assert!(all_day.all_day);
        assert_eq!(all_day.title, "(sem título)");
        assert_eq!(all_day.start, "2026-11-15");
    }

    #[test]
    fn skips_cancelled_and_working_location_events() {
        let base = json!({
            "id": "x",
            "start": { "date": "2026-11-15" },
            "end": { "date": "2026-11-16" }
        });
        let mut cancelled = base.clone();
        cancelled["status"] = json!("cancelled");
        assert!(appointment_from(&cancelled, &agenda()).is_none());
        let mut place = base;
        place["eventType"] = json!("workingLocation");
        assert!(appointment_from(&place, &agenda()).is_none());
    }
}
