use chrono::{DateTime, Days, FixedOffset, NaiveDate, NaiveDateTime, SecondsFormat, TimeZone, Utc};
use serde::Serialize;
use std::time::Duration;

const CURSO_CALENDAR_ID: &str =
    "e9ea30d8dedbb775b65ccd2acdaaaec94200e7032469ad701194d745108c34de@group.calendar.google.com";
const CURSO_CALENDAR_NAME: &str = "Ciência de dados";
const CURSO_ICS_URL: &str = "https://calendar.google.com/calendar/ical/e9ea30d8dedbb775b65ccd2acdaaaec94200e7032469ad701194d745108c34de%40group.calendar.google.com/public/basic.ics";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgendaCursoEvento {
    id: String,
    calendar_id: String,
    calendar_name: String,
    title: String,
    start: String,
    end: String,
    all_day: bool,
    location: Option<String>,
    link: Option<String>,
}

#[derive(Default)]
struct IcsEvento {
    start: String,
    start_params: String,
    end: String,
    end_params: String,
    summary: Option<String>,
    location: Option<String>,
    uid: Option<String>,
    status: Option<String>,
}

fn desdobrar(ics: &str) -> Vec<String> {
    let mut linhas: Vec<String> = Vec::new();
    for linha in ics.replace("\r\n", "\n").split('\n') {
        if (linha.starts_with(' ') || linha.starts_with('\t')) && !linhas.is_empty() {
            linhas.last_mut().unwrap().push_str(&linha[1..]);
        } else {
            linhas.push(linha.to_string());
        }
    }
    linhas
}

fn desescapar(valor: &str) -> String {
    let mut saida = String::with_capacity(valor.len());
    let mut chars = valor.chars();
    while let Some(caractere) = chars.next() {
        if caractere != '\\' {
            saida.push(caractere);
            continue;
        }
        match chars.next() {
            Some('n') | Some('N') => saida.push('\n'),
            Some(',') => saida.push(','),
            Some(';') => saida.push(';'),
            Some('\\') => saida.push('\\'),
            Some(outro) => saida.push(outro),
            None => {}
        }
    }
    saida
}

fn dividir(linha: &str) -> Option<(&str, &str, &str)> {
    let (esquerda, valor) = linha.split_once(':')?;
    match esquerda.split_once(';') {
        Some((nome, params)) => Some((nome, params, valor)),
        None => Some((esquerda, "", valor)),
    }
}

fn tzid(params: &str) -> Option<&str> {
    params
        .split(';')
        .find_map(|param| param.trim().strip_prefix("TZID="))
        .map(|valor| valor.trim_matches('"'))
}

fn interpretar_data(valor: &str, params: &str) -> Option<(DateTime<Utc>, bool)> {
    let valor = valor.trim();
    if valor.len() == 8 && valor.chars().all(|c| c.is_ascii_digit()) {
        let data = NaiveDate::parse_from_str(valor, "%Y%m%d").ok()?;
        return Some((data.and_hms_opt(0, 0, 0)?.and_utc(), true));
    }
    if let Ok(data) = DateTime::parse_from_rfc3339(valor) {
        return Some((data.with_timezone(&Utc), false));
    }
    if let Ok(data) = NaiveDateTime::parse_from_str(valor, "%Y%m%dT%H%M%SZ") {
        return Some((data.and_utc(), false));
    }
    if let Ok(data) = NaiveDateTime::parse_from_str(valor, "%Y%m%dT%H%M%S") {
        let deslocamento = if tzid(params).is_some_and(|zona| zona.contains("Sao_Paulo")) {
            FixedOffset::west_opt(3 * 3600)?
        } else {
            FixedOffset::east_opt(0)?
        };
        return Some((
            deslocamento
                .from_local_datetime(&data)
                .single()?
                .with_timezone(&Utc),
            false,
        ));
    }
    None
}

fn converter(raw: &IcsEvento, de: DateTime<Utc>, ate: DateTime<Utc>) -> Option<AgendaCursoEvento> {
    if raw
        .status
        .as_deref()
        .is_some_and(|status| status.eq_ignore_ascii_case("CANCELLED"))
    {
        return None;
    }
    let (inicio, dia_todo) = interpretar_data(&raw.start, &raw.start_params)?;
    let fim = if raw.end.trim().is_empty() {
        if dia_todo {
            inicio.checked_add_days(Days::new(1))?
        } else {
            inicio
        }
    } else {
        interpretar_data(&raw.end, &raw.end_params)?.0
    };
    let fim = if fim < inicio { inicio } else { fim };
    if inicio >= ate || fim <= de {
        return None;
    }
    let formatar = |data: DateTime<Utc>| {
        if dia_todo {
            data.format("%Y-%m-%d").to_string()
        } else {
            data.to_rfc3339_opts(SecondsFormat::Secs, true)
        }
    };
    let titulo = raw
        .summary
        .as_deref()
        .map(desescapar)
        .filter(|valor| !valor.trim().is_empty())
        .unwrap_or_else(|| "(sem título)".to_string());
    let start = formatar(inicio);
    let id = raw
        .uid
        .as_deref()
        .map(str::trim)
        .filter(|valor| !valor.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("{start}|{titulo}"));
    Some(AgendaCursoEvento {
        id,
        calendar_id: CURSO_CALENDAR_ID.to_string(),
        calendar_name: CURSO_CALENDAR_NAME.to_string(),
        title: titulo,
        start,
        end: formatar(fim),
        all_day: dia_todo,
        location: raw
            .location
            .as_deref()
            .map(desescapar)
            .filter(|valor| !valor.trim().is_empty()),
        link: None,
    })
}

