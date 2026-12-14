use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::LazyLock;
use std::time::Duration;

pub const API_BASE: &str = "https://generativelanguage.googleapis.com/v1beta";
const USER_AGENT: &str = "Discens/1.8";
const MAX_RESPONSE_BYTES: usize = 512 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub nome: String,
    pub descricao: String,
}

#[derive(Clone, Debug)]
pub enum GeminiError {
    ChaveInvalida,
    Limite,
    SemRede,
    Sobrecarregado,
    Outro(String),
}

impl GeminiError {
    pub fn code(&self) -> &'static str {
        match self {
            GeminiError::ChaveInvalida => "IA_CHAVE_INVALIDA",
            GeminiError::Limite => "IA_LIMITE",
            GeminiError::SemRede => "IA_SEM_REDE",
            GeminiError::Sobrecarregado => "IA_SOBRECARREGADA",
            GeminiError::Outro(_) => "IA_ERRO",
        }
    }

    pub fn message(&self) -> String {
        match self {
            GeminiError::ChaveInvalida => {
                "A chave não foi aceita. Confira se copiou inteira ou crie outra.".to_string()
            }
            GeminiError::Limite => {
                "Limite do período atingido. Suas fotos continuam na fila.".to_string()
            }
            GeminiError::SemRede => {
                "Sem conexão. Vou processar quando a internet voltar.".to_string()
            }
            GeminiError::Sobrecarregado => {
                "O Google está sobrecarregado agora. Vou tentar de novo em instantes.".to_string()
            }
            GeminiError::Outro(detail) => detail.clone(),
        }
    }

    pub fn message_chat(&self) -> String {
        match self {
            GeminiError::Limite => {
                "O limite de uso da sua chave foi atingido. Tente de novo em alguns minutos."
                    .to_string()
            }
            GeminiError::SemRede => "Sem conexão com a internet. Tente de novo.".to_string(),
            GeminiError::Sobrecarregado => {
                "O modelo do Google está com muita procura agora e não respondeu, mesmo depois de algumas tentativas. Isso costuma passar em poucos minutos: tente de novo daqui a pouco."
                    .to_string()
            }
            other => other.message(),
        }
    }

    pub fn to_app_error(&self) -> String {
        format!("{}: {}", self.code(), self.message())
    }

    pub fn retryable(&self) -> bool {
        matches!(
            self,
            GeminiError::Limite | GeminiError::SemRede | GeminiError::Sobrecarregado
        ) || matches!(self, GeminiError::Outro(detail) if detail.starts_with("HTTP 5"))
    }
}

const TENTATIVAS: u32 = 5;

fn espera_antes_de_tentar(tentativa: u32, erro: &GeminiError) -> Duration {
    let base_ms: u64 = match erro {
        GeminiError::Sobrecarregado => 1500,
        _ => 1000,
    };
    let exponencial = base_ms.saturating_mul(1u64 << tentativa.min(4));
    let variacao = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|agora| u64::from(agora.subsec_millis()))
        .unwrap_or(0)
        % (exponencial / 2 + 1);
    Duration::from_millis((exponencial + variacao).min(20_000))
}

fn esta_sobrecarregado(status: StatusCode, body: &str) -> bool {
    matches!(
        status,
        StatusCode::SERVICE_UNAVAILABLE | StatusCode::BAD_GATEWAY | StatusCode::GATEWAY_TIMEOUT
    ) || (status.is_server_error()
        && (body.contains("UNAVAILABLE")
            || body.contains("overloaded")
            || body.contains("high demand")))
}

static HTTP: LazyLock<Result<reqwest::Client, String>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .pool_idle_timeout(Duration::from_secs(90))
        .tcp_keepalive(Duration::from_secs(30))
        .build()
        .map_err(|error| format!("Preparar conexão: {error}"))
});

fn client() -> Result<reqwest::Client, GeminiError> {
    HTTP.as_ref()
        .map(Clone::clone)
        .map_err(|error| GeminiError::Outro(error.clone()))
}

