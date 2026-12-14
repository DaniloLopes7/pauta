use crate::scrape::{self, GxOutcome};
use crate::session::AppState;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::LazyLock;
use tauri::{AppHandle, State};

const BTN_MEUCURSO: &str = "FOOTER:MEUCURSO";
const BTN_NOTAS: &str = "MEUCURSO:NOTAS";
const BTN_FALTAS: &str = "MEUCURSO:FALTAS";
const BTN_HORARIO: &str = "MEUCURSO:HORARIO";
const BTN_HISTORICO: &str = "MEUCURSO:HISTORICOESCOLAR";
const BTN_DISCIPLINAS: &str = "MEUCURSO:DISCIPLINAS";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelValue {
    pub label: String,
    pub value: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudentProfile {
    pub name: Option<String>,
    pub ra: Option<String>,
    pub status: Option<String>,
    pub course: Option<String>,
    pub shift: Option<String>,
    pub unit: Option<String>,
    pub indexes: Vec<LabelValue>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Assessment {
    pub title: Option<String>,
    pub suffix: Option<String>,
    pub weight: Option<String>,
    pub expected_at: Option<String>,
    pub exam_at: Option<String>,
    pub published_at: Option<String>,
    pub grade: Option<f64>,
    pub grade_at: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisciplineGrades {
    pub code: Option<String>,
    pub name: Option<String>,
    pub professor: Option<String>,
    pub final_grade: Option<f64>,
    pub assessments: Vec<Assessment>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisciplineAbsences {
    pub code: Option<String>,
    pub name: Option<String>,
    pub professor: Option<String>,
    pub classes: usize,
    pub classes_given: u32,
    pub absences: u32,
    pub presences: u32,
    pub presence_rate: Option<f64>,
    #[serde(default)]
    pub total_workload: u32,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleSlot {
    pub day: Option<String>,
    pub start: Option<String>,
    pub end: Option<String>,
    pub code: Option<String>,
    pub name: Option<String>,
    pub professor: Option<String>,
    pub class_letter: Option<String>,
    pub unit: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub code: Option<String>,
    pub name: Option<String>,
    pub final_grade: Option<f64>,
    pub frequency: Option<f64>,
    pub absences: Option<f64>,
    pub approved: Option<bool>,
    pub observation: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Material {
    pub id: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub kind: Option<String>,
    pub url: Option<String>,
    #[serde(default)]
    pub download_ref: Option<String>,
    pub file_name: Option<String>,
    pub published_at: Option<String>,
    pub discipline_code: Option<String>,
    pub discipline_name: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonContent {
    pub id: Option<String>,
    pub discipline_code: Option<String>,
    pub discipline_name: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub summary: Option<String>,
    pub objective: Option<String>,
    pub for_absent: Option<String>,
    pub date: Option<String>,
    pub realized_at: Option<String>,
    #[serde(default)]
    pub class_count: u32,
    #[serde(default)]
    pub absences: u32,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudentData {
    pub fetched_at: String,
    pub profile: Option<StudentProfile>,
    pub grades: Vec<DisciplineGrades>,
    pub absences: Vec<DisciplineAbsences>,
    pub schedule: Vec<ScheduleSlot>,
    pub history: Vec<HistoryEntry>,
    #[serde(default)]
    pub materials: Vec<Material>,
    #[serde(default)]
    pub lessons: Vec<LessonContent>,
    pub errors: Vec<String>,
}

impl StudentData {
    pub fn has_academic_data(&self) -> bool {
        !self.grades.is_empty()
            || !self.absences.is_empty()
            || !self.schedule.is_empty()
            || !self.history.is_empty()
            || !self.materials.is_empty()
            || !self.lessons.is_empty()
    }
}

static PROFILE_PAIR: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r#"class="l">([^<]*)</span><span class="v">([^<]*)<"#).expect("regex de par")
});

static PROFILE_NAME: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r#"ep-av">[^<]*</div><div><strong>([^<]+)</strong><span>([^<]+)<"#)
        .expect("regex de nome")
});

fn trimmed(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)
        .and_then(Value::as_str)
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

fn number(value: &Value, key: &str) -> Option<f64> {
    value.get(key).and_then(Value::as_f64)
}

fn integer(value: &Value, key: &str) -> Option<u32> {
    value
        .get(key)
        .and_then(Value::as_i64)
        .map(|value| value.max(0) as u32)
}

fn clean_date(raw: Option<String>) -> Option<String> {
    raw.filter(|date| !date.starts_with("0000-00-00") && !date.starts_with("0001-01-01"))
        .map(|date| date.trim().trim_end_matches(".0").to_string())
        .filter(|date| !date.is_empty())
}

fn clean_time(raw: Option<String>) -> Option<String> {
    raw.and_then(|timestamp| {
        timestamp
            .split('T')
            .nth(1)
            .map(|time| time.get(0..5).unwrap_or(time).to_string())
    })
}

fn decode_jwt_payload(token: &str) -> Option<Value> {
    let payload = token.split('.').nth(1)?;
    let decoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload)
        .ok()?;
    serde_json::from_slice(&decoded).ok()
}

fn hidden_sdt(outcome: &GxOutcome, key_needle: &str) -> Option<Vec<Value>> {
    let hiddens = outcome.value.get("gxHiddens")?.as_object()?;
    for (key, value) in hiddens {
        if !key.to_uppercase().contains(key_needle) {
            continue;
        }
        let Some(token) = value.as_str() else {
            continue;
        };
        let Some(payload) = decode_jwt_payload(token) else {
            continue;
        };
        let Some(raw) = payload.get("gx-val").and_then(Value::as_str) else {
            continue;
        };
        if raw.is_empty() {
            continue;
        }
        if let Ok(Value::Array(items)) = serde_json::from_str::<Value>(raw) {
            if !items.is_empty() {
                return Some(items);
            }
        }
    }
    None
}

fn hidden_string(outcome: &GxOutcome, key_needle: &str) -> Option<String> {
    let hiddens = outcome.value.get("gxHiddens")?.as_object()?;
    for (key, value) in hiddens {
        if !key.to_uppercase().contains(key_needle) {
            continue;
        }
        if let Some(text) = value.as_str() {
            let text = text.trim();
            if !text.is_empty() {
                return Some(text.to_string());
            }
        }
    }
    None
}

fn gx_value(outcome: &GxOutcome) -> Option<&Value> {
    outcome.value.get("gxValues")?.as_array()?.first()
}

fn find_text(value: &Value, needles: &[&str]) -> Option<String> {
    let map = value.as_object()?;
    for (key, item) in map {
        let key = key.to_uppercase();
        if !needles.iter().any(|needle| key.contains(needle)) {
            continue;
        }
        let Some(text) = item.as_str() else {
            continue;
        };
        let text = text.trim();
        if !text.is_empty() {
            return Some(text.to_string());
        }
    }
    None
}

fn find_url(value: &Value) -> Option<String> {
    let mut strings = Vec::new();
    scrape::collect_strings(value, &mut strings, 200);
    strings
        .into_iter()
        .find_map(|text| normalize_file_url(&text))
}

fn normalize_file_url(value: &str) -> Option<String> {
    let value = value.trim();
    if value.starts_with("http://") || value.starts_with("https://") {
        return Some(value.to_string());
    }
    value
        .strip_prefix("//")
        .map(|rest| format!("https://{rest}"))
}

fn value_sdt(outcome: &GxOutcome, key_needle: &str) -> Option<Vec<Value>> {
    let values = outcome.value.get("gxValues")?.as_array()?;
    for entry in values {
        let Some(map) = entry.as_object() else {
            continue;
        };
        for (key, value) in map {
            if !key.to_uppercase().contains(key_needle) {
                continue;
            }
            if let Some(items) = value.as_array() {
                if !items.is_empty() {
                    return Some(items.clone());
                }
            }
        }
    }
    None
}

fn find_string<'a>(outcome: &'a GxOutcome, needle: &str) -> Option<String> {
    let mut strings = Vec::new();
    scrape::collect_strings(&outcome.value, &mut strings, 6000);
    strings.into_iter().find(|text| text.contains(needle))
}

async fn fetch_click_page(
    state: &AppState,
    button: &str,
) -> Result<(scrape::GxPage, GxOutcome), String> {
    let page = scrape::fetch_app_page(state).await?;
    let outcome =
        scrape::post_gx_event(state, &page, "BOOTSTRAPCLICK1.CLICK", Some(button), &[]).await?;
    Ok((page, outcome))
}

async fn fetch_click(state: &AppState, button: &str) -> Result<GxOutcome, String> {
    fetch_click_page(state, button)
        .await
        .map(|(_, outcome)| outcome)
}

fn parse_profile(outcome: &GxOutcome) -> Option<StudentProfile> {
    let html = find_string(outcome, "ep-profile").or_else(|| find_string(outcome, "ep-av"))?;

    let (name, ra) = PROFILE_NAME
        .captures(&html)
        .map(|capture| {
            (
                capture
                    .get(1)
                    .map(|value| value.as_str().trim().to_string()),
                capture
                    .get(2)
                    .map(|value| value.as_str().trim().to_string()),
            )
        })
        .unwrap_or((None, None));

    let mut pairs: Vec<LabelValue> = Vec::new();
    for capture in PROFILE_PAIR.captures_iter(&html) {
        let label = capture
            .get(1)
            .map(|value| value.as_str().trim().to_string())
            .unwrap_or_default();
        let value = capture
            .get(2)
            .map(|value| value.as_str().trim().to_string())
            .unwrap_or_default();
        if label.is_empty() || value.is_empty() {
            continue;
        }
        pairs.push(LabelValue { label, value });
    }

    let pick = |key: &str| {
        pairs
            .iter()
            .find(|pair| pair.label.eq_ignore_ascii_case(key))
            .map(|pair| pair.value.clone())
    };

    Some(StudentProfile {
        name,
        ra,
        status: pick("Status"),
        course: pick("Curso"),
        shift: pick("Turno"),
        unit: pick("Unidade"),
        indexes: pairs,
    })
}

fn parse_grades(outcome: &GxOutcome) -> Vec<DisciplineGrades> {
    let Some(items) = value_sdt(outcome, "ALUNONOTAS") else {
        return Vec::new();
    };

    items
        .into_iter()
        .map(|item| {
            let assessments = item
                .get("Avaliacoes")
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .map(|assessment| {
                            let grade = assessment
                                .get("Notas")
                                .and_then(Value::as_array)
                                .and_then(|notes| notes.first())
                                .cloned();
                            Assessment {
                                title: trimmed(assessment, "ACD_PlanoEnsinoAvaliacaoTitulo"),
                                suffix: trimmed(assessment, "ACD_PlanoEnsinoAvaliacaoSufixo"),
                                weight: trimmed(assessment, "ACD_PlanoEnsinoAvaliacaoPeso"),
                                expected_at: clean_date(trimmed(
                                    assessment,
                                    "ACD_PlanoEnsinoAvaliacaoDataPrevista",
                                )),
                                exam_at: clean_date(trimmed(
                                    assessment,
                                    "ACD_PlanoEnsinoAvaliacaoDataProva",
                                )),
                                published_at: clean_date(trimmed(
                                    assessment,
                                    "ACD_PlanoEnsinoAvaliacaoDataPublicacao",
                                )),
                                grade: grade
                                    .as_ref()
                                    .and_then(|note| {
                                        note.get("ACD_PlanoEnsinoAvaliacaoParcialNota")
                                    })
                                    .and_then(Value::as_f64),
                                grade_at: grade.as_ref().and_then(|note| {
                                    clean_date(trimmed(
                                        note,
                                        "ACD_PlanoEnsinoAvaliacaoParcialDataLancamento",
                                    ))
                                }),
                            }
                        })
                        .collect()
                })
                .unwrap_or_default();

            DisciplineGrades {
                code: trimmed(&item, "ACD_DisciplinaSigla"),
                name: trimmed(&item, "ACD_DisciplinaNome"),
                professor: trimmed(&item, "ACD_AlunoHistoricoItemProfessorNome"),
                final_grade: number(&item, "ACD_AlunoHistoricoItemMediaFinal"),
                assessments,
            }
        })
        .collect()
}

