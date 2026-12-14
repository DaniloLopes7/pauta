mod agenda_curso;
mod chat;
mod chat_context;
mod chat_guard;
mod db;
mod download;
mod gemini;
mod google_calendar;
mod google_ia;
mod login;
mod login_assist;
mod lousa;
mod notes;
mod notifications;
mod office;
mod prefs;
mod privacy;
mod scrape;
mod secrets;
mod sections;
mod session;

use tauri::{Emitter, Manager};

#[cfg(desktop)]
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(desktop)]
use tauri::{
    WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

#[cfg(desktop)]
#[derive(Default)]
struct TrayState(AtomicBool);

#[cfg(desktop)]
fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(desktop)]
fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Abrir Pauta", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut tray = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("Pauta")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }

    tray.build(app)?;
    Ok(())
}

const AUTO_REFRESH_INTERVAL: std::time::Duration = std::time::Duration::from_secs(30 * 60);

fn start_auto_refresh(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(AUTO_REFRESH_INTERVAL).await;
            if !prefs::auto_refresh_enabled() {
                continue;
            }
            let state = app.state::<session::AppState>();
            if state.cookie_count() == 0 || state.is_logging_in() {
                continue;
            }
            match sections::fetch_data_silent(&app, state.inner()).await {
                Ok(data) => {
                    let _ = app.emit("siga://data-updated", data);
                }
                Err(error) if error == sections::SESSAO_DEGRADADA => {
                    let _ = app.emit(
                        "siga://data-error",
                        "A sessão do SIGA expirou. Entre novamente para atualizar os dados.",
                    );
                }
                Err(error) => {
                    eprintln!("verificação automática: {error}");
                }
            }
        }
    });
}

#[cfg(desktop)]
fn migrate_legacy_dirs() {
    use std::path::PathBuf;
    const OLD: &str = "com.dan.discensfatec";
    const NEW: &str = "app.pauta";
    let env_dir = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let home = env_dir("HOME").or_else(|| env_dir("USERPROFILE"));
    let mut bases: Vec<PathBuf> = Vec::new();
    #[cfg(target_os = "macos")]
    if let Some(home) = &home {
        for sub in [
            "Library/Application Support",
            "Library/Caches",
            "Library/WebKit",
            "Library/HTTPStorages",
            "Library/Logs",
        ] {
            bases.push(home.join(sub));
        }
    }
    #[cfg(target_os = "linux")]
    if let Some(home) = &home {
        bases.push(env_dir("XDG_DATA_HOME").unwrap_or_else(|| home.join(".local/share")));
        bases.push(env_dir("XDG_CONFIG_HOME").unwrap_or_else(|| home.join(".config")));
        bases.push(env_dir("XDG_CACHE_HOME").unwrap_or_else(|| home.join(".cache")));
    }
    #[cfg(windows)]
    {
        let _ = &home;
        bases.extend(env_dir("APPDATA"));
        bases.extend(env_dir("LOCALAPPDATA"));
    }
    for base in bases {
        let old = base.join(OLD);
        let new = base.join(NEW);
        if old.is_dir() && !new.exists() {
            let _ = std::fs::rename(&old, &new);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(desktop)]
    migrate_legacy_dirs();
    let builder = tauri::Builder::default();

    // Só uma instância: abrir o app de novo traz a janela que já está aberta
    // (inclusive se estiver minimizada ou na bandeja) em vez de abrir outra.
    // Precisa ser o primeiro plugin registrado.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        show_main_window(app);
    }));

    let builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(session::AppState::new());

    #[cfg(desktop)]
    let builder = builder.manage(TrayState::default());

    builder
        .setup(|app| {
            let state = app.state::<session::AppState>();
            state.restore_persisted();

            // WebKitGTK usa por padrão a aceleração "sob demanda" e renderiza a
            // rolagem por software; forçar a GPU deixa a interface fluida.
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.with_webview(|webview| {
                    use webkit2gtk::{HardwareAccelerationPolicy, SettingsExt, WebViewExt};
                    if let Some(settings) = webview.inner().settings() {
                        settings
                            .set_hardware_acceleration_policy(HardwareAccelerationPolicy::Always);
                    }
                });
            }

            #[cfg(desktop)]
            {
                if let Err(err) = setup_tray(app.handle()) {
                    eprintln!("failed to create tray icon: {err}");
                } else {
                    app.state::<TrayState>().0.store(true, Ordering::Relaxed);
                }
            }

            start_auto_refresh(app.handle().clone());
            lousa::start_worker(app.handle().clone());

            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main"
                    && window
                        .app_handle()
                        .state::<TrayState>()
                        .0
                        .load(Ordering::Relaxed)
                {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }

            #[cfg(mobile)]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            session::get_status,
            session::check_session,
            session::logout,
            privacy::clear_local_data,
            login::open_login,
            login::take_login_error,
            login_assist::login_assist_supported,
            login_assist::login_credentials,
            login_assist::login_submit_code,
            login_assist::login_assist_cancel,
            login::renew_session,
            notifications::request_notification_permission,
            prefs::definir_preferencias,
            sections::fetch_student_data,
            download::download_material,
            download::open_material_link,
            google_calendar::get_google_calendar_status,
            google_calendar::save_google_calendar_credentials,
            google_calendar::connect_google_calendar,
            google_calendar::disconnect_google_calendar,
            google_calendar::export_google_calendar,
            google_calendar::listar_calendarios_google,
            google_calendar::definir_calendarios_importados,
            google_calendar::buscar_compromissos_google,
            agenda_curso::buscar_compromissos_curso,
            db::get_cached_data,
            notes::listar_notas,
            notes::buscar_notas,
            notes::ler_nota,
            notes::criar_nota,
            notes::listar_estrutura_notas,
            notes::criar_pasta,
            notes::garantir_pasta,
            notes::renomear_pasta,
            notes::mover_pasta,
            notes::apagar_pasta,
            notes::mover_nota,
            notes::renomear_nota,
            notes::salvar_nota,
            notes::apagar_nota,
            notes::apagar_todas_notas,
            notes::importar_nota,
            notes::exportar_nota,
            notes::abrir_pasta_notas,
            google_ia::get_google_ia_status,
            google_ia::conectar_google_ia,
            google_ia::testar_google_ia,
            google_ia::desconectar_google_ia,
            google_ia::definir_recurso_google_ia,
            lousa::validar_foto_lousa,
            lousa::salvar_foto_lousa,
            lousa::listar_lousas,
            lousa::obter_lousa,
            lousa::reprocessar_lousa,
            lousa::vincular_lousa,
            chat::chat_enviar,
            chat::chat_decidir_acesso,
            chat::chat_ver_contexto,
            chat::chat_listar_anexaveis,
            chat::chat_nova_conversa,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