fn snippet(body: &str) -> String {
    let clean = body.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() > 220 {
        format!("{}…", clean.chars().take(220).collect::<String>())
    } else {
        clean
    }
}

fn map_status(status: StatusCode, body: &str) -> GeminiError {
    match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => GeminiError::ChaveInvalida,
        StatusCode::TOO_MANY_REQUESTS => GeminiError::Limite,
        StatusCode::BAD_REQUEST
            if body.contains("API key not valid")
                || body.contains("API_KEY_INVALID")
                || body.contains("API key expired") =>
        {
            GeminiError::ChaveInvalida
        }
        StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND => {
            GeminiError::Outro(format!("A IA recusou o pedido: {}", snippet(body)))
        }
        status if esta_sobrecarregado(status, body) => GeminiError::Sobrecarregado,
        status if status.is_server_error() => {
            GeminiError::Outro(format!("HTTP {}: {}", status.as_u16(), snippet(body)))
        }
        status => GeminiError::Outro(format!(
            "Falha ao falar com o Google (HTTP {}): {}",
            status.as_u16(),
            snippet(body)
        )),
    }
}

fn map_request_error(error: reqwest::Error) -> GeminiError {
    if error.is_connect() || error.is_timeout() || error.is_request() {
        GeminiError::SemRede
    } else {
        GeminiError::Outro(format!("Falha de rede: {error}"))
    }
}