fn parse_absences(outcome: &GxOutcome) -> Vec<DisciplineAbsences> {
    let Some(items) = hidden_sdt(outcome, "ALUNOFALTAS") else {
        return Vec::new();
    };

    items
        .into_iter()
        .map(|item| {
            let classes = item
                .get("Aulas")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let classes_given: u32 = classes
                .iter()
                .filter_map(|class| integer(class, "NumeroAulasMinistradas"))
                .sum();
            let planned: u32 = classes
                .iter()
                .filter_map(|class| integer(class, "NumeroAulas"))
                .sum();
            let total_workload = if planned > 0 { planned } else { classes_given };
            let absences = integer(&item, "TotalAusencias").unwrap_or(0);
            let presences = integer(&item, "TotalPresencas").unwrap_or(0);
            let presence_rate = if classes_given > 0 {
                Some((presences as f64) * 100.0 / (classes_given as f64))
            } else {
                None
            };

            DisciplineAbsences {
                code: trimmed(&item, "DisciplinaSigla"),
                name: trimmed(&item, "DisciplinaNome"),
                professor: trimmed(&item, "ProfessorNome"),
                classes: classes.len(),
                classes_given,
                absences,
                presences,
                presence_rate,
                total_workload,
            }
        })
        .collect()
}

fn parse_lessons(outcome: &GxOutcome) -> Vec<LessonContent> {
    let Some(items) = hidden_sdt(outcome, "ALUNOFALTAS") else {
        return Vec::new();
    };

    let mut lessons = Vec::new();
    for item in items {
        let discipline_code = trimmed(&item, "DisciplinaSigla");
        let discipline_name = trimmed(&item, "DisciplinaNome");
        let Some(classes) = item.get("Aulas").and_then(Value::as_array) else {
            continue;
        };
        for class in classes {
            let title = trimmed(class, "TituloAula");
            let summary = trimmed(class, "ConteudoMinistrado");
            let description = trimmed(class, "ConteudoDescricao");
            let objective = trimmed(class, "ConteudoObjetivo");
            let for_absent = trimmed(class, "ParaQuemPerdeu");
            if title.is_none() && summary.is_none() && description.is_none() && objective.is_none()
            {
                continue;
            }
            lessons.push(LessonContent {
                id: class
                    .get("ConteudoId")
                    .and_then(Value::as_i64)
                    .map(|id| id.to_string()),
                discipline_code: discipline_code.clone(),
                discipline_name: discipline_name.clone(),
                title,
                description,
                summary,
                objective,
                for_absent,
                date: clean_date(trimmed(class, "DataAula")),
                realized_at: clean_date(trimmed(class, "DataRealizacao")),
                class_count: integer(class, "NumeroAulas").unwrap_or(0),
                absences: integer(class, "Ausencias").unwrap_or(0),
            });
        }
    }

    lessons.sort_by(|left, right| {
        right
            .date
            .cmp(&left.date)
            .then_with(|| left.discipline_code.cmp(&right.discipline_code))
    });
    lessons
}

