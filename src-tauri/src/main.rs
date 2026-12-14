// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // No Linux, o WebKitGTK renderiza pela GPU (DMABUF + composição). Forçar
    // WEBKIT_DISABLE_DMABUF_RENDERER=1 ou WEBKIT_DISABLE_COMPOSITING_MODE=1
    // faz cada quadro passar pela CPU e deixa a rolagem travada. Quem tiver
    // tela em branco em alguma GPU pode definir essas variáveis ao abrir o app.
    meu_siga_lib::run()
}