#[derive(Deserialize)]
struct ModelsResponse {
    #[serde(default)]
    models: Vec<RemoteModel>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemoteModel {
    name: String,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    supported_generation_methods: Vec<String>,
}

pub(crate) fn supports_image_input(id: &str) -> bool {
    let id = id.trim().trim_start_matches("models/").to_ascii_lowercase();
    if id.is_empty() {
        return false;
    }
    let blocked = [
        "embedding",
        "aqa",
        "tts",
        "native-audio",
        "image-generation",
        "imagen",
        "-image",
        "live",
    ];
    if blocked.iter().any(|needle| id.contains(*needle)) {
        return false;
    }
    if id.starts_with("gemini-flash") || id.starts_with("gemini-pro") {
        return true;
    }
    id.strip_prefix("gemini-")
        .map(|rest| {
            rest.chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>()
        })
        .and_then(|major| major.parse::<u32>().ok())
        .is_some_and(|major| major >= 3)
}

pub async fn list_models(api_key: &str) -> Result<Vec<ModelInfo>, GeminiError> {
    let client = client()?;
    let response = client
        .get(format!("{API_BASE}/models?pageSize=1000"))
        .timeout(Duration::from_secs(20))
        .header("x-goog-api-key", api_key)
        .send()
        .await
        .map_err(map_request_error)?;
    let status = response.status();
    let body = response.text().await.map_err(map_request_error)?;
    if !status.is_success() {
        return Err(map_status(status, &body));
    }
    let parsed: ModelsResponse = serde_json::from_str(&body)
        .map_err(|error| GeminiError::Outro(format!("Resposta inesperada do Google: {error}")))?;
    let mut models: Vec<ModelInfo> = parsed
        .models
        .into_iter()
        .filter(|model| {
            model
                .supported_generation_methods
                .iter()
                .any(|method| method == "generateContent")
                && supports_image_input(&model.name)
        })
        .map(|model| ModelInfo {
            id: model.name.trim_start_matches("models/").to_string(),
            nome: model
                .display_name
                .filter(|value| !value.trim().is_empty())
                .unwrap_or_else(|| model.name.trim_start_matches("models/").to_string()),
            descricao: model.description.unwrap_or_default(),
        })
        .collect();
    models.sort_by(|left, right| left.nome.cmp(&right.nome));
    models.dedup_by(|left, right| left.id == right.id);
    if models.is_empty() {
        return Err(GeminiError::Outro(
            "Nenhum modelo de imagem disponível para esta chave.".to_string(),
        ));
    }
    Ok(models)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GenerateResponse {
    #[serde(default)]
    candidates: Vec<Candidate>,
    #[serde(default)]
    prompt_feedback: Option<PromptFeedback>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Candidate {
    #[serde(default)]
    content: Option<Content>,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PromptFeedback {
    #[serde(default)]
    block_reason: Option<String>,
}

#[derive(Deserialize)]
struct Content {
    #[serde(default)]
    parts: Vec<Part>,
}

#[derive(Deserialize)]
struct Part {
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    thought: bool,
}

fn extract_text(body: &str, assunto: &str) -> Result<String, GeminiError> {
    if body.len() > MAX_RESPONSE_BYTES {
        return Err(GeminiError::Outro(
            "A resposta da IA veio grande demais.".to_string(),
        ));
    }
    let parsed: GenerateResponse = serde_json::from_str(body)
        .map_err(|error| GeminiError::Outro(format!("Resposta inválida da IA: {error}")))?;
    if let Some(reason) = parsed
        .prompt_feedback
        .and_then(|feedback| feedback.block_reason)
        .filter(|value| !value.is_empty())
    {
        return Err(GeminiError::Outro(format!(
            "A IA não pôde analisar {assunto} ({reason})."
        )));
    }
    let mut text = String::new();
    for candidate in parsed.candidates {
        if candidate.finish_reason.as_deref() == Some("SAFETY") {
            return Err(GeminiError::Outro(format!(
                "A IA recusou o conteúdo de {assunto}."
            )));
        }
        if let Some(content) = candidate.content {
            for part in content.parts {
                if part.thought {
                    continue;
                }
                if let Some(value) = part.text {
                    text.push_str(&value);
                }
            }
        }
        if !text.trim().is_empty() {
            break;
        }
    }
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err(GeminiError::Outro(format!(
            "A IA não retornou texto para {assunto}."
        )));
    }
    Ok(text)
}

async fn post_generate(
    api_key: &str,
    model: &str,
    payload: &Value,
    timeout: Duration,
    assunto: &str,
) -> Result<String, GeminiError> {
    let client = client()?;
    let model = model.trim().trim_start_matches("models/");
    if model.is_empty() {
        return Err(GeminiError::Outro(
            "Escolha um modelo do Google em Integrações.".to_string(),
        ));
    }
    let url = format!("{API_BASE}/models/{model}:generateContent");
    let mut last_error = GeminiError::Outro("Falha ao falar com o Google.".to_string());
    for attempt in 0..TENTATIVAS {
        let ultima = attempt + 1 == TENTATIVAS;
        let response = client
            .post(&url)
            .timeout(timeout)
            .header("x-goog-api-key", api_key)
            .json(payload)
            .send()
            .await;
        let error = match response {
            Ok(response) => {
                let status = response.status();
                let body = response.text().await.map_err(map_request_error)?;
                if status.is_success() {
                    return extract_text(&body, assunto);
                }
                map_status(status, &body)
            }
            Err(error) => map_request_error(error),
        };
        if !error.retryable() || ultima {
            return Err(error);
        }
        tokio::time::sleep(espera_antes_de_tentar(attempt, &error)).await;
        last_error = error;
    }
    Err(last_error)
}

pub async fn generate_json(
    api_key: &str,
    model: &str,
    prompt: &str,
    image: &[u8],
    mime: &str,
) -> Result<String, GeminiError> {
    let payload = json!({
        "contents": [{
            "role": "user",
            "parts": [
                { "text": prompt },
                { "inline_data": { "mime_type": mime, "data": STANDARD.encode(image) } }
            ]
        }],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.15
        }
    });
    post_generate(
        api_key,
        model,
        &payload,
        Duration::from_secs(90),
        "esta imagem",
    )
    .await
}

pub fn text_part(text: &str) -> Value {
    json!({ "text": text })
}

pub fn inline_part(mime: &str, data: &[u8]) -> Value {
    json!({ "inline_data": { "mime_type": mime, "data": STANDARD.encode(data) } })
}

pub fn content(role: &str, parts: Vec<Value>) -> Value {
    json!({ "role": role, "parts": parts })
}

fn recusou_pedido(error: &GeminiError) -> bool {
    matches!(error, GeminiError::Outro(detail) if detail.starts_with("A IA recusou o pedido"))
}

fn trecho_do_evento(parsed: &GenerateResponse, assunto: &str) -> Result<String, GeminiError> {
    if let Some(reason) = parsed
        .prompt_feedback
        .as_ref()
        .and_then(|feedback| feedback.block_reason.as_deref())
        .filter(|value| !value.is_empty())
    {
        return Err(GeminiError::Outro(format!(
            "A IA não pôde analisar {assunto} ({reason})."
        )));
    }
    let mut texto = String::new();
    for candidate in &parsed.candidates {
        if candidate.finish_reason.as_deref() == Some("SAFETY") {
            return Err(GeminiError::Outro(format!(
                "A IA recusou o conteúdo de {assunto}."
            )));
        }
        if let Some(content) = candidate.content.as_ref() {
            for part in &content.parts {
                if part.thought {
                    continue;
                }
                if let Some(value) = part.text.as_deref() {
                    texto.push_str(value);
                }
            }
        }
        if !texto.is_empty() {
            break;
        }
    }
    Ok(texto)
}

fn erro_no_evento(json: &str) -> Option<GeminiError> {
    let valor: Value = serde_json::from_str(json).ok()?;
    let erro = valor.get("error")?;
    let codigo = erro
        .get("code")
        .and_then(Value::as_u64)
        .and_then(|codigo| u16::try_from(codigo).ok())
        .and_then(|codigo| StatusCode::from_u16(codigo).ok())
        .unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    Some(map_status(codigo, json))
}

async fn transmitir_uma_vez<F: FnMut(&str), R: FnMut(u32, u32)>(
    api_key: &str,
    model: &str,
    payload: &Value,
    timeout: Duration,
    ao_receber: &mut F,
    ao_retentar: &mut R,
) -> Result<String, GeminiError> {
    let client = client()?;
    let model = model.trim().trim_start_matches("models/");
    if model.is_empty() {
        return Err(GeminiError::Outro(
            "Escolha um modelo do Google em Integrações.".to_string(),
        ));
    }
    let url = format!("{API_BASE}/models/{model}:streamGenerateContent?alt=sse");
    let mut ultimo = GeminiError::Outro("Falha ao falar com o Google.".to_string());
    for tentativa in 0..TENTATIVAS {
        let ultima = tentativa + 1 == TENTATIVAS;
        match transmitir_tentativa(&client, &url, api_key, payload, timeout, ao_receber).await {
            Ok(texto) => return Ok(texto),
            Err((erro, ja_exibiu)) => {
                if ja_exibiu || !erro.retryable() || ultima {
                    return Err(erro);
                }
                ao_retentar(tentativa + 2, TENTATIVAS);
                tokio::time::sleep(espera_antes_de_tentar(tentativa, &erro)).await;
                ultimo = erro;
            }
        }
    }
    Err(ultimo)
}

async fn transmitir_tentativa<F: FnMut(&str)>(
    client: &reqwest::Client,
    url: &str,
    api_key: &str,
    payload: &Value,
    timeout: Duration,
    ao_receber: &mut F,
) -> Result<String, (GeminiError, bool)> {
    let sem_texto = |erro: GeminiError| (erro, false);
    {
        let resposta = client
            .post(url)
            .timeout(timeout)
            .header("x-goog-api-key", api_key)
            .json(payload)
            .send()
            .await;
        let mut resposta = resposta.map_err(|erro| sem_texto(map_request_error(erro)))?;
        let status = resposta.status();
        if !status.is_success() {
            let corpo = resposta
                .text()
                .await
                .map_err(|erro| sem_texto(map_request_error(erro)))?;
            return Err(sem_texto(map_status(status, &corpo)));
        }

        let mut pendente: Vec<u8> = Vec::new();
        let mut acumulado = String::new();
        loop {
            let exibiu = !acumulado.is_empty();
            let pedaco = resposta
                .chunk()
                .await
                .map_err(|erro| (map_request_error(erro), exibiu))?;
            let terminou = pedaco.is_none();
            if let Some(pedaco) = pedaco {
                pendente.extend_from_slice(&pedaco);
            } else if !pendente.is_empty() && !pendente.ends_with(b"\n") {
                pendente.push(b'\n');
            }
            while let Some(posicao) = pendente.iter().position(|byte| *byte == b'\n') {
                let linha_bytes: Vec<u8> = pendente.drain(..=posicao).collect();
                let linha = String::from_utf8_lossy(&linha_bytes);
                let linha = linha.trim();
                let Some(json) = linha.strip_prefix("data:") else {
                    continue;
                };
                let json = json.trim();
                if json.is_empty() || json == "[DONE]" {
                    continue;
                }
                let exibiu = !acumulado.is_empty();
                if let Some(erro) = erro_no_evento(json) {
                    return Err((erro, exibiu));
                }
                let evento: GenerateResponse = serde_json::from_str(json).map_err(|erro| {
                    (
                        GeminiError::Outro(format!("Resposta inválida da IA: {erro}")),
                        exibiu,
                    )
                })?;
                let trecho =
                    trecho_do_evento(&evento, "esta conversa").map_err(|erro| (erro, exibiu))?;
                if !trecho.is_empty() {
                    acumulado.push_str(&trecho);
                    if acumulado.len() > MAX_RESPONSE_BYTES {
                        return Err((
                            GeminiError::Outro("A resposta da IA veio grande demais.".to_string()),
                            true,
                        ));
                    }
                    ao_receber(&acumulado);
                }
            }
            if terminou {
                break;
            }
        }
        let acumulado = acumulado.trim().to_string();
        if acumulado.is_empty() {
            return Err(sem_texto(GeminiError::Outro(
                "A IA não retornou texto para esta conversa.".to_string(),
            )));
        }
        Ok(acumulado)
    }
}

#[allow(clippy::too_many_arguments)]
pub async fn stream_text<F: FnMut(&str), R: FnMut(u32, u32)>(
    api_key: &str,
    model: &str,
    system: &str,
    contents: Vec<Value>,
    max_tokens: u32,
    timeout_secs: u64,
    raciocinio: &[&str],
    mut ao_receber: F,
    mut ao_retentar: R,
) -> Result<String, GeminiError> {
    let blocks: Vec<Value> = [
        "HARM_CATEGORY_HARASSMENT",
        "HARM_CATEGORY_HATE_SPEECH",
        "HARM_CATEGORY_SEXUALLY_EXPLICIT",
        "HARM_CATEGORY_DANGEROUS_CONTENT",
    ]
    .iter()
    .map(|category| json!({ "category": category, "threshold": "BLOCK_MEDIUM_AND_ABOVE" }))
    .collect();
    let mut tentativas: Vec<Option<&str>> = raciocinio.iter().map(|nivel| Some(*nivel)).collect();
    tentativas.push(None);
    let mut ultimo = GeminiError::Outro("Falha ao falar com o Google.".to_string());
    for nivel in tentativas {
        let mut config = json!({
            "temperature": 0.3,
            "maxOutputTokens": max_tokens
        });
        if let Some(nivel) = nivel {
            config["thinkingConfig"] = json!({ "thinkingLevel": nivel });
        }
        let payload = json!({
            "systemInstruction": { "parts": [{ "text": system }] },
            "contents": contents,
            "generationConfig": config,
            "safetySettings": blocks
        });
        match transmitir_uma_vez(
            api_key,
            model,
            &payload,
            Duration::from_secs(timeout_secs),
            &mut ao_receber,
            &mut ao_retentar,
        )
        .await
        {
            Ok(texto) => return Ok(texto),
            Err(error) if nivel.is_some() && recusou_pedido(&error) => ultimo = error,
            Err(error) => return Err(error),
        }
    }
    Err(ultimo)
}

pub fn parse_json_value(text: &str) -> Result<Value, String> {
    let trimmed = text.trim();
    let trimmed = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .unwrap_or(trimmed)
        .trim();
    let trimmed = trimmed.strip_suffix("```").unwrap_or(trimmed).trim();
    let start = trimmed.find('{');
    let end = trimmed.rfind('}');
    let slice = match (start, end) {
        (Some(start), Some(end)) if end > start => &trimmed[start..=end],
        _ => trimmed,
    };
    serde_json::from_str(slice).map_err(|error| format!("JSON inválido: {error}"))
}

#[cfg(test)]
mod tests {
    use super::{
        Duration, GeminiError, GenerateResponse, StatusCode, erro_no_evento,
        espera_antes_de_tentar, map_status, supports_image_input, trecho_do_evento,
    };

    #[test]
    fn le_trecho_de_evento_em_camel_case() {
        let json = r#"{"candidates":[{"content":{"parts":[{"text":"Olá"},{"text":" mundo"},{"text":"pensando","thought":true}]},"finishReason":"STOP"}]}"#;
        let evento: GenerateResponse = serde_json::from_str(json).expect("json");
        assert_eq!(trecho_do_evento(&evento, "x").expect("texto"), "Olá mundo");
    }

    #[test]
    fn alta_demanda_vira_erro_de_sobrecarga() {
        let corpo = r#"{ "error": { "code": 503, "message": "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.", "status": "UNAVAILABLE" } }"#;
        let erro = map_status(StatusCode::SERVICE_UNAVAILABLE, corpo);
        assert!(matches!(erro, GeminiError::Sobrecarregado));
        assert!(erro.retryable());
        assert_eq!(erro.code(), "IA_SOBRECARREGADA");
        assert!(!erro.message_chat().contains("HTTP"));
        assert!(matches!(
            erro_no_evento(corpo),
            Some(GeminiError::Sobrecarregado)
        ));
        assert!(erro_no_evento(r#"{"candidates":[]}"#).is_none());
        assert!(matches!(
            map_status(StatusCode::INTERNAL_SERVER_ERROR, "falha interna"),
            GeminiError::Outro(_)
        ));
    }

    #[test]
    fn espera_cresce_e_tem_teto() {
        let erro = GeminiError::Sobrecarregado;
        let primeira = espera_antes_de_tentar(0, &erro);
        let terceira = espera_antes_de_tentar(2, &erro);
        assert!(primeira >= Duration::from_millis(1500));
        assert!(terceira >= Duration::from_millis(6000));
        assert!(espera_antes_de_tentar(10, &erro) <= Duration::from_secs(20));
    }

    #[test]
    fn evento_com_bloqueio_vira_erro() {
        let seguranca = r#"{"candidates":[{"finishReason":"SAFETY"}]}"#;
        let evento: GenerateResponse = serde_json::from_str(seguranca).expect("json");
        assert!(trecho_do_evento(&evento, "x").is_err());
        let bloqueado = r#"{"promptFeedback":{"blockReason":"OTHER"}}"#;
        let evento: GenerateResponse = serde_json::from_str(bloqueado).expect("json");
        assert!(trecho_do_evento(&evento, "x").is_err());
    }

    #[test]
    fn lista_so_modelos_atuais() {
        assert!(supports_image_input("models/gemini-3.5-flash"));
        assert!(supports_image_input("gemini-3-flash-preview"));
        assert!(supports_image_input("gemini-flash-latest"));
        assert!(!supports_image_input("gemini-2.5-flash"));
        assert!(!supports_image_input("gemini-2.5-pro"));
        assert!(!supports_image_input("gemini-2.0-flash"));
        assert!(!supports_image_input("gemini-1.5-pro"));
        assert!(!supports_image_input("gemini-3-pro-image-preview"));
    }
}
