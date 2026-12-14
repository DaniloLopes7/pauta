pub mod img;

use crate::db;
use crate::gemini::{self, GeminiError};
use crate::google_ia;
use crate::notes;
use chrono::{
    Datelike, Duration as ChronoDuration, Local, NaiveDate, NaiveDateTime, NaiveTime,
    SecondsFormat, Timelike, Utc,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const PROMPT: &str = r#"Transcreva esta lousa de aula, em português do Brasil, preservando o layout original do quadro.
Regras:
- Reproduza o texto na mesma disposição espacial: mesma ordem de linhas, colunas lado a lado, recuos, alinhamentos, setas, chaves e caixas.
- Use espaços (não tabs) para alinhar colunas e manter o layout; preserve as quebras de linha.
- Não resuma, não reordene, não corrija a estrutura, não crie tópicos nem seções e não acrescente títulos que não estejam escritos.
- Mantenha fórmulas, símbolos, abreviações e erros como estão.
- Não invente nem complete texto ilegível; transcreva apenas o que conseguir ler.
- Liste à parte, em `compromissos`, somente datas, provas e entregas citadas.
Responda apenas em JSON no formato:
{"titulo":"","layout":"","compromissos":[]}"#;

static PROCESSING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AulaCandidata {
    pub chave: String,
    pub rotulo: String,
    pub disciplina_codigo: Option<String>,
    pub disciplina_nome: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidacaoLousa {
    pub estado: String,
    pub motivos: Vec<String>,
    pub porcentagem_coberta: f64,
    pub precisa_ajuste: bool,
    pub confianca: f64,
    pub cantos: Vec<[f64; 2]>,
    pub previa: String,
    pub original: String,
    pub mascara: String,
    pub capturada_em: String,
    pub aulas: Vec<AulaCandidata>,
    pub permitir_aceitar: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Lousa {
    pub id: String,
    pub nota_id: Option<String>,
    pub status: String,
    pub capturada_em: String,
    pub disciplina_codigo: Option<String>,
    pub disciplina_nome: Option<String>,
    pub aula_chave: Option<String>,
    pub erro: Option<String>,
    pub tentativas: i64,
    pub criada_em: String,
    pub atualizada_em: String,
    pub markdown: Option<String>,
    pub previa: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub struct Topico {
    #[serde(default)]
    pub texto: String,
    #[serde(default)]
    pub filhos: Vec<Topico>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub struct LousaResultado {
    #[serde(default)]
    pub titulo: String,
    #[serde(default)]
    pub layout: String,
    #[serde(default)]
    pub topicos: Vec<Topico>,
    #[serde(default)]
    pub texto_corrido: String,
    #[serde(default)]
    pub compromissos: Vec<Value>,
}

pub fn config(app: &AppHandle) -> img::LousaConfig {
    let Ok(dir) = app.path().app_data_dir() else {
        return img::LousaConfig::default();
    };
    let path = dir.join("lousa-config.json");
    if !path.exists() {
        if let Ok(raw) = serde_json::to_string_pretty(&img::LousaConfig::default()) {
            let _ = fs::create_dir_all(&dir);
            let _ = fs::write(&path, raw);
        }
        return img::LousaConfig::default();
    }
    fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<img::LousaConfig>(&raw).ok())
        .unwrap_or_default()
}

fn now_local() -> String {
    Local::now()
        .naive_local()
        .format("%Y-%m-%dT%H:%M:%S")
        .to_string()
}

fn retry_at(seconds: u64) -> String {
    (Utc::now() + ChronoDuration::seconds(seconds as i64))
        .to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn parse_local(value: &str) -> Option<NaiveDateTime> {
    let value = value.trim();
    NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M:%S")
        .ok()
        .or_else(|| NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M").ok())
        .or_else(|| {
            value
                .get(0..10)
                .and_then(|date| NaiveDate::parse_from_str(date, "%Y-%m-%d").ok())
                .and_then(|date| date.and_hms_opt(0, 0, 0))
        })
}

fn minutes_of(value: &str) -> Option<i64> {
    let time = NaiveTime::parse_from_str(value.trim(), "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(value.trim(), "%H:%M:%S"))
        .ok()?;
    Some(time.hour() as i64 * 60 + time.minute() as i64)
}

fn normalize(value: &str) -> String {
    value
        .to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            other => other,
        })
        .collect()
}

fn day_from_name(value: &str) -> Option<u32> {
    let normalized = normalize(value);
    if normalized.starts_with("seg") {
        Some(0)
    } else if normalized.starts_with("ter") {
        Some(1)
    } else if normalized.starts_with("qua") {
        Some(2)
    } else if normalized.starts_with("qui") {
        Some(3)
    } else if normalized.starts_with("sex") {
        Some(4)
    } else if normalized.starts_with("sab") {
        Some(5)
    } else if normalized.starts_with("dom") {
        Some(6)
    } else {
        None
    }
}

fn date_part(value: &str) -> Option<String> {
    value.get(0..10).map(|part| part.to_string())
}

fn title_date(captured: &str) -> String {
    let Some(parsed) = parse_local(captured) else {
        return captured.to_string();
    };
    format!(
        "{:02}/{:02}/{} {:02}:{:02}",
        parsed.day(),
        parsed.month(),
        parsed.year(),
        parsed.hour(),
        parsed.minute()
    )
}

pub fn aulas_candidatas(app: &AppHandle, captured: &str) -> Vec<AulaCandidata> {
    let Some(captured_at) = parse_local(captured) else {
        return Vec::new();
    };
    let Ok(Some(data)) = db::latest_data(app) else {
        return Vec::new();
    };
    let weekday = captured_at.weekday().num_days_from_monday();
    let date = captured_at.format("%Y-%m-%d").to_string();
    let photo_minutes = captured_at.hour() as i64 * 60 + captured_at.minute() as i64;
    let mut out: Vec<AulaCandidata> = Vec::new();

    for lesson in &data.lessons {
        let Some(raw_date) = lesson
            .realized_at
            .as_deref()
            .or(lesson.date.as_deref())
            .and_then(date_part)
        else {
            continue;
        };
        if raw_date != date {
            continue;
        }
        let label = lesson
            .title
            .clone()
            .or_else(|| lesson.discipline_name.clone())
            .unwrap_or_else(|| "Aula".to_string());
        let chave = lesson
            .id
            .as_deref()
            .map(|id| format!("lesson:{id}"))
            .unwrap_or_else(|| {
                format!(
                    "lesson:{}:{}",
                    lesson.discipline_code.clone().unwrap_or_default(),
                    label
                )
            });
        out.push(AulaCandidata {
            chave,
            rotulo: match lesson.discipline_name.as_deref() {
                Some(discipline) => format!("{label} · {discipline}"),
                None => label,
            },
            disciplina_codigo: lesson.discipline_code.clone(),
            disciplina_nome: lesson.discipline_name.clone(),
        });
    }

    for slot in &data.schedule {
        let Some(day) = slot.day.as_deref().and_then(day_from_name) else {
            continue;
        };
        if day != weekday {
            continue;
        }
        let (Some(start_raw), Some(end_raw)) = (slot.start.as_deref(), slot.end.as_deref()) else {
            continue;
        };
        let (Some(start), Some(end)) = (minutes_of(start_raw), minutes_of(end_raw)) else {
            continue;
        };
        if photo_minutes < start - 15 || photo_minutes > end + 15 {
            continue;
        }
        let name = slot
            .name
            .clone()
            .or(slot.code.clone())
            .unwrap_or_else(|| "Aula".to_string());
        out.push(AulaCandidata {
            chave: format!(
                "slot:{}:{}:{}",
                slot.code.clone().unwrap_or_else(|| name.clone()),
                date,
                start_raw
            ),
            rotulo: format!("{name} · {start_raw}–{end_raw}"),
            disciplina_codigo: slot.code.clone(),
            disciplina_nome: slot.name.clone(),
        });
    }

    out.dedup_by(|left, right| left.chave == right.chave);
    out
}

fn validate_impl(
    app: &AppHandle,
    path: &str,
    corners: Option<Vec<[f64; 2]>>,
) -> Result<ValidacaoLousa, String> {
    let config = config(app);
    let (image, meta) = img::load_photo(&PathBuf::from(path))?;
    let manual = corners.filter(|list| {
        list.len() == 4
            && list
                .iter()
                .flatten()
                .all(|value| (0.0..=1.0).contains(value))
    });
    let detection = img::detect_corners(&image);
    let (corners, confidence, manual_used) = match manual {
        Some(list) => ([list[0], list[1], list[2], list[3]], 1.0, true),
        None => (detection.corners, detection.confidence, false),
    };
    let rectified = img::rectify(&image, &corners, config.preview_width);
    let analysis = img::analyze(&rectified, &config)?;
    let original_preview = img::resize_max(&image, config.preview_width.max(1200));
    let original_jpeg = img::encode_jpeg(&original_preview, 85)?;
    let captured = meta.taken_at.clone().unwrap_or_else(now_local);
    let candidates = aulas_candidatas(app, &captured);
    let precisa_ajuste = !manual_used && confidence < 0.45;
    let mut motivos = analysis.motivos;
    if precisa_ajuste {
        motivos.push("Confirme os cantos da lousa para melhorar o recorte.".to_string());
    }
    Ok(ValidacaoLousa {
        estado: analysis.estado.to_string(),
        motivos,
        porcentagem_coberta: analysis.cobertura,
        precisa_ajuste,
        confianca: confidence,
        cantos: corners.iter().map(|point| [point[0], point[1]]).collect(),
        previa: img::data_url(&analysis.preview_jpeg),
        original: img::data_url(&original_jpeg),
        mascara: img::data_url(&analysis.mask_jpeg),
        capturada_em: captured,
        aulas: candidates,
        permitir_aceitar: config.permitir_aceitar,
    })
}

#[tauri::command]
pub async fn validar_foto_lousa(
    app: AppHandle,
    caminho: String,
    cantos: Option<Vec<[f64; 2]>>,
) -> Result<ValidacaoLousa, String> {
    if !cfg!(desktop) {
        return Err(
            "LOUSA_INDISPONIVEL: a foto da lousa está disponível apenas no computador.".to_string(),
        );
    }
    tauri::async_runtime::spawn_blocking(move || validate_impl(&app, &caminho, cantos))
        .await
        .map_err(|error| format!("Analisar foto: {error}"))?
}

fn sha256_file(path: &str) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|error| format!("ler foto: {error}"))?;
    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    Ok(hex::encode(hasher.finalize()))
}

fn fetch_lousa(connection: &rusqlite::Connection, id: &str) -> Result<Lousa, String> {
    connection
        .query_row(
            "SELECT id, nota_id, status, capturada_em, disciplina_codigo, disciplina_nome, aula_chave, erro, tentativas, criada_em, atualizada_em, markdown
             FROM foto_lousa WHERE id = ?1",
            [id],
            |row| {
                Ok(Lousa {
                    id: row.get(0)?,
                    nota_id: row.get(1)?,
                    status: row.get(2)?,
                    capturada_em: row.get(3)?,
                    disciplina_codigo: row.get(4)?,
                    disciplina_nome: row.get(5)?,
                    aula_chave: row.get(6)?,
                    erro: row.get(7)?,
                    tentativas: row.get(8)?,
                    criada_em: row.get(9)?,
                    atualizada_em: row.get(10)?,
                    markdown: row.get(11)?,
                    previa: None,
                })
            },
        )
        .map_err(|error| format!("ler foto da lousa: {error}"))
}

fn save_impl(
    app: &AppHandle,
    path: &str,
    accept: bool,
    corners: Option<Vec<[f64; 2]>>,
    aula_chave: Option<String>,
    nota_id: Option<String>,
) -> Result<Lousa, String> {
    let config = config(app);
    let hash = sha256_file(path)?;

    let (image, meta) = img::load_photo(&PathBuf::from(path))?;
    let manual = corners.filter(|list| {
        list.len() == 4
            && list
                .iter()
                .flatten()
                .all(|value| (0.0..=1.0).contains(value))
    });
    let detection = img::detect_corners(&image);
    let corners = match manual {
        Some(list) => [list[0], list[1], list[2], list[3]],
        None => detection.corners,
    };
    let preview_rectified = img::rectify(&image, &corners, config.preview_width);
    let analysis = img::analyze(&preview_rectified, &config)?;
    if analysis.estado == "recusada" && !accept {
        return Err(format!(
            "LOUSA_RECUSADA: {}",
            analysis
                .motivos
                .first()
                .cloned()
                .unwrap_or_else(|| "Não foi possível usar esta foto.".to_string())
        ));
    }

    let full = img::rectify(&image, &corners, config.rectified_width);
    let cleaned = img::clean(&full, &config);
    let cleaned_jpeg = img::encode_jpeg(&cleaned, config.jpeg_quality)?;
    let preview = img::resize_max(
        &image::DynamicImage::ImageRgb8(cleaned.clone()),
        config.preview_width,
    );
    let preview_jpeg = img::encode_jpeg(&preview, 80)?;
    let original = img::resize_max(&image, image.width().max(image.height()));
    let original_jpeg = img::encode_jpeg(&original, 95)?;

    let id = notes::new_id()?;
    let dir = notes::lousa_dir(app)?;
    let original_path = dir.join(format!("{id}-original.jpg"));
    let cleaned_path = dir.join(format!("{id}-limpa.jpg"));
    let preview_path = dir.join(format!("{id}-previa.jpg"));
    fs::write(&original_path, &original_jpeg).map_err(|error| format!("salvar foto: {error}"))?;
    fs::write(&cleaned_path, &cleaned_jpeg).map_err(|error| format!("salvar foto: {error}"))?;
    fs::write(&preview_path, &preview_jpeg).map_err(|error| format!("salvar foto: {error}"))?;

    let captured = meta.taken_at.clone().unwrap_or_else(now_local);
    let candidates = aulas_candidatas(app, &captured);
    let chosen = aula_chave.and_then(|key| {
        candidates
            .iter()
            .find(|candidate| candidate.chave == key)
            .cloned()
    });
    let (disciplina_codigo, disciplina_nome, aula_chave) = match chosen {
        Some(candidate) => (
            candidate.disciplina_codigo,
            candidate.disciplina_nome,
            Some(candidate.chave),
        ),
        None => (None, None, None),
    };

    let now = notes::now_iso();
    let connection = notes::connect(app)?;
    connection
        .execute(
            "INSERT INTO foto_lousa (id, nota_id, status, caminho_original, caminho_limpa, caminho_preview, hash_imagem, capturada_em, disciplina_codigo, disciplina_nome, aula_chave, tentativas, proxima_tentativa, criada_em, atualizada_em)
             VALUES (?1, ?2, 'na_fila', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, ?11, ?12, ?12)",
            rusqlite::params![
                id,
                nota_id,
                original_path.to_string_lossy().to_string(),
                cleaned_path.to_string_lossy().to_string(),
                preview_path.to_string_lossy().to_string(),
                hash,
                captured,
                disciplina_codigo,
                disciplina_nome,
                aula_chave,
                now,
                now,
            ],
        )
        .map_err(|error| format!("registrar foto: {error}"))?;
    let _ = app.emit(
        "pauta://lousa-atualizada",
        json!({ "id": id, "status": "na_fila", "notaId": nota_id }),
    );
    fetch_lousa(&connection, &id)
}

#[tauri::command]
pub async fn salvar_foto_lousa(
    app: AppHandle,
    caminho: String,
    aceitar: bool,
    cantos: Option<Vec<[f64; 2]>>,
    aula_chave: Option<String>,
    nota_id: Option<String>,
) -> Result<Lousa, String> {
    if !cfg!(desktop) {
        return Err(
            "LOUSA_INDISPONIVEL: a foto da lousa está disponível apenas no computador.".to_string(),
        );
    }
    tauri::async_runtime::spawn_blocking(move || {
        save_impl(&app, &caminho, aceitar, cantos, aula_chave, nota_id)
    })
    .await
    .map_err(|error| format!("Salvar foto: {error}"))?
}

fn sanitize_text(value: &str, limit: usize) -> String {
    let clean: String = value
        .chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .collect();
    let trimmed = clean.trim();
    if trimmed.chars().count() > limit {
        trimmed.chars().take(limit).collect::<String>() + "…"
    } else {
        trimmed.to_string()
    }
}

fn sanitize_layout(value: &str, limit: usize) -> String {
    let clean: String = value
        .chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .collect();
    let trimmed = clean.trim_start_matches(['\n', '\r']).trim_end();
    if trimmed.chars().count() > limit {
        trimmed.chars().take(limit).collect::<String>() + "…"
    } else {
        trimmed.to_string()
    }
}

fn sanitize_topics(topics: &mut Vec<Topico>, depth: usize, budget: &mut usize) {
    if depth >= 6 || *budget == 0 {
        topics.clear();
        return;
    }
    topics.truncate(*budget);
    for topic in topics.iter_mut() {
        *budget = budget.saturating_sub(1);
        topic.texto = sanitize_text(&topic.texto, 2000);
        sanitize_topics(&mut topic.filhos, depth + 1, budget);
        if *budget == 0 {
            break;
        }
    }
}

fn compromisso_text(value: &Value) -> Option<String> {
    if let Some(text) = value.as_str() {
        let text = sanitize_text(text, 500);
        return if text.is_empty() { None } else { Some(text) };
    }
    let object = value.as_object()?;
    let title = object
        .get("texto")
        .or_else(|| object.get("descricao"))
        .or_else(|| object.get("titulo"))
        .or_else(|| object.get("descrição"))
        .and_then(Value::as_str)
        .map(|text| sanitize_text(text, 400))
        .filter(|text| !text.is_empty())?;
    let when = object
        .get("data")
        .or_else(|| object.get("quando"))
        .and_then(Value::as_str)
        .map(|text| sanitize_text(text, 80))
        .filter(|text| !text.is_empty());
    Some(match when {
        Some(when) => format!("{title} — {when}"),
        None => title,
    })
}

fn push_topic(topic: &Topico, depth: usize, out: &mut String) {
    let text = topic.texto.trim();
    if !text.is_empty() {
        let indent = "  ".repeat(depth);
        out.push_str(&format!("{indent}- {text}\n"));
    }
    for child in &topic.filhos {
        push_topic(child, depth + 1, out);
    }
}

fn code_fence(text: &str) -> String {
    let mut longest = 0usize;
    let mut run = 0usize;
    for c in text.chars() {
        if c == '`' {
            run += 1;
            longest = longest.max(run);
        } else {
            run = 0;
        }
    }
    "`".repeat((longest + 1).max(3))
}

pub fn markdown_from(result: &LousaResultado) -> String {
    let mut out = String::new();
    let layout = sanitize_layout(&result.layout, 20000);
    if !layout.is_empty() {
        let fence = code_fence(&layout);
        out.push_str(&format!("{fence}text\n{layout}\n{fence}\n\n"));
    } else {
        let title = result.titulo.trim();
        if !title.is_empty() {
            out.push_str(&format!("# {}\n\n", sanitize_text(title, 160)));
        }
        if !result.topicos.is_empty() {
            for topic in &result.topicos {
                push_topic(topic, 0, &mut out);
            }
            out.push('\n');
        }
        let body = sanitize_text(&result.texto_corrido, 20000);
        if !body.is_empty() {
            if !result.topicos.is_empty() {
                out.push_str("## Texto corrido\n\n");
            }
            out.push_str(&body);
            out.push_str("\n\n");
        }
    }
    if layout.is_empty() {
        let commitments: Vec<String> = result
            .compromissos
            .iter()
            .filter_map(compromisso_text)
            .collect();
        if !commitments.is_empty() {
            out.push_str("## Compromissos\n\n");
            for item in commitments {
                out.push_str(&format!("- {item}\n"));
            }
            out.push('\n');
        }
    }
    let text = out.trim().to_string();
    if text.is_empty() {
        "_A IA não encontrou texto legível nesta lousa._".to_string()
    } else {
        format!("{text}\n")
    }
}

fn parse_resultado(raw: &str) -> Result<LousaResultado, String> {
    let value = gemini::parse_json_value(raw)?;
    let mut parsed: LousaResultado = serde_json::from_value(value)
        .map_err(|error| format!("Formato inesperado da IA: {error}"))?;
    parsed.titulo = sanitize_text(&parsed.titulo, 160);
    parsed.layout = sanitize_layout(&parsed.layout, 20000);
    parsed.texto_corrido = sanitize_text(&parsed.texto_corrido, 20000);
    let mut budget = 200usize;
    sanitize_topics(&mut parsed.topicos, 0, &mut budget);
    parsed.compromissos.truncate(40);
    let empty = parsed.layout.is_empty()
        && parsed.texto_corrido.is_empty()
        && parsed
            .topicos
            .iter()
            .all(|topic| topic.texto.trim().is_empty())
        && parsed.compromissos.is_empty();
    if empty {
        return Err("A IA não retornou conteúdo útil para esta imagem.".to_string());
    }
    Ok(parsed)
}

fn note_title(lousa: &Lousa, result: &LousaResultado) -> String {
    if !result.titulo.trim().is_empty() {
        return format!("Lousa · {}", result.titulo.trim());
    }
    let discipline = lousa
        .disciplina_nome
        .clone()
        .or_else(|| lousa.disciplina_codigo.clone());
    match discipline {
        Some(name) => format!("Lousa · {name} · {}", title_date(&lousa.capturada_em)),
        None => format!("Lousa · {}", title_date(&lousa.capturada_em)),
    }
}

fn append_block(markdown: &str, captured: &str) -> String {
    format!("## Lousa — {}\n\n{}", title_date(captured), markdown.trim())
}

struct Pending {
    lousa: Lousa,
    cleaned_path: String,
}

fn next_pending(app: &AppHandle) -> Result<Option<Pending>, String> {
    let connection = notes::connect(app)?;
    let now = notes::now_iso();
    let row = connection
        .query_row(
            "SELECT id, nota_id, status, capturada_em, disciplina_codigo, disciplina_nome, aula_chave, erro, tentativas, criada_em, atualizada_em, markdown, caminho_limpa
             FROM foto_lousa
             WHERE status = 'na_fila' AND (proxima_tentativa IS NULL OR proxima_tentativa <= ?1)
             ORDER BY criada_em ASC LIMIT 1",
            [&now],
            |row| {
                Ok((
                    Lousa {
                        id: row.get(0)?,
                        nota_id: row.get(1)?,
                        status: row.get(2)?,
                        capturada_em: row.get(3)?,
                        disciplina_codigo: row.get(4)?,
                        disciplina_nome: row.get(5)?,
                        aula_chave: row.get(6)?,
                        erro: row.get(7)?,
                        tentativas: row.get(8)?,
                        criada_em: row.get(9)?,
                        atualizada_em: row.get(10)?,
                        markdown: row.get(11)?,
                        previa: None,
                    },
                    row.get::<_, Option<String>>(12)?,
                ))
            },
        )
        .ok();
    Ok(row.and_then(|(lousa, path)| {
        path.map(|cleaned_path| Pending {
            lousa,
            cleaned_path,
        })
    }))
}

fn set_status(
    app: &AppHandle,
    id: &str,
    status: &str,
    error: Option<&str>,
    retry_in: Option<u64>,
    attempts: i64,
    markdown: Option<&str>,
    nota_id: Option<&str>,
) {
    if let Ok(connection) = notes::connect(app) {
        let next = retry_in.map(retry_at);
        let _ = connection.execute(
            "UPDATE foto_lousa SET status = ?2, erro = ?3, proxima_tentativa = ?4, tentativas = ?5,
             markdown = COALESCE(?6, markdown), nota_id = COALESCE(?7, nota_id), atualizada_em = ?8
             WHERE id = ?1",
            rusqlite::params![
                id,
                status,
                error,
                next,
                attempts,
                markdown,
                nota_id,
                notes::now_iso()
            ],
        );
    }
    let _ = app.emit(
        "pauta://lousa-atualizada",
        json!({ "id": id, "status": status, "notaId": nota_id }),
    );
}

async fn process_next(app: &AppHandle) -> Result<(), String> {
    let Some(pending) = next_pending(app)? else {
        return Ok(());
    };
    let id = pending.lousa.id.clone();
    let attempts = pending.lousa.tentativas + 1;
    if let Err(error) = run_pending(app, pending, attempts).await {
        set_status(app, &id, "erro", Some(&error), None, attempts, None, None);
        return Err(error);
    }
    Ok(())
}

async fn run_pending(app: &AppHandle, pending: Pending, attempts: i64) -> Result<(), String> {
    let id = pending.lousa.id.clone();
    set_status(app, &id, "processando", None, None, attempts, None, None);

    let key = match google_ia::api_key(app) {
        Ok(key) => key,
        Err(error) => {
            set_status(
                app,
                &id,
                "na_fila",
                Some(&error),
                Some(300),
                attempts,
                None,
                None,
            );
            return Ok(());
        }
    };
    let model = google_ia::modelo_padrao(app);
    let config = config(app);
    let path = pending.cleaned_path.clone();
    let max_side = config.send_max_side;
    let prepared = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let image = image::open(&path).map_err(|error| format!("abrir lousa limpa: {error}"))?;
        let resized = img::resize_max(&image, max_side);
        img::encode_jpeg(&resized, 85)
    })
    .await
    .map_err(|error| format!("preparar imagem: {error}"))??;

    let response = gemini::generate_json(&key, &model, PROMPT, &prepared, "image/jpeg").await;
    let text = match response {
        Ok(text) => text,
        Err(error) => {
            if matches!(error, GeminiError::ChaveInvalida) {
                google_ia::mark_auth_error(app, &error);
            }
            let retry = match &error {
                GeminiError::ChaveInvalida => Some(600),
                GeminiError::Limite => Some(
                    *config
                        .retry_seconds
                        .get((attempts as usize).saturating_sub(1))
                        .unwrap_or(&3600),
                ),
                GeminiError::SemRede => Some(300),
                GeminiError::Sobrecarregado => Some(180),
                GeminiError::Outro(_) => {
                    if error.retryable() && attempts < 5 {
                        Some(120)
                    } else {
                        None
                    }
                }
            };
            let status = if retry.is_some() { "na_fila" } else { "erro" };
            set_status(
                app,
                &id,
                status,
                Some(&error.message()),
                retry,
                attempts,
                None,
                None,
            );
            return Ok(());
        }
    };

    let result = match parse_resultado(&text) {
        Ok(result) => result,
        Err(error) => {
            set_status(app, &id, "erro", Some(&error), None, attempts, None, None);
            return Ok(());
        }
    };
    let markdown = markdown_from(&result);
    let meta = notes::NotaMeta {
        disciplina_codigo: pending.lousa.disciplina_codigo.clone(),
        disciplina_nome: pending.lousa.disciplina_nome.clone(),
        aula_chave: pending.lousa.aula_chave.clone(),
        lousa_id: Some(id.clone()),
        pasta_id: None,
    };
    let note = match pending.lousa.nota_id.clone() {
        Some(note_id) if notes::ler(app, &note_id).is_ok() => notes::anexar_bloco(
            app,
            &note_id,
            &append_block(&markdown, &pending.lousa.capturada_em),
            meta,
        )?,
        _ => notes::criar_com_meta(
            app,
            &note_title(&pending.lousa, &result),
            &format!(
                "# {}\n\n{}",
                note_title(&pending.lousa, &result),
                append_block(&markdown, &pending.lousa.capturada_em)
            ),
            meta,
        )?,
    };
    set_status(
        app,
        &id,
        "pronta",
        None,
        None,
        attempts,
        Some(&markdown),
        Some(&note.id),
    );
    let _ = app.emit("pauta://notas-atualizadas", json!({ "id": note.id }));
    Ok(())
}

pub fn start_worker(app: AppHandle) {
    #[cfg(not(desktop))]
    let _ = app;
    #[cfg(desktop)]
    tauri::async_runtime::spawn(async move {
        if let Ok(connection) = notes::connect(&app) {
            let _ = connection.execute(
                "UPDATE foto_lousa SET status = 'na_fila', proxima_tentativa = NULL WHERE status = 'processando'",
                [],
            );
        }
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            if !google_ia::is_connected(&app) || !google_ia::lousa_ativo(&app) {
                continue;
            }
            if PROCESSING.swap(true, Ordering::SeqCst) {
                continue;
            }
            if let Err(error) = process_next(&app).await {
                eprintln!("lousa: {error}");
            }
            PROCESSING.store(false, Ordering::SeqCst);
        }
    });
}

