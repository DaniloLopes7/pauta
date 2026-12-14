use crate::session::{APP_URL, AppState};
use scraper::{Html, Selector};
use serde_json::{Map, Value};

pub const EVT_FULL_AJAX: &str = "gxfullajaxEvt";

pub struct GxPage {
    pub gx_state: Map<String, Value>,
}

pub struct GxOutcome {
    pub value: Value,
}

pub async fn fetch_app_page(state: &AppState) -> Result<GxPage, String> {
    let response = state
        .client()
        .get(APP_URL)
        .header(reqwest::header::REFERER, APP_URL)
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
    let html = response
        .text()
        .await
        .map_err(|error| format!("Falha ao ler a pagina do SIGA: {error}"))?;

    if final_url.contains("applogin") || final_url.contains("login.aspx") {
        return Err("Sessao expirada: o SIGA redirecionou para o login.".to_string());
    }
    if status != 200 {
        return Err(format!(
            "O SIGA respondeu com HTTP {status} em {final_url}."
        ));
    }

    parse_page(&html)
}

pub fn parse_page(html: &str) -> Result<GxPage, String> {
    let document = Html::parse_document(html);
    let input_selector = Selector::parse("input[name='GXState']").expect("seletor de GXState");

    let raw = document
        .select(&input_selector)
        .next()
        .and_then(|input| input.value().attr("value"))
        .ok_or_else(|| "GXState nao encontrado na pagina.".to_string())?
        .to_string();
    let parsed: Value =
        serde_json::from_str(&raw).map_err(|error| format!("GXState invalido: {error}"))?;
    let gx_state = parsed
        .as_object()
        .cloned()
        .ok_or_else(|| "GXState nao e um objeto JSON.".to_string())?;

    Ok(GxPage { gx_state })
}

pub fn encrypt_gx_hex(plain: &str, key_hex: &str, iv_hex: &str) -> Result<String, String> {
    use aes::Aes128;
    use cbc::Encryptor;
    use cbc::cipher::{BlockEncryptMut, KeyIvInit, block_padding::NoPadding};

    type Aes128CbcEnc = Encryptor<Aes128>;

    let key = hex::decode(key_hex.trim()).map_err(|error| format!("Chave GX invalida: {error}"))?;
    let iv = hex::decode(iv_hex.trim()).map_err(|error| format!("IV GX invalido: {error}"))?;
    if key.len() != 16 || iv.len() != 16 {
        return Err("Chave/IV GX com tamanho inesperado.".to_string());
    }

    let mut data = plain.as_bytes().to_vec();
    let remainder = data.len() % 16;
    if remainder != 0 {
        data.resize(data.len() + (16 - remainder), 0);
    }
    let message_len = data.len();
    let mut buffer = data;

    let encrypted = Aes128CbcEnc::new_from_slices(&key, &iv)
        .map_err(|error| error.to_string())?
        .encrypt_padded_mut::<NoPadding>(&mut buffer, message_len)
        .map_err(|error| error.to_string())?;

    let mut output = hex::encode(iv);
    output.push_str(&hex::encode(encrypted));
    Ok(output)
}

async fn post_gx_json(
    state: &AppState,
    page: &GxPage,
    auth_token: &str,
    body: Value,
    label: &str,
) -> Result<GxOutcome, String> {
    let key = page
        .gx_state
        .get("GX_AJAX_KEY")
        .and_then(Value::as_str)
        .ok_or_else(|| "GX_AJAX_KEY ausente no GXState.".to_string())?;
    let iv = page
        .gx_state
        .get("GX_AJAX_IV")
        .and_then(Value::as_str)
        .ok_or_else(|| "GX_AJAX_IV ausente no GXState.".to_string())?;
    let security_token = page
        .gx_state
        .get("AJAX_SECURITY_TOKEN")
        .and_then(Value::as_str);

    let encrypted = encrypt_gx_hex(EVT_FULL_AJAX, key, iv)?;
    let cache_buster = chrono::Utc::now().timestamp_millis();
    let url = format!("{APP_URL}?{encrypted},gx-no-cache={cache_buster}");

    let mut request = state
        .client()
        .post(&url)
        .header("GxAjaxRequest", "1")
        .header("X-GXAUTH-TOKEN", auth_token)
        .header(reqwest::header::REFERER, APP_URL)
        .header(reqwest::header::ORIGIN, "https://siga.cps.sp.gov.br")
        .header(reqwest::header::ACCEPT, "*/*")
        .header(reqwest::header::ACCEPT_LANGUAGE, "pt-BR,pt;q=0.9,en;q=0.8")
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body.to_string());

    if let Some(token) = security_token {
        request = request.header("AJAX_SECURITY_TOKEN", token);
    }

    let response = request
        .send()
        .await
        .map_err(|error| format!("Falha ao enviar {label}: {error}"))?;
    let status = response.status().as_u16();
    let text = response
        .text()
        .await
        .map_err(|error| format!("Falha ao ler a resposta de {label}: {error}"))?;

    let value: Value = serde_json::from_str(&text).map_err(|_| {
        let snippet = text.chars().take(400).collect::<String>();
        format!("Resposta nao-JSON do SIGA em {label} (HTTP {status}): {snippet}")
    })?;

    Ok(GxOutcome { value })
}

pub async fn post_gx_event(
    state: &AppState,
    page: &GxPage,
    event: &str,
    button_id: Option<&str>,
    extra_parms: &[String],
) -> Result<GxOutcome, String> {
    let token = page
        .gx_state
        .get("GX_AUTH_APP")
        .and_then(Value::as_str)
        .ok_or_else(|| "GX_AUTH_APP ausente no GXState.".to_string())?;

    let mut parms: Vec<Value> = vec![
        Value::String(button_id.unwrap_or_default().to_string()),
        Value::String(String::new()),
    ];
    for extra in extra_parms {
        parms.push(Value::String(extra.clone()));
    }

    let body = serde_json::json!({
        "MPage": false,
        "cmpCtx": "",
        "parms": parms,
        "hsh": [],
        "objClass": "app",
        "pkgName": "GeneXus.Programs",
        "events": [event],
        "grids": {},
    });

    post_gx_json(state, page, token, body, event).await
}

pub async fn post_gx_body(
    state: &AppState,
    page: &GxPage,
    auth_token: &str,
    body: Value,
    label: &str,
) -> Result<GxOutcome, String> {
    post_gx_json(state, page, auth_token, body, label).await
}

pub fn collect_strings(value: &Value, out: &mut Vec<String>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    match value {
        Value::String(text) => {
            let text = if text.len() > 20_000 {
                text.chars().take(20_000).collect()
            } else {
                text.clone()
            };
            out.push(text);
        }
        Value::Array(items) => {
            for item in items {
                collect_strings(item, out, limit);
                if out.len() >= limit {
                    break;
                }
            }
        }
        Value::Object(map) => {
            for item in map.values() {
                collect_strings(item, out, limit);
                if out.len() >= limit {
                    break;
                }
            }
        }
        _ => {}
    }
}
