use crate::sections::{LessonContent, Material, ScheduleSlot, StudentData};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub id: i64,
    pub detected_at: String,
    pub kind: String,
    pub summary: String,
}

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fetched_at TEXT NOT NULL,
    payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    detected_at TEXT NOT NULL,
    snapshot_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_changes_detected ON changes(detected_at);
"#;

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("diretorio de dados: {error}"))?;
    std::fs::create_dir_all(&dir).map_err(|error| format!("criar diretorio de dados: {error}"))?;
    Ok(dir.join("meu-siga.db"))
}

fn connect(app: &AppHandle) -> Result<Connection, String> {
    let connection =
        Connection::open(database_path(app)?).map_err(|error| format!("abrir cache: {error}"))?;
    let _ = connection.execute_batch("PRAGMA journal_mode=WAL;");
    let _ = connection.busy_timeout(std::time::Duration::from_secs(5));
    connection
        .execute_batch(SCHEMA)
        .map_err(|error| format!("preparar cache: {error}"))?;
    Ok(connection)
}

fn grade_map(data: &StudentData) -> HashMap<(String, String), f64> {
    let mut map = HashMap::new();
    for discipline in &data.grades {
        let code = discipline
            .code
            .clone()
            .or_else(|| discipline.name.clone())
            .unwrap_or_else(|| "disciplina".to_string());
        for assessment in &discipline.assessments {
            let Some(grade) = assessment.grade else {
                continue;
            };
            let label = assessment
                .suffix
                .clone()
                .or_else(|| assessment.title.clone())
                .unwrap_or_else(|| "avaliacao".to_string());
            map.insert((code.clone(), label), grade);
        }
    }
    map
}

fn slot_keys(schedule: &[ScheduleSlot]) -> HashSet<String> {
    schedule
        .iter()
        .map(|slot| {
            format!(
                "{}|{}|{}|{}",
                slot.day.clone().unwrap_or_default(),
                slot.start.clone().unwrap_or_default(),
                slot.end.clone().unwrap_or_default(),
                slot.code.clone().unwrap_or_default()
            )
        })
        .collect()
}

fn item_key(code: &Option<String>, name: &Option<String>) -> Option<String> {
    code.as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| {
            name.as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(ToOwned::to_owned)
        })
}

fn material_key(item: &Material) -> Option<String> {
    item.id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| format!("id:{value}"))
        .or_else(|| {
            item.download_ref
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(|value| format!("ref:{value}"))
        })
        .or_else(|| {
            item.url
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(|value| format!("url:{value}"))
        })
        .or_else(|| {
            let title = item
                .title
                .as_deref()
                .or(item.file_name.as_deref())
                .map(str::trim)
                .filter(|value| !value.is_empty())?;
            let discipline = item
                .discipline_code
                .as_deref()
                .or(item.discipline_name.as_deref())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or("disciplina");
            Some(format!("title:{discipline}|{title}"))
        })
}

fn lesson_key(item: &LessonContent) -> Option<String> {
    item.id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| format!("id:{value}"))
        .or_else(|| {
            let title = item
                .title
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())?;
            let discipline = item
                .discipline_code
                .as_deref()
                .or(item.discipline_name.as_deref())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or("disciplina");
            let date = item
                .date
                .as_deref()
                .or(item.realized_at.as_deref())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .unwrap_or("sem-data");
            Some(format!("title:{discipline}|{date}|{title}"))
        })
}

