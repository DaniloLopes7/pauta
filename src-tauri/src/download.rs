use crate::session::AppState;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};
use tauri_plugin_opener::OpenerExt;

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let (Some(high), Some(low)) =
                (hex_value(bytes[index + 1]), hex_value(bytes[index + 2]))
            {
                out.push(high * 16 + low);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn filename_from_disposition(value: &str) -> Option<String> {
    let lower = value.to_ascii_lowercase();
    if let Some(index) = lower.find("filename*=") {
        let rest = value[index + "filename*=".len()..].trim();
        let rest = rest.split(';').next().unwrap_or(rest).trim();
        if let Some((_, encoded)) = rest.split_once("''") {
            let decoded = percent_decode(encoded.trim_matches('"'));
            if !decoded.is_empty() {
                return Some(decoded);
            }
        }
    }
    if let Some(index) = lower.find("filename=") {
        let rest = value[index + "filename=".len()..].trim();
        let rest = rest.split(';').next().unwrap_or(rest).trim();
        let name = rest.trim_matches('"');
        if !name.is_empty() {
            return Some(name.to_string());
        }
    }
    None
}

fn filename_from_url(url: &reqwest::Url) -> Option<String> {
    let segment = url
        .path_segments()?
        .filter(|part| !part.is_empty())
        .next_back()?;
    let name = percent_decode(segment);
    if name.is_empty() { None } else { Some(name) }
}

fn sanitize(name: String) -> Option<String> {
    let cleaned: String = name
        .replace('/', "_")
        .replace('\\', "_")
        .chars()
        .filter(|character| {
            !character.is_control() && !matches!(character, ':' | '*' | '?' | '"' | '<' | '>' | '|')
        })
        .collect();
    let mut cleaned = cleaned.trim().trim_matches('.').trim().to_string();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        None
    } else {
        let stem = cleaned.split('.').next().unwrap_or_default().trim_end();
        let upper = stem.to_ascii_uppercase();
        let reserved = matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || (upper.len() == 4
                && (upper.starts_with("COM") || upper.starts_with("LPT"))
                && matches!(upper.as_bytes()[3], b'1'..=b'9'));
        if reserved {
            cleaned.insert(0, '_');
        }
        Some(cleaned)
    }
}

fn extension_for(content_type: Option<&str>) -> Option<&'static str> {
    let mime = content_type?
        .split(';')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    Some(match mime.as_str() {
        "application/pdf" => "pdf",
        "application/zip" => "zip",
        "application/msword" => "doc",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => "docx",
        "application/vnd.ms-excel" => "xls",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" => "xlsx",
        "application/vnd.ms-powerpoint" => "ppt",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation" => "pptx",
        "text/plain" => "txt",
        "video/mp4" => "mp4",
        _ => return None,
    })
}

fn extension_from_name(name: &str) -> Option<&str> {
    Path::new(name)
        .extension()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
}

fn material_filename(
    title: Option<&str>,
    disposition: Option<&str>,
    fallback_name: Option<&str>,
    content_type: Option<&str>,
) -> String {
    let disposition_name = disposition.and_then(filename_from_disposition);
    let extension = extension_for(content_type)
        .map(str::to_string)
        .or_else(|| {
            disposition_name
                .as_deref()
                .and_then(extension_from_name)
                .map(str::to_string)
        })
        .or_else(|| {
            fallback_name
                .and_then(extension_from_name)
                .map(str::to_string)
        });
    let mut name = [
        title
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string),
        disposition_name,
        fallback_name.map(str::to_string),
    ]
    .into_iter()
    .flatten()
    .find_map(sanitize)
    .unwrap_or_else(|| "material".to_string());

    if let Some(extension) = extension
        && (extension_from_name(&name).is_none()
            || (extension.eq_ignore_ascii_case("pdf")
                && !name.to_ascii_lowercase().ends_with(".pdf")))
    {
        name.push('.');
        name.push_str(&extension);
    }
    name
}

fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let candidate = dir.join(name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(name)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("material");
    let extension = Path::new(name).extension().and_then(|value| value.to_str());
    for index in 2..1000 {
        let next = match extension {
            Some(extension) => format!("{stem} ({index}).{extension}"),
            None => format!("{stem} ({index})"),
        };
        let path = dir.join(next);
        if !path.exists() {
            return path;
        }
    }
    dir.join(format!("{stem}-{}", chrono::Utc::now().timestamp_millis()))
}

