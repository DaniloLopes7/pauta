use std::sync::atomic::{AtomicBool, Ordering};

static AUTO_REFRESH: AtomicBool = AtomicBool::new(true);
static NOTIFY_CHANGES: AtomicBool = AtomicBool::new(true);

pub fn auto_refresh_enabled() -> bool {
    AUTO_REFRESH.load(Ordering::Relaxed)
}

pub fn notify_enabled() -> bool {
    NOTIFY_CHANGES.load(Ordering::Relaxed)
}

#[tauri::command]
pub fn definir_preferencias(atualizar_sozinho: bool, avisar_mudancas: bool) {
    AUTO_REFRESH.store(atualizar_sozinho, Ordering::Relaxed);
    NOTIFY_CHANGES.store(avisar_mudancas, Ordering::Relaxed);
}