fn diff(previous: &StudentData, current: &StudentData) -> Vec<(String, String)> {
    let mut changes = Vec::new();

    if !current.grades.is_empty() {
        let previous_grades = grade_map(previous);
        let current_grades = grade_map(current);
        for ((code, label), grade) in &current_grades {
            match previous_grades.get(&(code.clone(), label.clone())) {
                None => changes.push((
                    "grade".to_string(),
                    format!("Nota publicada em {code} ({label}): {grade}"),
                )),
                Some(before) if (*before - grade).abs() > f64::EPSILON => changes.push((
                    "grade".to_string(),
                    format!("Nota alterada em {code} ({label}): {before} -> {grade}"),
                )),
                _ => {}
            }
        }
        for ((code, label), before) in &previous_grades {
            if !current_grades.contains_key(&(code.clone(), label.clone())) {
                changes.push((
                    "grade".to_string(),
                    format!("Nota removida em {code} ({label}): {before}"),
                ));
            }
        }
    }

    if !current.absences.is_empty() {
        let previous_absences: HashMap<String, u32> = previous
            .absences
            .iter()
            .filter_map(|item| item_key(&item.code, &item.name).map(|key| (key, item.absences)))
            .collect();
        let current_absences: HashMap<String, u32> = current
            .absences
            .iter()
            .filter_map(|item| item_key(&item.code, &item.name).map(|key| (key, item.absences)))
            .collect();
        for item in &current.absences {
            let Some(key) = item_key(&item.code, &item.name) else {
                continue;
            };
            let label = item
                .code
                .as_deref()
                .or(item.name.as_deref())
                .unwrap_or("disciplina");
            match previous_absences.get(&key) {
                Some(before) if *before != item.absences => changes.push((
                    "absence".to_string(),
                    format!("Faltas em {label}: {before} -> {}", item.absences),
                )),
                None if item.absences > 0 => changes.push((
                    "absence".to_string(),
                    format!("Faltas registradas em {label}: {}", item.absences),
                )),
                _ => {}
            }
        }
        for (key, before) in &previous_absences {
            if *before > 0 && !current_absences.contains_key(key) {
                changes.push((
                    "absence".to_string(),
                    format!("Faltas removidas em {key}: {before}"),
                ));
            }
        }
    }

    if !current.history.is_empty() {
        let previous_history: HashMap<String, f64> = previous
            .history
            .iter()
            .filter_map(|entry| {
                let key = item_key(&entry.code, &entry.name)?;
                entry.final_grade.map(|grade| (key, grade))
            })
            .collect();
        for entry in &current.history {
            let Some(grade) = entry.final_grade else {
                continue;
            };
            let Some(key) = item_key(&entry.code, &entry.name) else {
                continue;
            };
            let label = entry
                .code
                .as_deref()
                .or(entry.name.as_deref())
                .unwrap_or("disciplina");
            match previous_history.get(&key) {
                Some(before) if (*before - grade).abs() > f64::EPSILON => changes.push((
                    "history".to_string(),
                    format!("Media final em {label}: {before} -> {grade}"),
                )),
                None => changes.push((
                    "history".to_string(),
                    format!("Media final publicada em {label}: {grade}"),
                )),
                _ => {}
            }
        }
    }

    if !current.schedule.is_empty() {
        let previous_slots = slot_keys(&previous.schedule);
        let current_slots = slot_keys(&current.schedule);
        let added = current_slots.difference(&previous_slots).count();
        let removed = previous_slots.difference(&current_slots).count();
        if added > 0 || removed > 0 {
            changes.push((
                "schedule".to_string(),
                format!("Horario alterado: {added} aula(s) nova(s), {removed} removida(s)."),
            ));
        }
    }

    let materiais_incompletos = previous
        .errors
        .iter()
        .chain(&current.errors)
        .any(|error| error.starts_with("materiais:"));
    if !materiais_incompletos && !current.materials.is_empty() {
        let previous_materials: HashSet<String> =
            previous.materials.iter().filter_map(material_key).collect();
        let current_materials: HashSet<String> =
            current.materials.iter().filter_map(material_key).collect();
        for item in &current.materials {
            let Some(key) = material_key(item) else {
                continue;
            };
            if previous_materials.contains(&key) {
                continue;
            }
            let discipline = item
                .discipline_code
                .as_deref()
                .or(item.discipline_name.as_deref())
                .unwrap_or("disciplina");
            let title = item
                .title
                .as_deref()
                .or(item.file_name.as_deref())
                .unwrap_or("novo material");
            changes.push((
                "material".to_string(),
                format!("Novo material em {discipline}: {title}"),
            ));
        }
        for item in &previous.materials {
            let Some(key) = material_key(item) else {
                continue;
            };
            if current_materials.contains(&key) {
                continue;
            }
            let discipline = item
                .discipline_code
                .as_deref()
                .or(item.discipline_name.as_deref())
                .unwrap_or("disciplina");
            let title = item
                .title
                .as_deref()
                .or(item.file_name.as_deref())
                .unwrap_or("material");
            changes.push((
                "material".to_string(),
                format!("Material removido em {discipline}: {title}"),
            ));
        }
    }

    if !current.lessons.is_empty() {
        let previous_lessons: HashSet<String> =
            previous.lessons.iter().filter_map(lesson_key).collect();
        let current_lessons: HashSet<String> =
            current.lessons.iter().filter_map(lesson_key).collect();
        for item in &current.lessons {
            let Some(key) = lesson_key(item) else {
                continue;
            };
            if previous_lessons.contains(&key) {
                continue;
            }
            let discipline = item
                .discipline_code
                .as_deref()
                .or(item.discipline_name.as_deref())
                .unwrap_or("disciplina");
            let title = item.title.as_deref().unwrap_or("nova aula");
            changes.push((
                "lesson".to_string(),
                format!("Nova aula em {discipline}: {title}"),
            ));
        }
        for item in &previous.lessons {
            let Some(key) = lesson_key(item) else {
                continue;
            };
            if current_lessons.contains(&key) {
                continue;
            }
            let discipline = item
                .discipline_code
                .as_deref()
                .or(item.discipline_name.as_deref())
                .unwrap_or("disciplina");
            let title = item.title.as_deref().unwrap_or("aula");
            changes.push((
                "lesson".to_string(),
                format!("Aula removida em {discipline}: {title}"),
            ));
        }
    }

    changes
}