fn friendly_error(error: &reqwest::Error) -> String {
    if error.is_connect() {
        "não foi possível conectar ao servidor de materiais. Verifique sua conexão ou abra o link no navegador.".to_string()
    } else if error.is_timeout() {
        "o servidor de materiais demorou para responder. Tente novamente ou abra o link no navegador.".to_string()
    } else {
        format!("baixar material: {error}")
    }
}

fn material_directory(base: PathBuf, discipline: Option<&str>) -> PathBuf {
    match discipline
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .and_then(|value| sanitize(value.to_string()))
    {
        Some(name) => base.join(name),
        None => base,
    }
}

#[cfg(target_os = "android")]
fn open_android_file(path: &Path, mime_type: Option<&str>) -> Result<(), String> {
    use jni::{
        JavaVM,
        objects::{JClass, JObject, JString, JValue},
    };

    let context = ndk_context::android_context();
    let vm = unsafe { JavaVM::from_raw(context.vm().cast()) }
        .map_err(|error| format!("iniciar JNI: {error}"))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|error| format!("acessar JNI: {error}"))?;
    let activity = unsafe { JObject::from_raw(context.context().cast()) };
    let class_loader = env
        .call_method(
            &activity,
            "getClassLoader",
            "()Ljava/lang/ClassLoader;",
            &[],
        )
        .and_then(|value| value.l())
        .map_err(|error| format!("localizar ClassLoader: {error}"))?;
    let class_name = env
        .new_string("app.pauta.FileBridge")
        .map_err(|error| format!("preparar FileBridge: {error}"))?;
    let class = env
        .call_method(
            &class_loader,
            "loadClass",
            "(Ljava/lang/String;)Ljava/lang/Class;",
            &[JValue::Object(&class_name)],
        )
        .and_then(|value| value.l())
        .map(JClass::from)
        .map_err(|error| format!("carregar FileBridge: {error}"))?;
    let path = env
        .new_string(path.to_string_lossy().to_string())
        .map_err(|error| format!("preparar caminho: {error}"))?;
    let mime_type = env
        .new_string(mime_type.unwrap_or("application/octet-stream"))
        .map_err(|error| format!("preparar tipo do arquivo: {error}"))?;

    let result = env
        .call_static_method(
            class,
            "openFile",
            "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
            &[
                JValue::Object(&activity),
                JValue::Object(&path),
                JValue::Object(&mime_type),
            ],
        )
        .map_err(|error| format!("abrir arquivo: {error}"))?;
    let result = result
        .l()
        .map_err(|error| format!("ler resultado ao abrir arquivo: {error}"))?;
    let result = JString::from(result);
    let message: String = env
        .get_string(&result)
        .map_err(|error| format!("ler mensagem ao abrir arquivo: {error}"))?
        .into();

    if message.is_empty() {
        Ok(())
    } else {
        Err(message)
    }
}

pub type MaterialBytes = (Vec<u8>, Option<String>, Option<String>, Option<String>);

