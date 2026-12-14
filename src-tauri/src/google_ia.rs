use crate::gemini::{self, GeminiError, ModelInfo};
use crate::notes;
use crate::secrets;
use serde::Serialize;
use tauri::AppHandle;

const KEYRING_SERVICE: &str = "app.pauta";
const KEYRING_USER: &str = "google-ia-key";

const CFG_MODELOS: &str = "google_ia_modelos";
const CFG_VALIDADO: &str = "google_ia_validado_em";
const CFG_ERRO: &str = "google_ia_ultimo_erro";
const CFG_CONSENTIMENTO: &str = "google_ia_privacidade_aceita_em";
const CFG_RECURSO_LOUSA: &str = "recurso_lousa_ativo";
const CFG_RECURSO_CHAT: &str = "recurso_chat_ativo";

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleIaStatus {
    pub lousa_disponivel: bool,
    pub conectado: bool,
    pub chave_configurada: bool,
    pub chave_mascarada: Option<String>,
    pub recurso_lousa: bool,
    pub recurso_chat: bool,
    pub ultimo_erro: Option<String>,
    pub validado_em: Option<String>,
    pub privacidade_aceita_em: Option<String>,
}

fn config_get(app: &AppHandle, key: &str) -> Option<String> {
    let connection = notes::connect(app).ok()?;
    connection
        .query_row(
            "SELECT valor FROM notas_config WHERE chave = ?1",
            [key],
            |row| row.get::<_, Option<String>>(0),
        )
        .ok()
        .flatten()
        .filter(|value| !value.trim().is_empty())
}

fn config_set(app: &AppHandle, key: &str, value: &str) {
    if let Ok(connection) = notes::connect(app) {
        let _ = connection.execute(
            "INSERT INTO notas_config (chave, valor) VALUES (?1, ?2)
             ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor",
            [key, value],
        );
    }
}

fn config_del(app: &AppHandle, key: &str) {
    if let Ok(connection) = notes::connect(app) {
        let _ = connection.execute("DELETE FROM notas_config WHERE chave = ?1", [key]);
    }
}