fn parse_schedule(outcome: &GxOutcome) -> Vec<ScheduleSlot> {
    let Some(items) = hidden_sdt(outcome, "HORARIOCURSO") else {
        return Vec::new();
    };

    let mut slots: Vec<ScheduleSlot> = items
        .into_iter()
        .map(|item| ScheduleSlot {
            day: trimmed(&item, "ACD_DiaSemanaDescricao"),
            start: clean_time(trimmed(&item, "ACD_HorarioAulaInicio")),
            end: clean_time(trimmed(&item, "ACD_HorarioAulaTermino")),
            code: trimmed(&item, "ACD_DisciplinaSigla"),
            name: trimmed(&item, "ACD_DisciplinaNome"),
            professor: trimmed(&item, "PRO_PessoalNome"),
            class_letter: trimmed(&item, "ACD_TurmaLetra"),
            unit: trimmed(&item, "UNI_UnidadeApelido"),
        })
        .collect();

    let day_order = |day: &Option<String>| -> usize {
        let value = day.clone().unwrap_or_default().to_lowercase();
        if value.starts_with("seg") {
            1
        } else if value.starts_with("ter") {
            2
        } else if value.starts_with("qua") {
            3
        } else if value.starts_with("qui") {
            4
        } else if value.starts_with("sex") {
            5
        } else if value.starts_with("sab") || value.starts_with("sáb") {
            6
        } else if value.starts_with("dom") {
            7
        } else {
            8
        }
    };

    slots.sort_by(|left, right| {
        day_order(&left.day)
            .cmp(&day_order(&right.day))
            .then_with(|| left.start.cmp(&right.start))
    });
    slots
}

fn parse_history(outcome: &GxOutcome) -> Vec<HistoryEntry> {
    let Some(items) = hidden_sdt(outcome, "ALUNOHISTORICO") else {
        return Vec::new();
    };

    items
        .into_iter()
        .map(|item| {
            let approved = item.get("ACD_AlunoHistoricoAprovada").and_then(|value| {
                value
                    .as_bool()
                    .or_else(|| value.as_i64().map(|number| number != 0))
            });

            HistoryEntry {
                code: trimmed(&item, "ACD_DisciplinaSigla"),
                name: trimmed(&item, "ACD_DisciplinaNome"),
                final_grade: number(&item, "ACD_AlunoHistoricoMediaFinal"),
                frequency: number(&item, "ACD_AlunoHistoricoFrequencia"),
                absences: number(&item, "ACD_AlunoHistoricoItemQtdFaltas"),
                approved,
                observation: trimmed(&item, "GER_TipoObservacaoHistoricoDescricao"),
            }
        })
        .collect()
}

fn discipline_state(outcome: &GxOutcome) -> Option<Value> {
    let values = outcome.value.get("gxValues")?.as_array()?;
    for entry in values {
        let Some(map) = entry.as_object() else {
            continue;
        };
        for (key, value) in map {
            if !key.to_uppercase().contains("MATRICULACORRENTESDT") {
                continue;
            }
            let has_disciplines = value
                .get("disciplinas")
                .and_then(Value::as_array)
                .map(|items| !items.is_empty())
                .unwrap_or(false);
            if has_disciplines {
                return Some(value.clone());
            }
        }
    }
    None
}