pub fn store_snapshot(app: &AppHandle, data: &StudentData) -> Result<Vec<Change>, String> {
    let mut connection = connect(app)?;
    let previous_payload: Option<String> = connection
        .query_row(
            "SELECT payload FROM snapshots ORDER BY id DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| format!("ler cache: {error}"))?;
    let previous = previous_payload
        .as_deref()
        .and_then(|raw| serde_json::from_str::<StudentData>(raw).ok());
    let changes = previous
        .as_ref()
        .filter(|previous| crate::sections::mesmo_vinculo(data, previous))
        .map(|previous| diff(previous, data))
        .unwrap_or_default();

    let payload =
        serde_json::to_string(data).map_err(|error| format!("serializar dados: {error}"))?;
    let transaction = connection
        .transaction()
        .map_err(|error| format!("iniciar transacao: {error}"))?;
    transaction
        .execute(
            "INSERT INTO snapshots (fetched_at, payload) VALUES (?1, ?2)",
            params![data.fetched_at, payload],
        )
        .map_err(|error| format!("salvar snapshot: {error}"))?;
    let snapshot_id = transaction.last_insert_rowid();

    let mut saved = Vec::with_capacity(changes.len());
    if !changes.is_empty() {
        let mut insert = transaction
            .prepare("INSERT INTO changes (detected_at, snapshot_id, kind, summary) VALUES (?1, ?2, ?3, ?4)")
            .map_err(|error| format!("preparar mudancas: {error}"))?;
        for (kind, summary) in changes {
            insert
                .execute(params![data.fetched_at, snapshot_id, kind, summary])
                .map_err(|error| format!("salvar mudanca: {error}"))?;
            saved.push(Change {
                id: transaction.last_insert_rowid(),
                detected_at: data.fetched_at.clone(),
                kind,
                summary,
            });
        }
    }
    transaction
        .commit()
        .map_err(|error| format!("confirmar transacao: {error}"))?;
    saved.reverse();
    Ok(saved)
}

pub fn latest_data(app: &AppHandle) -> Result<Option<StudentData>, String> {
    let connection = connect(app)?;
    let mut statement = connection
        .prepare("SELECT payload FROM snapshots ORDER BY id DESC LIMIT 50")
        .map_err(|error| format!("preparar cache: {error}"))?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|error| format!("ler cache: {error}"))?;
    for row in rows {
        let raw = row.map_err(|error| format!("ler cache: {error}"))?;
        if let Ok(data) = serde_json::from_str::<StudentData>(&raw) {
            if data.has_academic_data() {
                return Ok(Some(data));
            }
        }
    }
    Ok(None)
}