fn stored_key() -> Option<String> {
    secrets::load_migrating(KEYRING_SERVICE, KEYRING_USER)
        .ok()
        .flatten()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn mask(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    if chars.len() <= 8 {
        return "••••".to_string();
    }
    let start: String = chars.iter().take(4).collect();
    let end: String = chars.iter().skip(chars.len() - 4).collect();
    format!("{start}••••{end}")
}

fn cached_models(app: &AppHandle) -> Vec<ModelInfo> {
    config_get(app, CFG_MODELOS)
        .and_then(|raw| serde_json::from_str::<Vec<ModelInfo>>(&raw).ok())
        .unwrap_or_default()
        .into_iter()
        .filter(|model| gemini::supports_image_input(&model.id))
        .collect()
}

fn store_models(app: &AppHandle, models: &[ModelInfo]) {
    if let Ok(raw) = serde_json::to_string(models) {
        config_set(app, CFG_MODELOS, &raw);
    }
}

pub fn status(app: &AppHandle) -> Result<GoogleIaStatus, String> {
    let key = stored_key();
    let validado_em = config_get(app, CFG_VALIDADO);
    let ultimo_erro = config_get(app, CFG_ERRO);
    let conectado = key.is_some() && validado_em.is_some() && ultimo_erro.is_none();
    Ok(GoogleIaStatus {
        lousa_disponivel: cfg!(desktop),
        conectado,
        chave_configurada: key.is_some(),
        chave_mascarada: key.as_deref().map(mask),
        recurso_lousa: config_get(app, CFG_RECURSO_LOUSA).as_deref() == Some("true"),
        recurso_chat: config_get(app, CFG_RECURSO_CHAT).as_deref() == Some("true"),
        ultimo_erro,
        validado_em,
        privacidade_aceita_em: config_get(app, CFG_CONSENTIMENTO),
    })
}

pub fn is_connected(app: &AppHandle) -> bool {
    stored_key().is_some()
        && config_get(app, CFG_VALIDADO).is_some()
        && config_get(app, CFG_ERRO).is_none()
}

pub fn lousa_ativo(app: &AppHandle) -> bool {
    config_get(app, CFG_RECURSO_LOUSA).as_deref() == Some("true")
}

pub fn chat_ativo(app: &AppHandle) -> bool {
    config_get(app, CFG_RECURSO_CHAT).as_deref() == Some("true")
}

pub fn api_key(_app: &AppHandle) -> Result<String, String> {
    stored_key().ok_or_else(|| {
        "IA_NAO_CONECTADO: Conecte o Google em Integrações para usar a lousa.".to_string()
    })
}

pub const MODELO_PADRAO: &str = "gemini-3.1-flash-lite";

pub fn modelo_padrao(app: &AppHandle) -> String {
    cached_models(app)
        .into_iter()
        .filter(|model| {
            let id = model.id.to_ascii_lowercase();
            id == MODELO_PADRAO || id.starts_with(&format!("{MODELO_PADRAO}-"))
        })
        .min_by_key(|model| model.id.len())
        .map(|model| model.id)
        .unwrap_or_else(|| MODELO_PADRAO.to_string())
}

pub fn mark_auth_error(app: &AppHandle, error: &GeminiError) {
    config_set(app, CFG_ERRO, &error.to_app_error());
}

pub fn clear_key(app: &AppHandle) -> Result<(), String> {
    secrets::clear_all(KEYRING_SERVICE, KEYRING_USER)?;
    for key in [
        CFG_MODELOS,
        CFG_VALIDADO,
        CFG_ERRO,
        CFG_CONSENTIMENTO,
        CFG_RECURSO_LOUSA,
        CFG_RECURSO_CHAT,
    ] {
        config_del(app, key);
    }
    Ok(())
}

fn lousa_only_on_desktop() -> Result<(), String> {
    if cfg!(desktop) {
        Ok(())
    } else {
        Err("IA_INDISPONIVEL: a foto da lousa está disponível apenas no computador.".to_string())
    }
}

#[tauri::command]
pub fn get_google_ia_status(app: AppHandle) -> Result<GoogleIaStatus, String> {
    status(&app)
}

#[tauri::command]
pub async fn conectar_google_ia(
    app: AppHandle,
    chave: String,
    aceite_privacidade: bool,
) -> Result<GoogleIaStatus, String> {
    let key = chave.trim().to_string();
    if key.is_empty() {
        return Err("Informe a chave de API do Google.".to_string());
    }
    if !aceite_privacidade {
        return Err("Aceite o aviso de privacidade para conectar sua chave.".to_string());
    }
    let models = match gemini::list_models(&key).await {
        Ok(models) => models,
        Err(error) => {
            if matches!(error, GeminiError::ChaveInvalida) {
                config_set(&app, CFG_ERRO, &error.to_app_error());
            }
            return Err(error.to_app_error());
        }
    };
    secrets::save(KEYRING_SERVICE, KEYRING_USER, &key)?;
    store_models(&app, &models);
    config_set(&app, CFG_VALIDADO, &notes::now_iso());
    config_set(&app, CFG_CONSENTIMENTO, &notes::now_iso());
    config_del(&app, CFG_ERRO);
    status(&app)
}

#[tauri::command]
pub async fn testar_google_ia(app: AppHandle) -> Result<GoogleIaStatus, String> {
    let key = api_key(&app)?;
    match gemini::list_models(&key).await {
        Ok(models) => {
            store_models(&app, &models);
            config_set(&app, CFG_VALIDADO, &notes::now_iso());
            config_del(&app, CFG_ERRO);
            status(&app)
        }
        Err(error) => {
            if matches!(error, GeminiError::ChaveInvalida) {
                mark_auth_error(&app, &error);
            }
            Err(error.to_app_error())
        }
    }
}

#[tauri::command]
pub async fn desconectar_google_ia(
    app: AppHandle,
    apagar_notas: bool,
) -> Result<GoogleIaStatus, String> {
    clear_key(&app)?;
    if apagar_notas {
        notes::apagar_todas(&app)?;
    }
    status(&app)
}

#[tauri::command]
pub fn definir_recurso_google_ia(
    app: AppHandle,
    recurso: String,
    ativo: bool,
) -> Result<GoogleIaStatus, String> {
    let chave = match recurso.as_str() {
        "foto_lousa" => CFG_RECURSO_LOUSA,
        "chat" => CFG_RECURSO_CHAT,
        _ => return Err("Recurso desconhecido.".to_string()),
    };
    if recurso == "foto_lousa" {
        lousa_only_on_desktop()?;
    }
    if ativo && !is_connected(&app) {
        return Err("IA_NAO_CONECTADO: Conecte o Google em Integrações.".to_string());
    }
    config_set(&app, chave, if ativo { "true" } else { "false" });
    status(&app)
}