fn cards_html(outcome: &GxOutcome) -> String {
    hidden_string(outcome, "W0012VCARDS")
        .or_else(|| {
            gx_value(outcome)
                .and_then(|value| value.get("AV7cards"))
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .unwrap_or_default()
}

fn id_text(value: &Value, key: &str) -> String {
    match value.get(key) {
        Some(Value::String(text)) => text.trim().to_string(),
        Some(Value::Number(number)) => number.to_string(),
        _ => String::new(),
    }
}

fn material_parms(state: &Value, discipline: &Value, cards: &str, option: &str) -> Value {
    let offering = {
        let value = id_text(state, "ACD_PeriodoOferecimentoId");
        if value.is_empty() {
            id_text(discipline, "ACD_PeriodoOferecimentoId")
        } else {
            value
        }
    };
    let professor = id_text(discipline, "ACD_ProfessorId");
    let unit = id_text(discipline, "UNI_UnidadeId");
    let course = id_text(discipline, "ACD_CursoId");
    let period = id_text(discipline, "ACD_PeriodoId");
    let structure = id_text(discipline, "ACD_EstruturaCurricularId");
    let code = id_text(discipline, "ACD_DisciplinaSigla");
    let turma = {
        let value = id_text(discipline, "ACD_TurmaId");
        if value.is_empty() {
            id_text(discipline, "ACD_TurmaLetra")
        } else {
            value
        }
    };

    serde_json::json!([
        [
            "MATERIAL",
            offering.clone(),
            professor.clone(),
            unit.clone(),
            course.clone(),
            period.clone(),
            structure.clone(),
            code.clone(),
            turma.clone(),
            null,
            null
        ],
        state.clone(),
        {"ACD_PeriodoOferecimentoId": 0},
        {"ACD_PeriodoOferecimentoId": 0},
        {"ACD_PeriodoOferecimentoId": 0},
        {"ACD_PeriodoOferecimentoId": 0},
        turma,
        structure,
        period,
        course,
        unit,
        professor,
        offering,
        code,
        option,
        "null",
        "null",
        "",
        cards,
        {"servico": "", "parametro": "", "token": ""}
    ])
}

const MATERIAL_DOWNLOAD_PREFIX: &str = "DISCIPLINAS:DOWNLOAD:";

fn material_download_refs(outcome: &GxOutcome) -> HashMap<String, String> {
    let mut strings = Vec::new();
    scrape::collect_strings(&outcome.value, &mut strings, 20000);
    let mut refs = HashMap::new();
    for text in strings {
        let mut remaining = text.as_str();
        while let Some(index) = remaining.find(MATERIAL_DOWNLOAD_PREFIX) {
            let candidate = &remaining[index..];
            let end = candidate
                .find(|character: char| {
                    character == '\''
                        || character == '"'
                        || character == '<'
                        || character.is_whitespace()
                })
                .unwrap_or(candidate.len());
            let reference = &candidate[..end];
            let parts: Vec<&str> = reference.split(':').collect();
            if parts.len() >= 10 {
                let file = parts[parts.len() - 2].trim();
                if !file.is_empty() {
                    refs.insert(file.to_string(), reference.to_string());
                }
            }
            remaining = &candidate[end..];
        }
    }
    refs
}

fn parse_materials(outcome: &GxOutcome, discipline: &Value) -> Vec<Material> {
    let Some(values) = outcome.value.get("gxValues").and_then(Value::as_array) else {
        return Vec::new();
    };
    let discipline_code = trimmed(discipline, "ACD_DisciplinaSigla");
    let discipline_name = trimmed(discipline, "ACD_DisciplinaNome");
    let download_refs = material_download_refs(outcome);
    let mut materials = Vec::new();

    for entry in values {
        let Some(map) = entry.as_object() else {
            continue;
        };
        for (key, value) in map {
            let key = key.to_uppercase();
            if !key.contains("MATERIAL") {
                continue;
            }
            let items = value
                .get("materiais")
                .and_then(Value::as_array)
                .or_else(|| value.as_array());
            let Some(items) = items else {
                continue;
            };
            for item in items {
                let mut url = find_url(item);
                let mut file_name = find_text(item, &["NOMEARQUIVO", "FILENAME", "ARQUIVO"]);
                if let Some(name) = file_name.as_deref() {
                    if let Some(normalized) = normalize_file_url(name) {
                        if url.is_none() {
                            url = Some(normalized);
                        }
                        if name.trim().starts_with("http") {
                            file_name = None;
                        }
                    }
                }
                let file_name = file_name.or_else(|| {
                    url.as_deref().and_then(|url| {
                        url.split(['?', '#'])
                            .next()
                            .and_then(|url| url.rsplit('/').next())
                            .filter(|name| !name.is_empty())
                            .map(str::to_string)
                    })
                });
                let download_ref = item
                    .get("ACD_PlanoEnsinoMaterialUrl")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|value| !value.is_empty())
                    .and_then(|name| download_refs.get(name))
                    .cloned();
                let title = find_text(item, &["TITULO"])
                    .or_else(|| find_text(item, &["NOME"]))
                    .or_else(|| file_name.clone());
                let description = find_text(item, &["DESCRICAO", "OBSERVACAO", "CONTEUDO"]);
                let kind = find_text(item, &["TIPO", "EXTENSAO"]).or_else(|| {
                    if url.is_some() {
                        Some("Link".to_string())
                    } else if file_name.is_some() {
                        Some("Arquivo".to_string())
                    } else {
                        None
                    }
                });
                let published_at = clean_date(find_text(
                    item,
                    &["DATAPUBLICACAO", "PUBLICACAO", "DATACADASTRO", "DATA"],
                ));
                let id = item
                    .get("ACD_PlanoEnsinoMaterialId")
                    .or_else(|| item.get("ACD_PlanoMaterialId"))
                    .or_else(|| item.get("Id"))
                    .or_else(|| item.get("ID"))
                    .and_then(|value| match value {
                        Value::String(text) => Some(text.clone()),
                        Value::Number(number) => Some(number.to_string()),
                        _ => None,
                    });

                if title.is_none() && url.is_none() && file_name.is_none() {
                    continue;
                }

                materials.push(Material {
                    id,
                    title,
                    description,
                    kind,
                    url,
                    download_ref,
                    file_name,
                    published_at,
                    discipline_code: discipline_code.clone(),
                    discipline_name: discipline_name.clone(),
                });
            }
        }
    }

    materials
}

async fn fetch_materials(
    state: &AppState,
    page: &scrape::GxPage,
    outcome: &GxOutcome,
    falhas: &mut Vec<String>,
) -> (Vec<Material>, Option<String>) {
    let Some(discipline_state) = discipline_state(outcome) else {
        return (
            Vec::new(),
            Some("estado das disciplinas nao encontrado.".to_string()),
        );
    };
    let Some(auth_token) = hidden_string(outcome, "GX_AUTH_W0012") else {
        return (
            Vec::new(),
            Some("autorizacao das disciplinas nao encontrada.".to_string()),
        );
    };
    let cards = cards_html(outcome);
    let disciplines = discipline_state
        .get("disciplinas")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut materials = Vec::new();
    let mut failures = Vec::new();
    if disciplines.is_empty() {
        return (
            materials,
            Some("nenhuma disciplina encontrada.".to_string()),
        );
    }

    for discipline in &disciplines {
        let code =
            trimmed(discipline, "ACD_DisciplinaSigla").unwrap_or_else(|| "disciplina".into());
        let body = serde_json::json!({
            "MPage": false,
            "cmpCtx": "W0012",
            "parms": material_parms(&discipline_state, discipline, &cards, "ABRIRDISCIPLINA"),
            "hsh": [],
            "objClass": "disciplinas",
            "pkgName": "GeneXus.Programs",
            "events": ["GLOBALEVENTS.DISCIPLINAS"],
            "grids": {},
        });

        match scrape::post_gx_body(state, page, &auth_token, body, &format!("materiais {code}"))
            .await
        {
            Ok(result) => materials.extend(parse_materials(&result, discipline)),
            Err(error) => {
                failures.push(format!("{code}: {error}"));
                falhas.push(code);
            }
        }
    }

    materials.sort_by(|left, right| {
        right
            .published_at
            .cmp(&left.published_at)
            .then_with(|| left.discipline_code.cmp(&right.discipline_code))
            .then_with(|| left.title.cmp(&right.title))
    });

    let error = (!failures.is_empty()).then(|| failures.join("; "));
    (materials, error)
}

pub async fn download_siga_material(
    state: &AppState,
    download_ref: &str,
    limit: Option<usize>,
) -> Result<(Vec<u8>, Option<String>, Option<String>, Option<String>), String> {
    let reference = download_ref.trim();
    if !reference.starts_with(MATERIAL_DOWNLOAD_PREFIX) {
        return Err("referencia de download invalida.".to_string());
    }

    let (page, outcome) = fetch_click_page(state, BTN_DISCIPLINAS).await?;
    let auth_token = hidden_string(&outcome, "GX_AUTH_W0012")
        .ok_or_else(|| "autorizacao das disciplinas nao encontrada.".to_string())?;

    let click =
        scrape::post_gx_event(state, &page, "BOOTSTRAPCLICK1.CLICK", Some(reference), &[]).await?;
    let parms = click
        .value
        .get("gxCommands")
        .and_then(Value::as_array)
        .and_then(|commands| {
            commands.iter().find_map(|command| {
                let method = command.get("exomethod")?;
                let object = method.get("ObjectName")?.as_str()?;
                let name = method.get("Method")?.as_str()?;
                (object.eq_ignore_ascii_case("GlobalEvents")
                    && name.eq_ignore_ascii_case("DISCIPLINAS"))
                .then(|| method.get("Parms").cloned())
                .flatten()
            })
        })
        .ok_or_else(|| "o SIGA nao retornou os parametros do download.".to_string())?;

    let body = serde_json::json!({
        "MPage": false,
        "cmpCtx": "W0012",
        "parms": parms,
        "hsh": [],
        "objClass": "disciplinas",
        "pkgName": "GeneXus.Programs",
        "events": ["GLOBALEVENTS.DISCIPLINAS"],
        "grids": {},
    });
    let outcome = scrape::post_gx_body(state, &page, &auth_token, body, "baixar material").await?;
    let redirect = outcome
        .value
        .pointer("/gxCommands/0/redirect/url")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "o SIGA nao retornou o endereco do arquivo.".to_string())?;
    let base = reqwest::Url::parse(crate::session::APP_URL)
        .map_err(|error| format!("endereco do SIGA invalido: {error}"))?;
    let file_url = base
        .join(redirect)
        .map_err(|error| format!("endereco de download invalido: {error}"))?;
    let suggested_name = file_url
        .query_pairs()
        .find(|(key, _)| key == "nome")
        .map(|(_, value)| value.into_owned())
        .filter(|value| !value.trim().is_empty());

    let response = state
        .client()
        .get(file_url)
        .send()
        .await
        .map_err(|error| format!("baixar material: {error}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "o SIGA respondeu {} ao baixar o material.",
            response.status().as_u16()
        ));
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let disposition = response
        .headers()
        .get(reqwest::header::CONTENT_DISPOSITION)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let bytes = crate::download::read_material(response, limit).await?;
    if bytes.is_empty() {
        return Err("o SIGA retornou um arquivo vazio.".to_string());
    }

    Ok((bytes, content_type, disposition, suggested_name))
}