#[tauri::command]
pub fn get_cached_data(app: AppHandle) -> Result<Option<StudentData>, String> {
    latest_data(&app)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sections::{
        Assessment, DisciplineAbsences, DisciplineGrades, LessonContent, Material,
    };

    fn base(fetched_at: &str) -> StudentData {
        StudentData {
            fetched_at: fetched_at.to_string(),
            profile: None,
            grades: Vec::new(),
            absences: Vec::new(),
            schedule: Vec::new(),
            history: Vec::new(),
            materials: Vec::new(),
            lessons: Vec::new(),
            errors: Vec::new(),
        }
    }

    fn discipline(code: &str, grade: Option<f64>) -> DisciplineGrades {
        DisciplineGrades {
            code: Some(code.to_string()),
            name: None,
            professor: None,
            final_grade: None,
            assessments: vec![Assessment {
                title: None,
                suffix: Some("P1".to_string()),
                weight: None,
                expected_at: None,
                exam_at: None,
                published_at: None,
                grade,
                grade_at: None,
            }],
        }
    }

    #[test]
    fn detects_published_grade() {
        let previous = base("t0");
        let mut current = base("t1");
        current.grades.push(discipline("ECN008", Some(7.5)));

        let changes = diff(&previous, &current);
        assert_eq!(changes.len(), 1);
        assert_eq!(changes[0].0, "grade");
        assert!(changes[0].1.contains("publicada"));
        assert!(changes[0].1.contains("ECN008"));
    }

    #[test]
    fn detects_changed_grade_absence_and_schedule() {
        let mut previous = base("t0");
        previous.grades.push(discipline("ECN008", Some(7.5)));
        previous.absences.push(DisciplineAbsences {
            code: Some("ECN008".to_string()),
            name: None,
            professor: None,
            classes: 0,
            classes_given: 10,
            absences: 1,
            presences: 9,
            presence_rate: None,
            total_workload: 40,
        });

        let mut current = base("t1");
        current.grades.push(discipline("ECN008", Some(8.0)));
        current.absences.push(DisciplineAbsences {
            code: Some("ECN008".to_string()),
            name: None,
            professor: None,
            classes: 0,
            classes_given: 12,
            absences: 2,
            presences: 10,
            presence_rate: None,
            total_workload: 40,
        });
        current.schedule.push(ScheduleSlot {
            day: Some("Segunda-Feira".to_string()),
            start: Some("07:40".to_string()),
            end: Some("08:30".to_string()),
            code: Some("ECN008".to_string()),
            name: None,
            professor: None,
            class_letter: None,
            unit: None,
        });

        let changes = diff(&previous, &current);
        let kinds: Vec<&str> = changes.iter().map(|(kind, _)| kind.as_str()).collect();
        assert!(kinds.contains(&"grade"));
        assert!(kinds.contains(&"absence"));
        assert!(kinds.contains(&"schedule"));
        assert_eq!(changes.len(), 3);
    }

    #[test]
    fn detects_new_absence_material_and_lesson() {
        let previous = base("t0");
        let mut current = base("t1");
        current.absences.push(DisciplineAbsences {
            code: Some("ECN008".to_string()),
            name: None,
            professor: None,
            classes: 0,
            classes_given: 10,
            absences: 2,
            presences: 8,
            presence_rate: None,
            total_workload: 40,
        });
        current.materials.push(Material {
            id: Some("material-1".to_string()),
            title: Some("Slides da aula".to_string()),
            description: None,
            kind: None,
            url: None,
            download_ref: None,
            file_name: None,
            published_at: None,
            discipline_code: Some("ECN008".to_string()),
            discipline_name: None,
        });
        current.lessons.push(LessonContent {
            id: Some("lesson-1".to_string()),
            discipline_code: Some("ECN008".to_string()),
            discipline_name: None,
            title: Some("Introdução".to_string()),
            description: None,
            summary: None,
            objective: None,
            for_absent: None,
            date: Some("2026-10-26".to_string()),
            realized_at: None,
            class_count: 1,
            absences: 0,
        });

        let changes = diff(&previous, &current);
        let kinds: Vec<&str> = changes.iter().map(|(kind, _)| kind.as_str()).collect();
        assert!(kinds.contains(&"absence"));
        assert!(kinds.contains(&"material"));
        assert!(kinds.contains(&"lesson"));
        assert_eq!(changes.len(), 3);
    }

    #[test]
    fn ignores_empty_sections_from_partial_fetch() {
        let mut previous = base("t0");
        previous.grades.push(discipline("ECN008", Some(7.5)));
        previous.absences.push(DisciplineAbsences {
            code: Some("ECN008".to_string()),
            name: None,
            professor: None,
            classes: 0,
            classes_given: 10,
            absences: 1,
            presences: 9,
            presence_rate: None,
            total_workload: 40,
        });
        previous.schedule.push(ScheduleSlot {
            day: Some("Segunda-Feira".to_string()),
            start: Some("07:40".to_string()),
            end: Some("08:30".to_string()),
            code: Some("ECN008".to_string()),
            name: None,
            professor: None,
            class_letter: None,
            unit: None,
        });
        previous.materials.push(Material {
            id: Some("material-1".to_string()),
            title: Some("Slides".to_string()),
            description: None,
            kind: None,
            url: None,
            download_ref: None,
            file_name: None,
            published_at: None,
            discipline_code: Some("ECN008".to_string()),
            discipline_name: None,
        });

        let current = base("t1");
        assert!(diff(&previous, &current).is_empty());
    }

    #[test]
    fn no_changes_for_identical_snapshots() {
        let mut previous = base("t0");
        previous.grades.push(discipline("ECN008", Some(7.5)));
        let current = StudentData {
            fetched_at: "t1".to_string(),
            ..previous.clone()
        };
        assert!(diff(&previous, &current).is_empty());
    }

    #[test]
    fn detects_removed_grade_absence_material_and_lesson() {
        let mut previous = base("t0");
        previous.grades.push(discipline("ECN008", Some(7.5)));
        previous.absences.push(DisciplineAbsences {
            code: Some("ECN008".to_string()),
            name: None,
            professor: None,
            classes: 0,
            classes_given: 10,
            absences: 2,
            presences: 8,
            presence_rate: None,
            total_workload: 40,
        });
        previous.materials.push(Material {
            id: Some("material-1".to_string()),
            title: Some("Slides".to_string()),
            description: None,
            kind: None,
            url: None,
            download_ref: None,
            file_name: None,
            published_at: None,
            discipline_code: Some("ECN008".to_string()),
            discipline_name: None,
        });
        previous.lessons.push(LessonContent {
            id: Some("lesson-1".to_string()),
            discipline_code: Some("ECN008".to_string()),
            discipline_name: None,
            title: Some("Introdução".to_string()),
            description: None,
            summary: None,
            objective: None,
            for_absent: None,
            date: Some("2026-10-26".to_string()),
            realized_at: None,
            class_count: 1,
            absences: 0,
        });

        let mut current = base("t1");
        current.grades.push(discipline("OUTRA", Some(5.0)));
        current.absences.push(DisciplineAbsences {
            code: Some("OUTRA".to_string()),
            name: None,
            professor: None,
            classes: 0,
            classes_given: 10,
            absences: 0,
            presences: 10,
            presence_rate: None,
            total_workload: 40,
        });
        current.materials.push(Material {
            id: Some("material-2".to_string()),
            title: Some("Outro".to_string()),
            description: None,
            kind: None,
            url: None,
            download_ref: None,
            file_name: None,
            published_at: None,
            discipline_code: Some("OUTRA".to_string()),
            discipline_name: None,
        });
        current.lessons.push(LessonContent {
            id: Some("lesson-2".to_string()),
            discipline_code: Some("OUTRA".to_string()),
            discipline_name: None,
            title: Some("Outra aula".to_string()),
            description: None,
            summary: None,
            objective: None,
            for_absent: None,
            date: Some("2026-10-27".to_string()),
            realized_at: None,
            class_count: 1,
            absences: 0,
        });

        let summaries: Vec<String> = diff(&previous, &current)
            .into_iter()
            .map(|(_, summary)| summary)
            .collect();
        assert!(summaries.iter().any(|text| text.contains("Nota removida")));
        assert!(
            summaries
                .iter()
                .any(|text| text.contains("Faltas removidas"))
        );
        assert!(
            summaries
                .iter()
                .any(|text| text.contains("Material removido"))
        );
        assert!(summaries.iter().any(|text| text.contains("Aula removida")));

        current.errors.push("materiais: falha parcial".into());
        for changes in [diff(&previous, &current), diff(&current, &previous)] {
            assert!(changes.iter().all(|(kind, _)| kind != "material"));
            assert!(changes.iter().any(|(kind, _)| kind == "lesson"));
        }
    }

    #[test]
    fn grade_map_does_not_collide_on_pipe_in_code_or_label() {
        let mut data = base("t0");
        data.grades.push(DisciplineGrades {
            code: Some("A|B".to_string()),
            name: None,
            professor: None,
            final_grade: None,
            assessments: vec![Assessment {
                title: None,
                suffix: Some("C".to_string()),
                weight: None,
                expected_at: None,
                exam_at: None,
                published_at: None,
                grade: Some(7.0),
                grade_at: None,
            }],
        });
        data.grades.push(DisciplineGrades {
            code: Some("A".to_string()),
            name: None,
            professor: None,
            final_grade: None,
            assessments: vec![Assessment {
                title: None,
                suffix: Some("B|C".to_string()),
                weight: None,
                expected_at: None,
                exam_at: None,
                published_at: None,
                grade: Some(8.0),
                grade_at: None,
            }],
        });

        assert_eq!(grade_map(&data).len(), 2);
    }
}
