use std::io::ErrorKind;
use std::path::Path;
use tauri::{AppHandle, Manager, State};

use crate::{google_calendar, google_ia, session};

fn remove_file_if_exists(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("apagar {}: {error}", path.display())),
    }
}

fn remove_dir_if_exists(path: &Path) -> Result<(), String> {
    match std::fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("apagar {}: {error}", path.display())),
    }
}

fn remove_legacy_captures(data_dir: &Path) -> Result<(), String> {
    let entries = match std::fs::read_dir(data_dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(format!("ler {}: {error}", data_dir.display())),
    };

    let mut errors = Vec::new();
    for entry in entries {
        let entry = match entry {
            Ok(entry) => entry,
            Err(error) => {
                errors.push(format!("ler {}: {error}", data_dir.display()));
                continue;
            }
        };
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("student-data-") && name.ends_with(".json") {
            record(remove_file_if_exists(&entry.path()), &mut errors);
        }
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

fn record(result: Result<(), String>, errors: &mut Vec<String>) {
    if let Err(error) = result {
        errors.push(error);
    }
}

#[tauri::command]
pub async fn clear_local_data(
    app: AppHandle,
    state: State<'_, session::AppState>,
) -> Result<session::SessionStatus, String> {
    let mut errors = Vec::new();

    let status = match session::logout_inner(&app, state.inner()).await {
        Ok(status) => status,
        Err(error) => {
            errors.push(error);
            state.inner().status()
        }
    };

    let data_dir = match app.path().app_data_dir() {
        Ok(data_dir) => Some(data_dir),
        Err(error) => {
            errors.push(format!("localizar dados do app: {error}"));
            None
        }
    };

    if let Some(data_dir) = data_dir.as_deref() {
        for name in [
            "meu-siga.db",
            "meu-siga.db-wal",
            "meu-siga.db-shm",
            "meu-siga.db-journal",
        ] {
            record(remove_file_if_exists(&data_dir.join(name)), &mut errors);
        }
        record(
            remove_dir_if_exists(&data_dir.join("captures")),
            &mut errors,
        );
        record(remove_legacy_captures(data_dir), &mut errors);
    }

    if let Ok(download_dir) = app.path().download_dir() {
        record(
            remove_dir_if_exists(&download_dir.join("Discens")),
            &mut errors,
        );
        record(
            remove_dir_if_exists(&download_dir.join("Pauta")),
            &mut errors,
        );
    }

    record(google_calendar::clear_store(), &mut errors);
    record(google_ia::clear_key(&app), &mut errors);

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.clear_all_browsing_data();
    }

    if errors.is_empty() {
        Ok(status)
    } else {
        Err(format!(
            "alguns dados locais não puderam ser apagados: {}",
            errors.join("; ")
        ))
    }
}