#[tauri::command]
pub async fn fetch_student_data(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<StudentData, String> {
    fetch_data(&app, state.inner()).await
}

pub async fn fetch_data(app: &AppHandle, state: &AppState) -> Result<StudentData, String> {
    fetch_data_inner(app, state).await
}

pub async fn fetch_data_silent(app: &AppHandle, state: &AppState) -> Result<StudentData, String> {
    fetch_data_inner(app, state).await
}

fn errors_indicam_sessao_expirada(errors: &[String]) -> bool {
    errors.iter().any(|error| {
        let text = error.to_lowercase();
        text.contains("sessao expirada") || text.contains("redirecionou para o login")
    })
}

pub const SESSAO_DEGRADADA: &str = "SESSION_EXPIRED: o SIGA respondeu sem notas, faltas e horario. Entre novamente para atualizar os dados.";

fn sessao_degradada(atual: &StudentData, anterior: Option<&StudentData>) -> bool {
    !atual.has_academic_data()
        && !atual.errors.is_empty()
        && anterior.is_some_and(StudentData::has_academic_data)
}

fn semestre(data: &str) -> Option<(i32, u8)> {
    use chrono::Datelike;
    let local = chrono::DateTime::parse_from_rfc3339(data)
        .ok()?
        .with_timezone(&chrono::FixedOffset::west_opt(3 * 3600)?);
    Some(match local.month() {
        1 => (local.year() - 1, 2),
        2..=7 => (local.year(), 1),
        _ => (local.year(), 2),
    })
}

pub(crate) fn mesmo_vinculo(atual: &StudentData, anterior: &StudentData) -> bool {
    let (Some(a), Some(b)) = (&atual.profile, &anterior.profile) else {
        return false;
    };
    let Some(ra) = a.ra.as_deref().map(str::trim).filter(|ra| !ra.is_empty()) else {
        return false;
    };
    let Some(periodo) = semestre(&atual.fetched_at) else {
        return false;
    };
    b.ra.as_deref().map(str::trim) == Some(ra)
        && a.course == b.course
        && a.unit == b.unit
        && semestre(&anterior.fetched_at) == Some(periodo)
}

fn completar_secoes(atual: &mut StudentData, anterior: &StudentData, falhas: &[String]) {
    if atual.errors.is_empty() || !mesmo_vinculo(atual, anterior) {
        return;
    }
    let falhou = |prefixo: &str| atual.errors.iter().any(|e| e.starts_with(prefixo));
    let mut mantidas = Vec::new();
    if falhou("notas:") && !anterior.grades.is_empty() {
        atual.grades.clone_from(&anterior.grades);
        mantidas.push("notas");
    }
    if falhou("faltas:") && !anterior.absences.is_empty() {
        atual.absences.clone_from(&anterior.absences);
        mantidas.push("faltas");
    }
    if falhou("faltas:") && atual.lessons.is_empty() && !anterior.lessons.is_empty() {
        atual.lessons.clone_from(&anterior.lessons);
        mantidas.push("aulas");
    }
    if falhou("horario:") && !anterior.schedule.is_empty() {
        atual.schedule.clone_from(&anterior.schedule);
        mantidas.push("horário");
    }
    if falhou("historico:") && !anterior.history.is_empty() {
        atual.history.clone_from(&anterior.history);
        mantidas.push("histórico");
    }
    if falhou("materiais:") {
        let antes = atual.materials.len();
        atual.materials.extend(
            anterior
                .materials
                .iter()
                .filter(|item| {
                    falhas.is_empty()
                        || falhas.iter().any(|codigo| {
                            codigo == item.discipline_code.as_deref().unwrap_or("disciplina")
                        })
                })
                .cloned(),
        );
        if atual.materials.len() > antes {
            mantidas.push("materiais");
        }
    }
    if !mantidas.is_empty() {
        atual.errors.insert(
            0,
            format!(
                "Atualização parcial. Dados anteriores mantidos para {}.",
                mantidas.join(", ")
            ),
        );
    }
}

async fn fetch_data_inner(app: &AppHandle, state: &AppState) -> Result<StudentData, String> {
    let _guard = crate::session::lock_siga_io().await;
    if state.cookie_count() == 0 {
        return Err("Faca login antes de carregar os dados.".to_string());
    }

    let mut errors: Vec<String> = Vec::new();

    let profile = match fetch_click(state, BTN_MEUCURSO).await {
        Ok(outcome) => parse_profile(&outcome),
        Err(error) => {
            errors.push(format!("perfil: {error}"));
            None
        }
    };

    let grades = match fetch_click(state, BTN_NOTAS).await {
        Ok(outcome) => {
            let grades = parse_grades(&outcome);
            if grades.is_empty() {
                errors.push("notas: nenhuma avaliacao encontrada.".to_string());
            }
            grades
        }
        Err(error) => {
            errors.push(format!("notas: {error}"));
            Vec::new()
        }
    };

    let (absences, lessons) = match fetch_click(state, BTN_FALTAS).await {
        Ok(outcome) => {
            let absences = parse_absences(&outcome);
            if absences.is_empty() {
                errors.push("faltas: nenhum registro encontrado.".to_string());
            }
            let lessons = parse_lessons(&outcome);
            (absences, lessons)
        }
        Err(error) => {
            errors.push(format!("faltas: {error}"));
            (Vec::new(), Vec::new())
        }
    };

    let schedule = match fetch_click(state, BTN_HORARIO).await {
        Ok(outcome) => {
            let schedule = parse_schedule(&outcome);
            if schedule.is_empty() {
                errors.push("horario: nenhum horario encontrado.".to_string());
            }
            schedule
        }
        Err(error) => {
            errors.push(format!("horario: {error}"));
            Vec::new()
        }
    };

    let history = match fetch_click(state, BTN_HISTORICO).await {
        Ok(outcome) => {
            let history = parse_history(&outcome);
            if history.is_empty() {
                errors.push("historico: nenhum registro encontrado.".to_string());
            }
            history
        }
        Err(error) => {
            errors.push(format!("historico: {error}"));
            Vec::new()
        }
    };

    let mut falhas_materiais = Vec::new();
    let materials = match fetch_click_page(state, BTN_DISCIPLINAS).await {
        Ok((page, outcome)) => {
            let (materials, error) =
                fetch_materials(state, &page, &outcome, &mut falhas_materiais).await;
            if let Some(error) = error {
                errors.push(format!("materiais: {error}"));
            }
            materials
        }
        Err(error) => {
            errors.push(format!("materiais: {error}"));
            Vec::new()
        }
    };

    let mut data = StudentData {
        fetched_at: chrono::Utc::now().to_rfc3339(),
        profile,
        grades,
        absences,
        schedule,
        history,
        materials,
        lessons,
        errors,
    };

    if errors_indicam_sessao_expirada(&data.errors) {
        return Err(format!("SESSION_EXPIRED: {}", data.errors.join(" � ")));
    }

    if !data.has_academic_data() && !data.errors.is_empty() && data.profile.is_none() {
        return Err(format!(
            "Nao foi possivel carregar os dados agora: {}",
            data.errors.join(" � ")
        ));
    }

    let anterior = match crate::db::latest_data(app) {
        Ok(anterior) => anterior,
        Err(error) => {
            data.errors.push(format!("cache: {error}"));
            return Ok(data);
        }
    };
    if sessao_degradada(&data, anterior.as_ref()) {
        return Err(SESSAO_DEGRADADA.to_string());
    }
    if let Some(anterior) = anterior.as_ref() {
        completar_secoes(&mut data, anterior, &falhas_materiais);
    }

    match crate::db::store_snapshot(app, &data) {
        Ok(changes) => crate::notifications::notify_changes(app, &changes),
        Err(error) => data.errors.push(format!("cache: {error}")),
    }

    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn detects_real_login_redirect_instead_of_empty_sections() {
        assert!(errors_indicam_sessao_expirada(&[
            "perfil: Sessao expirada: o SIGA redirecionou para o login.".to_string()
        ]));
        assert!(!errors_indicam_sessao_expirada(&[
            "notas: nenhuma avaliacao encontrada.".to_string(),
            "faltas: nenhum registro encontrado.".to_string()
        ]));
    }

    fn dados(com_notas: bool, errors: Vec<String>) -> StudentData {
        StudentData {
            fetched_at: String::new(),
            profile: None,
            grades: Vec::new(),
            absences: Vec::new(),
            schedule: Vec::new(),
            history: Vec::new(),
            materials: Vec::new(),
            lessons: if com_notas {
                serde_json::from_str(r#"[{"title":"Aula"}]"#).unwrap()
            } else {
                Vec::new()
            },
            errors,
        }
    }

    #[test]
    fn usa_cache_so_para_falhas_do_mesmo_vinculo_e_semestre() {
        let mut anterior = dados(true, vec![]);
        anterior.fetched_at = "2026-08-01T03:00:00Z".into();
        anterior.profile = serde_json::from_str(r#"{"ra":"teste","indexes":[]}"#).unwrap();
        anterior.schedule = serde_json::from_str(r#"[{"day":"Seg"}]"#).unwrap();
        anterior.materials =
            serde_json::from_str(r#"[{"disciplineCode":"A"},{"disciplineCode":"B"}]"#).unwrap();
        let mut atual = dados(
            false,
            vec!["horario: falha".into(), "materiais: falha".into()],
        );
        atual.fetched_at = "2027-01-03T12:00:00Z".into();
        atual.materials =
            serde_json::from_str(r#"[{"disciplineCode":"B","title":"novo"}]"#).unwrap();
        completar_secoes(&mut atual, &anterior, &[]);
        assert!(atual.schedule.is_empty());
        atual.profile = serde_json::from_str(r#"{"ra":"outra","indexes":[]}"#).unwrap();
        completar_secoes(&mut atual, &anterior, &[]);
        assert!(atual.schedule.is_empty());
        atual.profile = anterior.profile.clone();
        let mut seguinte = atual.clone();
        seguinte.fetched_at = "2027-02-01T03:00:00Z".into();
        completar_secoes(&mut seguinte, &anterior, &[]);
        assert!(seguinte.schedule.is_empty());
        completar_secoes(&mut atual, &anterior, &["A".into()]);
        assert_eq!(atual.schedule.len(), 1);
        assert_eq!(atual.materials.len(), 2);
        assert_eq!(atual.materials[0].title.as_deref(), Some("novo"));
        assert!(atual.lessons.is_empty());
        assert!(atual.errors[0].starts_with("Atualização parcial."));
    }

    #[test]
    fn resposta_so_com_perfil_depois_de_dados_bons_e_sessao_degradada() {
        let vazio = dados(
            false,
            vec!["notas: nenhuma avaliacao encontrada.".to_string()],
        );
        let bom = dados(true, Vec::new());
        assert!(sessao_degradada(&vazio, Some(&bom)));
        assert!(!sessao_degradada(&vazio, None));
        assert!(!sessao_degradada(&vazio, Some(&dados(false, Vec::new()))));
        assert!(!sessao_degradada(&bom, Some(&bom)));
        assert!(!sessao_degradada(&dados(false, Vec::new()), Some(&bom)));
    }

    fn capture(name: &str) -> Option<GxOutcome> {
        let path = PathBuf::from(std::env::var("HOME").ok()?)
            .join(".local/share/app.pauta/captures/explore-20261019-231957")
            .join(name);
        let raw = std::fs::read_to_string(path).ok()?;
        let value = serde_json::from_str(&raw).ok()?;
        Some(GxOutcome { value })
    }

    #[test]
    fn parses_profile_from_footer_capture() {
        let Some(outcome) = capture("01-footer-meucurso.json") else {
            return;
        };
        let profile = parse_profile(&outcome).expect("perfil");
        assert!(profile.name.is_some());
        assert!(profile.ra.as_deref().is_some_and(|ra| ra.starts_with("RA ")));
        assert_eq!(profile.status.as_deref(), Some("Em Curso"));
        assert!(profile.course.is_some());
        assert!(profile.shift.is_some());
        assert!(profile.unit.is_some());
    }

    #[test]
    fn parses_grades_from_notas_capture() {
        let Some(outcome) = capture("12-meucurso-notas.json") else {
            return;
        };
        let grades = parse_grades(&outcome);
        assert_eq!(grades.len(), 7);
        assert!(grades.iter().all(|grade| grade.code.is_some()));
        assert!(grades.iter().any(|grade| !grade.assessments.is_empty()));
        assert!(
            grades
                .iter()
                .flat_map(|grade| &grade.assessments)
                .any(|assessment| assessment.grade.is_some())
        );
    }

    #[test]
    fn parses_absences_from_faltas_capture() {
        let Some(outcome) = capture("09-meucurso-faltas.json") else {
            return;
        };
        let absences = parse_absences(&outcome);
        assert_eq!(absences.len(), 7);
        let total_absences: u32 = absences.iter().map(|item| item.absences).sum();
        assert_eq!(total_absences, 42);
        assert!(absences.iter().all(|item| item.classes_given > 0));
    }

    #[test]
    fn parses_lessons_from_faltas_capture() {
        let Some(outcome) = capture("09-meucurso-faltas.json") else {
            return;
        };
        let lessons = parse_lessons(&outcome);
        assert_eq!(lessons.len(), 140);
        assert!(lessons.iter().all(|lesson| lesson.title.is_some()));
        assert_eq!(lessons[0].discipline_code.as_deref(), Some("MAT016"));
        assert!(lessons[0].date.is_some());
    }

    #[test]
    fn builds_material_request_from_disciplinas_capture() {
        let Some(outcome) = capture("06-meucurso-disciplinas.json") else {
            return;
        };
        let state = discipline_state(&outcome).expect("estado das disciplinas");
        let discipline = state["disciplinas"]
            .as_array()
            .and_then(|items| items.get(1))
            .expect("disciplina");
        let parms = material_parms(&state, discipline, "cards", "ABRIRDISCIPLINA");

        assert_eq!(parms[0][0].as_str(), Some("MATERIAL"));
        assert_eq!(parms[0][7].as_str(), Some("EPG014"));
        assert!(parms[1]["ACD_AlunoId"].as_i64().is_some());
        assert_eq!(parms[13].as_str(), Some("EPG014"));
        assert_eq!(parms[18].as_str(), Some("cards"));
    }

    #[test]
    fn parses_materials_from_planomaterial_payload() {
        let outcome = GxOutcome {
            value: serde_json::json!({
                "gxValues": [{
                    "AV39ACD_PlanoMaterialSDT": {
                        "materiais": [{
                            "ACD_PlanoMaterialTitulo": "Slides da aula",
                            "ACD_PlanoMaterialDescricao": "Introducao",
                            "ACD_PlanoMaterialLink": "https://example.com/aula.pdf",
                            "ACD_PlanoMaterialDataPublicacao": "2026-08-01"
                        }]
                    }
                }]
            }),
        };
        let discipline = serde_json::json!({
            "ACD_DisciplinaSigla": "EPG014",
            "ACD_DisciplinaNome": "Gestao Agil de Projetos"
        });
        let materials = parse_materials(&outcome, &discipline);
        assert_eq!(materials.len(), 1);
        assert_eq!(materials[0].title.as_deref(), Some("Slides da aula"));
        assert_eq!(
            materials[0].url.as_deref(),
            Some("https://example.com/aula.pdf")
        );
        assert_eq!(materials[0].discipline_code.as_deref(), Some("EPG014"));
        assert_eq!(materials[0].published_at.as_deref(), Some("2026-08-01"));
    }

    #[test]
    fn normalizes_protocol_relative_material_file() {
        let outcome = GxOutcome {
            value: serde_json::json!({
                "gxValues": [{
                    "AV39ACD_PlanoMaterialSDT": {
                        "materiais": [{
                            "ACD_PlanoMaterialTitulo": "EIIND 00 - Normas",
                            "ACD_PlanoMaterialArquivo": "//sigafs-s2d-1/arquivos/upload/materialdocente/ABC.PDF",
                            "ACD_PlanoMaterialTipo": "PDF"
                        }]
                    }
                }]
            }),
        };
        let discipline = serde_json::json!({
            "ACD_DisciplinaSigla": "ECN008",
            "ACD_DisciplinaNome": "Economia da Informacao"
        });
        let materials = parse_materials(&outcome, &discipline);
        assert_eq!(materials.len(), 1);
        assert_eq!(
            materials[0].url.as_deref(),
            Some("https://sigafs-s2d-1/arquivos/upload/materialdocente/ABC.PDF")
        );
        assert_eq!(
            materials[0].file_name.as_deref(),
            Some("//sigafs-s2d-1/arquivos/upload/materialdocente/ABC.PDF")
        );
        assert_eq!(materials[0].kind.as_deref(), Some("PDF"));
    }

    #[test]
    fn parses_schedule_from_horario_capture() {
        let Some(outcome) = capture("11-meucurso-horario.json") else {
            return;
        };
        let schedule = parse_schedule(&outcome);
        assert_eq!(schedule.len(), 22);
        assert!(
            schedule
                .iter()
                .all(|slot| slot.start.is_some() && slot.end.is_some())
        );
        let first_day = schedule[0].day.clone();
        assert!(
            schedule
                .windows(2)
                .all(|window| { window[0].day == first_day || window[1].day != first_day })
        );
    }

    #[test]
    fn parses_history_from_historico_capture() {
        let Some(outcome) = capture("10-meucurso-historicoescolar.json") else {
            return;
        };
        let history = parse_history(&outcome);
        assert_eq!(history.len(), 13);
        assert!(history.iter().all(|entry| entry.code.is_some()));
        assert!(history.iter().any(|entry| entry.final_grade.is_some()));
        assert!(history.iter().any(|entry| entry.approved == Some(false)));
    }

    #[test]
    fn maps_material_download_reference() {
        let outcome = GxOutcome {
            value: serde_json::json!({
                "gxProps": [
                    "<div onclick=\"gx.getObj('', false).getUserControl('BOOTSTRAPCLICK1Container').bootstrapclick('DISCIPLINAS:DOWNLOAD:20262:1504:5:139:1:902:ECN008:1:ABC.PDF:PDF');\"><i class=\"fas fa-file-download\"></i></div>"
                ],
                "gxValues": [{
                    "AV39ACD_PlanoMaterialSDT": {
                        "materiais": [{
                            "ACD_PlanoEnsinoMaterialId": 7,
                            "ACD_PlanoEnsinoMaterialTitulo": "EIIND 00 - Normas",
                            "ACD_PlanoEnsinoMaterialUrl": "ABC.PDF",
                            "ACD_PlanoEnsinoMatTipoDescricao": "PDF"
                        }]
                    }
                }]
            }),
        };
        let discipline = serde_json::json!({
            "ACD_DisciplinaSigla": "ECN008",
            "ACD_DisciplinaNome": "Economia da Informacao"
        });
        let materials = parse_materials(&outcome, &discipline);
        assert_eq!(materials.len(), 1);
        assert_eq!(materials[0].id.as_deref(), Some("7"));
        assert_eq!(
            materials[0].download_ref.as_deref(),
            Some("DISCIPLINAS:DOWNLOAD:20262:1504:5:139:1:902:ECN008:1:ABC.PDF:PDF")
        );
    }
}