#[tauri::command]
pub fn listar_lousas(app: AppHandle, nota_id: Option<String>) -> Result<Vec<Lousa>, String> {
    let connection = notes::connect(&app)?;
    let mut statement = connection
        .prepare(
            "SELECT id, nota_id, status, capturada_em, disciplina_codigo, disciplina_nome, aula_chave, erro, tentativas, criada_em, atualizada_em, markdown
             FROM foto_lousa WHERE (?1 IS NULL OR nota_id = ?1) ORDER BY criada_em DESC LIMIT 200",
        )
        .map_err(|error| format!("preparar lousas: {error}"))?;
    let rows = statement
        .query_map([nota_id], |row| {
            Ok(Lousa {
                id: row.get(0)?,
                nota_id: row.get(1)?,
                status: row.get(2)?,
                capturada_em: row.get(3)?,
                disciplina_codigo: row.get(4)?,
                disciplina_nome: row.get(5)?,
                aula_chave: row.get(6)?,
                erro: row.get(7)?,
                tentativas: row.get(8)?,
                criada_em: row.get(9)?,
                atualizada_em: row.get(10)?,
                markdown: row.get(11)?,
                previa: None,
            })
        })
        .map_err(|error| format!("listar lousas: {error}"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("ler lousas: {error}"))
}

#[tauri::command]
pub fn obter_lousa(app: AppHandle, id: String) -> Result<Lousa, String> {
    let connection = notes::connect(&app)?;
    let mut lousa = fetch_lousa(&connection, &id)?;
    let preview: Option<String> = connection
        .query_row(
            "SELECT caminho_preview FROM foto_lousa WHERE id = ?1",
            [&id],
            |row| row.get(0),
        )
        .ok()
        .flatten();
    if let Some(path) = preview {
        if let Ok(bytes) = fs::read(path) {
            lousa.previa = Some(img::data_url(&bytes));
        }
    }
    Ok(lousa)
}

#[tauri::command]
pub fn reprocessar_lousa(app: AppHandle, id: String) -> Result<(), String> {
    if !google_ia::is_connected(&app) {
        return Err("IA_NAO_CONECTADO: Conecte o Google em Integrações.".to_string());
    }
    let connection = notes::connect(&app)?;
    connection
        .execute(
            "UPDATE foto_lousa SET status = 'na_fila', erro = NULL, tentativas = 0, proxima_tentativa = NULL, atualizada_em = ?2 WHERE id = ?1",
            rusqlite::params![id, notes::now_iso()],
        )
        .map_err(|error| format!("reprocessar lousa: {error}"))?;
    let _ = app.emit(
        "pauta://lousa-atualizada",
        json!({ "id": id, "status": "na_fila" }),
    );
    Ok(())
}

#[tauri::command]
pub fn vincular_lousa(
    app: AppHandle,
    id: String,
    aula_chave: Option<String>,
) -> Result<(), String> {
    let connection = notes::connect(&app)?;
    connection
        .execute(
            "UPDATE foto_lousa SET aula_chave = ?2, atualizada_em = ?3 WHERE id = ?1",
            rusqlite::params![id, aula_chave, notes::now_iso()],
        )
        .map_err(|error| format!("vincular aula: {error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_renders_topics_and_commitments() {
        let result = LousaResultado {
            titulo: "Funções".to_string(),
            layout: String::new(),
            topicos: vec![Topico {
                texto: "Definição".to_string(),
                filhos: vec![Topico {
                    texto: "Domínio [?]".to_string(),
                    filhos: Vec::new(),
                }],
            }],
            texto_corrido: "Uma função liga dois conjuntos.".to_string(),
            compromissos: vec![
                Value::String("Prova dia 10".to_string()),
                json!({ "texto": "Entrega", "data": "12/11" }),
            ],
        };
        let md = markdown_from(&result);
        assert!(md.contains("# Funções"));
        assert!(md.contains("- Definição"));
        assert!(md.contains("  - Domínio [?]"));
        assert!(md.contains("## Compromissos"));
        assert!(md.contains("Entrega — 12/11"));
    }

    #[test]
    fn layout_is_preserved_inside_code_fence() {
        let result = LousaResultado {
            layout: "  f o g(x) = x² + 1\n  g o f(x) = (x + 1)²\n\n  h(x) = 1/x".to_string(),
            ..Default::default()
        };
        let md = markdown_from(&result);
        assert!(md.starts_with("```text\n"));
        assert!(md.contains("  f o g(x) = x² + 1\n"));
        assert!(md.contains("  h(x) = 1/x\n```"));
    }

    #[test]
    fn layout_with_backticks_uses_longer_fence() {
        let result = LousaResultado {
            layout: "a ``` b".to_string(),
            ..Default::default()
        };
        let md = markdown_from(&result);
        assert!(md.starts_with("````text\n"));
        assert!(md.contains("\n````\n"));
    }

    #[test]
    fn layout_mode_does_not_append_commitments_section() {
        let result = LousaResultado {
            layout: "conteúdo da lousa".to_string(),
            compromissos: vec![Value::String("Prova dia 10".to_string())],
            ..Default::default()
        };
        let md = markdown_from(&result);
        assert!(!md.contains("## Compromissos"));
    }

    #[test]
    fn parse_handles_code_fence() {
        let raw = "```json\n{\"titulo\":\"A\",\"topicos\":[],\"texto_corrido\":\"x\",\"compromissos\":[]}\n```";
        let parsed = parse_resultado(raw).unwrap();
        assert_eq!(parsed.titulo, "A");
    }

    #[test]
    fn rejects_empty_result() {
        let raw = "{\"titulo\":\"\",\"topicos\":[],\"texto_corrido\":\"\",\"compromissos\":[]}";
        assert!(parse_resultado(raw).is_err());
    }

    #[test]
    fn day_names_are_normalized() {
        assert_eq!(day_from_name("Segunda-feira"), Some(0));
        assert_eq!(day_from_name("SÁBADO"), Some(5));
        assert_eq!(day_from_name("Domingo"), Some(6));
        assert_eq!(day_from_name("feriado"), None);
    }

    #[test]
    fn retry_timestamp_is_utc() {
        let value = retry_at(60);
        assert!(value.ends_with('Z'));
        assert!(chrono::DateTime::parse_from_rfc3339(&value).is_ok());
    }

    #[test]
    fn capture_title_is_brazilian() {
        assert_eq!(title_date("2026-10-29T19:05:00"), "29/10/2026 19:05");
    }
}