pub(crate) async fn read_material(
    mut response: reqwest::Response,
    limit: Option<usize>,
) -> Result<Vec<u8>, String> {
    const TOO_LARGE: &str = "CHAT_MATERIAL_GRANDE: Os arquivos juntos são grandes demais para enviar à IA (limite de 14 MB no total).";
    let limit = limit.unwrap_or(usize::MAX);
    let size = response.content_length().unwrap_or_default();
    if size > limit as u64 {
        return Err(TOO_LARGE.to_string());
    }
    let mut bytes = Vec::with_capacity(size.min(1024 * 1024) as usize);
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| friendly_error(&error))?
    {
        if chunk.len() > limit - bytes.len() {
            return Err(TOO_LARGE.to_string());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

pub async fn fetch_material_bytes(
    state: &AppState,
    download_ref: Option<&str>,
    url: Option<&str>,
    limit: Option<usize>,
) -> Result<MaterialBytes, String> {
    let reference = download_ref
        .map(str::trim)
        .filter(|value| !value.is_empty());

    if let Some(reference) = reference {
        let _guard = crate::session::lock_siga_io().await;
        return crate::sections::download_siga_material(state, reference, limit).await;
    }

    let Some(url) = url.map(str::trim).filter(|value| !value.is_empty()) else {
        return Err("material sem link de download.".to_string());
    };
    let parsed =
        reqwest::Url::parse(url).map_err(|_| "endereço do material inválido".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("endereço do material inválido".to_string());
    }

    let response = state
        .client()
        .get(parsed)
        .send()
        .await
        .map_err(|error| friendly_error(&error))?;
    if !response.status().is_success() {
        return Err(format!(
            "baixar material: HTTP {}",
            response.status().as_u16()
        ));
    }

    let disposition = response
        .headers()
        .get(reqwest::header::CONTENT_DISPOSITION)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let fallback_name = filename_from_url(response.url());
    let bytes = read_material(response, limit).await?;
    Ok((bytes, content_type, disposition, fallback_name))
}

fn local_material_path(downloads: &Path, stored: &Path) -> Option<PathBuf> {
    let relative = stored.strip_prefix(downloads).ok()?;
    let suffix = relative.strip_prefix("Discens").ok();
    let migrated = suffix.map(|rest| downloads.join("Pauta").join(rest));
    for candidate in [Some(stored.to_owned()), migrated].into_iter().flatten() {
        for name in ["Pauta", "Discens"] {
            let root = downloads.join(name);
            if !candidate.starts_with(&root) || !candidate.is_file() {
                continue;
            }
            if candidate
                .canonicalize()
                .ok()?
                .starts_with(root.canonicalize().ok()?)
            {
                return Some(candidate);
            }
        }
    }
    None
}

fn cached_material(app: &AppHandle, stored: &str) -> Option<MaterialBytes> {
    let path = local_material_path(&app.path().download_dir().ok()?, Path::new(stored))?;
    let name = path.file_name()?.to_str()?.to_owned();
    Some((std::fs::read(path).ok()?, None, None, Some(name)))
}

#[tauri::command]
pub async fn open_cached_material(
    app: AppHandle,
    stored: String,
) -> Result<Option<String>, String> {
    let downloads = app
        .path()
        .download_dir()
        .map_err(|error| format!("pasta de downloads indisponível: {error}"))?;
    let Some(path) = local_material_path(&downloads, Path::new(&stored)) else {
        return Ok(None);
    };
    #[cfg(desktop)]
    tauri_plugin_opener::open_path(&path, None::<&str>)
        .map_err(|error| format!("não foi possível abrir a cópia local: {error}"))?;
    #[cfg(target_os = "android")]
    open_android_file(&path, None)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

fn material_type<'a>(
    bytes: &[u8],
    mime: Option<&'a str>,
    pdf: bool,
) -> Result<Option<&'a str>, String> {
    if bytes.starts_with(b"%PDF-") {
        return Ok(Some("application/pdf"));
    }
    if pdf || extension_for(mime) == Some("pdf") {
        return Err(
            "O arquivo recebido não é um PDF válido. Atualize os dados e tente novamente.".into(),
        );
    }
    Ok(mime)
}

#[tauri::command]
pub async fn save_material_as(
    app: AppHandle,
    state: State<'_, AppState>,
    download_ref: Option<String>,
    url: Option<String>,
    title: Option<String>,
    stored: Option<String>,
    pdf: bool,
) -> Result<(), String> {
    let cached = stored
        .as_deref()
        .and_then(|path| cached_material(&app, path));
    let (bytes, mime, disposition, fallback) = match cached {
        Some(file) => file,
        None => fetch_material_bytes(&state, download_ref.as_deref(), url.as_deref(), None).await?,
    };
    let content_type = material_type(&bytes, mime.as_deref(), pdf)?;
    let name = material_filename(
        title.as_deref(),
        disposition.as_deref(),
        fallback.as_deref(),
        content_type,
    );
    let mut dialog = app.dialog().file().set_title("Salvar como");
    if content_type == Some("application/pdf") {
        dialog = dialog.add_filter("PDF", &["pdf"]);
    }
    let Some(destination) = dialog.set_file_name(name).blocking_save_file() else {
        return Ok(());
    };
    let mut options = OpenOptions::new();
    options.read(false).write(true).create(true).truncate(true);
    app.fs()
        .open(destination, options)
        .and_then(|mut file| file.write_all(&bytes))
        .map_err(|error| format!("salvar material: {error}"))
}

#[tauri::command]
pub async fn download_material(
    app: AppHandle,
    state: State<'_, AppState>,
    download_ref: Option<String>,
    url: Option<String>,
    discipline: Option<String>,
    title: Option<String>,
    abrir: Option<bool>,
    pdf: Option<bool>,
) -> Result<String, String> {
    let (bytes, content_type, disposition, fallback_name) =
        fetch_material_bytes(&state, download_ref.as_deref(), url.as_deref(), None).await?;

    let content_type = material_type(&bytes, content_type.as_deref(), pdf.unwrap_or(false))?;
    let name = material_filename(
        title.as_deref(),
        disposition.as_deref(),
        fallback_name.as_deref(),
        content_type,
    );

    let downloads = app
        .path()
        .download_dir()
        .map_err(|error| format!("pasta de downloads indisponível: {error}"))?;
    let base = downloads.join("Pauta");
    let dir = material_directory(base, discipline.as_deref());
    std::fs::create_dir_all(&dir).map_err(|error| format!("criar pasta de downloads: {error}"))?;
    let path = unique_path(&dir, &name);
    std::fs::write(&path, &bytes).map_err(|error| format!("salvar material: {error}"))?;

    if abrir == Some(false) {
        return Ok(path.to_string_lossy().to_string());
    }

    #[cfg(desktop)]
    tauri_plugin_opener::open_path(&path, None::<&str>).map_err(|error| {
        format!(
            "material salvo em {} mas não foi possível abrir: {error}",
            path.display()
        )
    })?;

    #[cfg(target_os = "android")]
    open_android_file(&path, content_type).map_err(|error| {
        format!(
            "material salvo em {} mas não foi possível abrir: {error}",
            path.display()
        )
    })?;

    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn open_material_link(app: AppHandle, url: String) -> Result<(), String> {
    let parsed =
        reqwest::Url::parse(&url).map_err(|_| "endereço do material inválido".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("endereço do material inválido".to_string());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|error| format!("abrir link no navegador: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encontra_copia_local_antes_e_depois_da_migracao() {
        let dir = std::env::temp_dir().join(format!("pauta-material-{}", std::process::id()));
        let antigo = dir.join("Discens").join("A").join("aula.pdf");
        let novo = dir.join("Pauta").join("A").join("aula.pdf");
        std::fs::create_dir(&dir).unwrap();
        std::fs::create_dir_all(antigo.parent().unwrap()).unwrap();
        std::fs::write(&antigo, b"%PDF-").unwrap();
        assert_eq!(local_material_path(&dir, &antigo), Some(antigo.clone()));
        std::fs::rename(dir.join("Discens"), dir.join("Pauta")).unwrap();
        assert_eq!(local_material_path(&dir, &antigo), Some(novo.clone()));
        assert_eq!(local_material_path(&dir, &novo), Some(novo));
        assert_eq!(local_material_path(&dir, &dir.join("ausente.pdf")), None);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn pdf_uses_original_format_even_with_dotted_title() {
        let mime = material_type(b"%PDF-1.7", Some("application/octet-stream"), true).unwrap();
        assert_eq!(
            material_filename(Some("Aula 1.2"), None, None, mime),
            "Aula 1.2.pdf"
        );
        assert!(material_type(b"<html>", Some("text/html"), true).is_err());
        assert_eq!(
            material_type(b"abc", Some("text/plain"), false).unwrap(),
            Some("text/plain")
        );
    }

    #[test]
    fn prefers_card_title_and_adds_extension() {
        assert_eq!(
            material_filename(
                Some("Aula 1 - Introdução"),
                Some("attachment; filename=\"aleatorio.pdf\""),
                Some("aleatorio.pdf"),
                Some("application/pdf"),
            ),
            "Aula 1 - Introdução.pdf"
        );
    }

    #[test]
    fn keeps_extension_from_card_title() {
        assert_eq!(
            material_filename(
                Some("Resumo.PDF"),
                Some("attachment; filename=\"aleatorio.pdf\""),
                Some("aleatorio.pdf"),
                Some("application/pdf"),
            ),
            "Resumo.PDF"
        );
    }

    #[test]
    fn sanitizes_card_title_and_falls_back_to_server_name() {
        assert_eq!(
            material_filename(
                Some("Aula: 1/2"),
                None,
                Some("aleatorio.pdf"),
                Some("application/pdf"),
            ),
            "Aula 1_2.pdf"
        );
        assert_eq!(
            material_filename(
                None,
                Some("attachment; filename=\"aleatorio.pdf\""),
                Some("outro.pdf"),
                Some("application/pdf"),
            ),
            "aleatorio.pdf"
        );
    }

    #[test]
    fn uses_discipline_as_subdirectory() {
        let base = PathBuf::from("/tmp/Discens");
        assert_eq!(
            material_directory(base.clone(), Some("Princípios de Ciência de Dados")),
            base.join("Princípios de Ciência de Dados")
        );
        assert_eq!(material_directory(base.clone(), Some("  ")), base);
        assert_eq!(
            material_directory(base.clone(), Some("A/B")),
            base.join("A_B")
        );
    }

    #[test]
    fn avoids_windows_reserved_names() {
        assert_eq!(sanitize("CON.pdf".to_string()).as_deref(), Some("_CON.pdf"));
        assert_eq!(sanitize("lpt1".to_string()).as_deref(), Some("_lpt1"));
        assert_eq!(
            sanitize("COM10.pdf".to_string()).as_deref(),
            Some("COM10.pdf")
        );
    }
}
