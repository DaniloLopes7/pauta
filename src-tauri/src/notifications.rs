use crate::db::Change;
use tauri::AppHandle;
use tauri_plugin_notification::{NotificationExt, PermissionState};

fn compact(text: &str, limit: usize) -> String {
    let clean = text.replace('\n', " ").replace('\r', " ");
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() <= limit {
        clean
    } else {
        format!("{}…", clean.chars().take(limit).collect::<String>())
    }
}

fn title_for_kind(kind: &str) -> &'static str {
    match kind {
        "grade" => "Nota atualizada",
        "absence" => "Faltas atualizadas",
        "history" => "Histórico atualizado",
        "schedule" => "Horário atualizado",
        "material" => "Novo material",
        "lesson" => "Nova aula",
        _ => "SIGA atualizado",
    }
}

fn notification_text(changes: &[Change]) -> (String, String) {
    if changes.is_empty() {
        return (String::new(), String::new());
    }
    if changes.len() == 1 {
        return (
            title_for_kind(&changes[0].kind).to_string(),
            compact(&changes[0].summary, 240),
        );
    }

    let mut body = changes
        .iter()
        .take(3)
        .map(|change| change.summary.as_str())
        .collect::<Vec<_>>()
        .join(" · ");
    if changes.len() > 3 {
        body.push_str(&format!(" · e mais {}", changes.len() - 3));
    }
    (
        format!("{} mudanças no SIGA", changes.len()),
        compact(&body, 360),
    )
}

pub fn ensure_permission(app: &AppHandle) -> Result<bool, String> {
    let notification = app.notification();
    match notification.permission_state() {
        Ok(PermissionState::Granted) => Ok(true),
        Ok(PermissionState::Denied) => Ok(false),
        Ok(PermissionState::Prompt | PermissionState::PromptWithRationale) => {
            match notification.request_permission() {
                Ok(PermissionState::Granted) => Ok(true),
                Ok(_) => Ok(false),
                Err(error) => Err(format!("permissão de notificação: {error}")),
            }
        }
        Err(error) => Err(format!("permissão de notificação: {error}")),
    }
}

#[tauri::command]
pub fn request_notification_permission(app: AppHandle) -> Result<bool, String> {
    ensure_permission(&app)
}

pub fn notify_changes(app: &AppHandle, changes: &[Change]) {
    if changes.is_empty() || !crate::prefs::notify_enabled() {
        return;
    }
    if !matches!(
        app.notification().permission_state(),
        Ok(PermissionState::Granted)
    ) {
        return;
    }

    let (title, body) = notification_text(changes);
    if title.is_empty() || body.is_empty() {
        return;
    }

    if let Err(error) = app
        .notification()
        .builder()
        .title(title)
        .body(body)
        .auto_cancel()
        .show()
    {
        eprintln!("notificação: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn change(kind: &str, summary: &str) -> Change {
        Change {
            id: 1,
            detected_at: "2026-10-26T12:00:00Z".to_string(),
            kind: kind.to_string(),
            summary: summary.to_string(),
        }
    }

    #[test]
    fn uses_kind_specific_title_for_one_change() {
        let (title, body) = notification_text(&[change("grade", "Nota publicada em ECN008")]);
        assert_eq!(title, "Nota atualizada");
        assert_eq!(body, "Nota publicada em ECN008");
    }

    #[test]
    fn groups_multiple_changes() {
        let changes = vec![
            change("grade", "Nota publicada em A"),
            change("absence", "Faltas em B"),
            change("material", "Novo material em C"),
            change("schedule", "Horário alterado"),
        ];
        let (title, body) = notification_text(&changes);
        assert_eq!(title, "4 mudanças no SIGA");
        assert!(body.contains("Nota publicada em A"));
        assert!(body.contains("e mais 1"));
    }

    #[test]
    fn compacts_whitespace_and_limits_length() {
        let text = compact("linha 1\n\nlinha 2", 80);
        assert_eq!(text, "linha 1 linha 2");
        assert!(compact(&"a".repeat(300), 20).chars().count() <= 21);
    }
}