fn extrair_agenda(ics: &str, de: DateTime<Utc>, ate: DateTime<Utc>) -> Vec<AgendaCursoEvento> {
    let mut eventos = Vec::new();
    let mut atual: Option<IcsEvento> = None;
    for linha in desdobrar(ics) {
        if linha.starts_with("BEGIN:VEVENT") {
            atual = Some(IcsEvento::default());
            continue;
        }
        if linha.starts_with("END:VEVENT") {
            if let Some(raw) = atual.take()
                && let Some(evento) = converter(&raw, de, ate)
            {
                eventos.push(evento);
            }
            continue;
        }
        let Some(raw) = atual.as_mut() else {
            continue;
        };
        let Some((nome, params, valor)) = dividir(&linha) else {
            continue;
        };
        match nome {
            "DTSTART" => {
                raw.start = valor.to_string();
                raw.start_params = params.to_string();
            }
            "DTEND" => {
                raw.end = valor.to_string();
                raw.end_params = params.to_string();
            }
            "SUMMARY" => raw.summary = Some(valor.to_string()),
            "LOCATION" => raw.location = Some(valor.to_string()),
            "UID" => raw.uid = Some(valor.to_string()),
            "STATUS" => raw.status = Some(valor.to_string()),
            _ => {}
        }
    }
    eventos.sort_by(|a, b| a.start.cmp(&b.start));
    eventos.truncate(2000);
    eventos
}

#[tauri::command]
pub async fn buscar_compromissos_curso(
    time_min: String,
    time_max: String,
) -> Result<Vec<AgendaCursoEvento>, String> {
    let de = DateTime::parse_from_rfc3339(&time_min)
        .map_err(|_| "Período inválido para buscar a agenda da turma.".to_string())?
        .with_timezone(&Utc);
    let ate = DateTime::parse_from_rfc3339(&time_max)
        .map_err(|_| "Período inválido para buscar a agenda da turma.".to_string())?
        .with_timezone(&Utc);
    if ate <= de {
        return Err("Período inválido para buscar a agenda da turma.".to_string());
    }
    let cliente = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Discens-Fatec")
        .build()
        .map_err(|erro| format!("Preparar a agenda da turma: {erro}"))?;
    let resposta = cliente
        .get(CURSO_ICS_URL)
        .send()
        .await
        .map_err(|erro| format!("Buscar a agenda da turma: {erro}"))?;
    if !resposta.status().is_success() {
        return Err(format!(
            "A agenda da turma respondeu {}. Tente de novo mais tarde.",
            resposta.status().as_u16()
        ));
    }
    let texto = resposta
        .text()
        .await
        .map_err(|erro| format!("Ler a agenda da turma: {erro}"))?;
    Ok(extrair_agenda(&texto, de, ate))
}

#[cfg(test)]
mod tests {
    use super::{extrair_agenda, interpretar_data};
    use chrono::{TimeZone, Utc};

    const ICS: &str = "BEGIN:VCALENDAR\r\n\
BEGIN:VEVENT\r\n\
UID:evento-1\r\n\
DTSTART:20261110T104000Z\r\n\
DTEND:20261110T122000Z\r\n\
SUMMARY:Aula remota - Matemática\r\n\
LOCATION:Teams\r\n\
END:VEVENT\r\n\
BEGIN:VEVENT\r\n\
UID:evento-2\r\n\
DTSTART;VALUE=DATE:20261115\r\n\
DTEND;VALUE=DATE:20261116\r\n\
SUMMARY:Feriado\r\n\
END:VEVENT\r\n\
BEGIN:VEVENT\r\n\
UID:evento-3\r\n\
DTSTART:20261001T000000Z\r\n\
DTEND:20261001T010000Z\r\n\
SUMMARY:Fora do período\r\n\
END:VEVENT\r\n\
BEGIN:VEVENT\r\n\
UID:evento-4\r\n\
STATUS:CANCELLED\r\n\
DTSTART:20261112T100000Z\r\n\
DTEND:20261112T110000Z\r\n\
SUMMARY:Evento cancelado\r\n\
END:VEVENT\r\n\
END:VCALENDAR\r\n";

    fn periodo() -> (chrono::DateTime<Utc>, chrono::DateTime<Utc>) {
        (
            Utc.with_ymd_and_hms(2026, 11, 1, 0, 0, 0).unwrap(),
            Utc.with_ymd_and_hms(2026, 12, 1, 0, 0, 0).unwrap(),
        )
    }

    #[test]
    fn extrai_eventos_no_periodo_e_ignora_cancelados() {
        let (de, ate) = periodo();
        let eventos = extrair_agenda(ICS, de, ate);
        assert_eq!(eventos.len(), 2);
        assert_eq!(eventos[0].title, "Aula remota - Matemática");
        assert!(!eventos[0].all_day);
        assert_eq!(eventos[0].start, "2026-11-10T10:40:00Z");
        assert_eq!(eventos[0].end, "2026-11-10T12:20:00Z");
        assert_eq!(eventos[0].location.as_deref(), Some("Teams"));
        assert_eq!(eventos[1].title, "Feriado");
        assert!(eventos[1].all_day);
        assert_eq!(eventos[1].start, "2026-11-15");
        assert_eq!(eventos[1].end, "2026-11-16");
    }

    #[test]
    fn interpreta_data_com_fuso_de_sao_paulo() {
        let (data, dia_todo) =
            interpretar_data("20261110T104000", "TZID=America/Sao_Paulo").unwrap();
        assert!(!dia_todo);
        assert_eq!(
            data.to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
            "2026-11-10T13:40:00Z"
        );
    }
}
