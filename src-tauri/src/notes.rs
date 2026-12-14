use chrono::{SecondsFormat, Utc};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

pub const NOTAS_DB: &str = "notas.db";
const NOTES_SCHEMA_VERSION: i64 = 3;
const MAX_PROFUNDIDADE: usize = 8;
const MAX_NOME_PASTA: usize = 80;

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS notas (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    conteudo TEXT NOT NULL,
    disciplina_codigo TEXT,
    disciplina_nome TEXT,
    aula_chave TEXT,
    lousa_id TEXT,
    criada_em TEXT NOT NULL,
    atualizada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notas_atualizada ON notas(atualizada_em);
CREATE VIRTUAL TABLE IF NOT EXISTS notas_fts USING fts5(
    titulo,
    conteudo,
    content='notas',
    content_rowid='rowid',
    tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS notas_ai AFTER INSERT ON notas BEGIN
    INSERT INTO notas_fts(rowid, titulo, conteudo) VALUES (new.rowid, new.titulo, new.conteudo);
END;
CREATE TRIGGER IF NOT EXISTS notas_ad AFTER DELETE ON notas BEGIN
    INSERT INTO notas_fts(notas_fts, rowid, titulo, conteudo) VALUES ('delete', old.rowid, old.titulo, old.conteudo);
END;
CREATE TRIGGER IF NOT EXISTS notas_au AFTER UPDATE ON notas BEGIN
    INSERT INTO notas_fts(notas_fts, rowid, titulo, conteudo) VALUES ('delete', old.rowid, old.titulo, old.conteudo);
    INSERT INTO notas_fts(rowid, titulo, conteudo) VALUES (new.rowid, new.titulo, new.conteudo);
END;
CREATE TABLE IF NOT EXISTS foto_lousa (
    id TEXT PRIMARY KEY,
    nota_id TEXT,
    status TEXT NOT NULL,
    caminho_original TEXT,
    caminho_limpa TEXT,
    caminho_preview TEXT,
    hash_imagem TEXT NOT NULL,
    capturada_em TEXT NOT NULL,
    disciplina_codigo TEXT,
    disciplina_nome TEXT,
    aula_chave TEXT,
    resultado_json TEXT,
    markdown TEXT,
    erro TEXT,
    tentativas INTEGER NOT NULL DEFAULT 0,
    proxima_tentativa TEXT,
    criada_em TEXT NOT NULL,
    atualizada_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lousa_status ON foto_lousa(status);
CREATE TABLE IF NOT EXISTS notas_config (
    chave TEXT PRIMARY KEY,
    valor TEXT
);
CREATE TABLE IF NOT EXISTS pastas_notas (
    id TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    pai_id TEXT,
    criada_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notas_pasta (
    nota_id TEXT PRIMARY KEY,
    pasta_id TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notas_pasta_pasta ON notas_pasta(pasta_id);
CREATE TRIGGER IF NOT EXISTS notas_pasta_ad AFTER DELETE ON notas BEGIN
    DELETE FROM notas_pasta WHERE nota_id = old.id;
END;
"#;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Nota {
    pub id: String,
    pub titulo: String,
    pub conteudo: String,
    pub disciplina_codigo: Option<String>,
    pub disciplina_nome: Option<String>,
    pub aula_chave: Option<String>,
    pub lousa_id: Option<String>,
    pub criada_em: String,
    pub atualizada_em: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotaResumo {
    pub id: String,
    pub titulo: String,
    pub trecho: String,
    pub disciplina_codigo: Option<String>,
    pub disciplina_nome: Option<String>,
    pub lousa_id: Option<String>,
    pub criada_em: String,
    pub atualizada_em: String,
}

#[derive(Clone, Debug, Default)]
pub struct NotaMeta {
    pub disciplina_codigo: Option<String>,
    pub disciplina_nome: Option<String>,
    pub aula_chave: Option<String>,
    pub lousa_id: Option<String>,
    pub pasta_id: Option<String>,
}

pub const CATEGORIA_IA_NOME: &str = "Geradas pela IA";

pub fn meta_da_ia(app: &AppHandle) -> Result<NotaMeta, String> {
    let pasta = garantir_pasta_db(&connect(app)?, CATEGORIA_IA_NOME, None)?;
    Ok(NotaMeta {
        pasta_id: Some(pasta.id),
        ..NotaMeta::default()
    })
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Pasta {
    pub id: String,
    pub nome: String,
    pub pai_id: Option<String>,
    pub criada_em: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Posicao {
    pub nota_id: String,
    pub pasta_id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Estrutura {
    pub pastas: Vec<Pasta>,
    pub posicoes: Vec<Posicao>,
}

fn chave_do_nome(nome: &str) -> String {
    nome.chars()
        .map(crate::chat_guard::dobrar_char)
        .collect::<String>()
        .trim()
        .to_string()
}

fn nome_de_pasta_valido(nome: &str) -> Result<String, String> {
    let limpo: String = nome
        .chars()
        .map(|c| if c.is_control() || c == '/' { ' ' } else { c })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if limpo.is_empty() {
        return Err("PASTA_NOME_VAZIO: Dê um nome para a pasta.".to_string());
    }
    Ok(limpo.chars().take(MAX_NOME_PASTA).collect())
}

fn todas_as_pastas(connection: &Connection) -> Result<Vec<Pasta>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, nome, pai_id, criada_em FROM pastas_notas ORDER BY nome COLLATE NOCASE",
        )
        .map_err(|error| format!("preparar pastas: {error}"))?;
    let linhas = statement
        .query_map([], |row| {
            Ok(Pasta {
                id: row.get(0)?,
                nome: row.get(1)?,
                pai_id: row.get(2)?,
                criada_em: row.get(3)?,
            })
        })
        .map_err(|error| format!("listar pastas: {error}"))?;
    linhas
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("ler pastas: {error}"))
}

fn profundidade(pastas: &[Pasta], id: Option<&str>) -> usize {
    let mut nivel = 0;
    let mut atual = id.map(str::to_string);
    while let Some(codigo) = atual {
        nivel += 1;
        if nivel > MAX_PROFUNDIDADE + 2 {
            break;
        }
        atual = pastas
            .iter()
            .find(|pasta| pasta.id == codigo)
            .and_then(|pasta| pasta.pai_id.clone());
    }
    nivel
}

fn altura(pastas: &[Pasta], id: &str) -> usize {
    1 + pastas
        .iter()
        .filter(|pasta| pasta.pai_id.as_deref() == Some(id))
        .map(|pasta| altura(pastas, &pasta.id))
        .max()
        .unwrap_or(0)
}

fn descendentes(pastas: &[Pasta], id: &str) -> Vec<String> {
    let mut achados = vec![id.to_string()];
    let mut indice = 0;
    while indice < achados.len() {
        let atual = achados[indice].clone();
        for pasta in pastas {
            if pasta.pai_id.as_deref() == Some(atual.as_str()) && !achados.contains(&pasta.id) {
                achados.push(pasta.id.clone());
            }
        }
        indice += 1;
    }
    achados
}

fn existe_irma(pastas: &[Pasta], nome: &str, pai: Option<&str>, ignorar: Option<&str>) -> bool {
    let chave = chave_do_nome(nome);
    pastas.iter().any(|pasta| {
        pasta.pai_id.as_deref() == pai
            && Some(pasta.id.as_str()) != ignorar
            && chave_do_nome(&pasta.nome) == chave
    })
}

pub fn criar_pasta_db(
    connection: &Connection,
    nome: &str,
    pai: Option<&str>,
) -> Result<Pasta, String> {
    let nome = nome_de_pasta_valido(nome)?;
    let pastas = todas_as_pastas(connection)?;
    if let Some(pai) = pai
        && !pastas.iter().any(|pasta| pasta.id == pai)
    {
        return Err("PASTA_NAO_ENCONTRADA: a pasta de destino não existe mais.".to_string());
    }
    if profundidade(&pastas, pai) + 1 > MAX_PROFUNDIDADE {
        return Err(format!(
            "PASTA_MUITO_FUNDA: Use no máximo {MAX_PROFUNDIDADE} níveis de pastas."
        ));
    }
    if existe_irma(&pastas, &nome, pai, None) {
        return Err("PASTA_DUPLICADA: Já existe uma pasta com esse nome aqui.".to_string());
    }
    let pasta = Pasta {
        id: new_id()?,
        nome,
        pai_id: pai.map(str::to_string),
        criada_em: now_iso(),
    };
    connection
        .execute(
            "INSERT INTO pastas_notas (id, nome, pai_id, criada_em) VALUES (?1, ?2, ?3, ?4)",
            params![pasta.id, pasta.nome, pasta.pai_id, pasta.criada_em],
        )
        .map_err(|error| format!("criar pasta: {error}"))?;
    Ok(pasta)
}

pub fn garantir_pasta_db(
    connection: &Connection,
    nome: &str,
    pai: Option<&str>,
) -> Result<Pasta, String> {
    let nome = nome_de_pasta_valido(nome)?;
    let pastas = todas_as_pastas(connection)?;
    let chave = chave_do_nome(&nome);
    if let Some(existente) = pastas
        .iter()
        .find(|pasta| pasta.pai_id.as_deref() == pai && chave_do_nome(&pasta.nome) == chave)
    {
        return Ok(existente.clone());
    }
    criar_pasta_db(connection, &nome, pai)
}

pub fn renomear_pasta_db(connection: &Connection, id: &str, nome: &str) -> Result<Pasta, String> {
    let nome = nome_de_pasta_valido(nome)?;
    let pastas = todas_as_pastas(connection)?;
    let atual = pastas
        .iter()
        .find(|pasta| pasta.id == id)
        .ok_or_else(|| "PASTA_NAO_ENCONTRADA: essa pasta não existe mais.".to_string())?;
    if existe_irma(&pastas, &nome, atual.pai_id.as_deref(), Some(id)) {
        return Err("PASTA_DUPLICADA: Já existe uma pasta com esse nome aqui.".to_string());
    }
    connection
        .execute(
            "UPDATE pastas_notas SET nome = ?2 WHERE id = ?1",
            params![id, nome],
        )
        .map_err(|error| format!("renomear pasta: {error}"))?;
    Ok(Pasta {
        nome,
        ..atual.clone()
    })
}

pub fn mover_pasta_db(
    connection: &Connection,
    id: &str,
    novo_pai: Option<&str>,
) -> Result<Pasta, String> {
    let pastas = todas_as_pastas(connection)?;
    let atual = pastas
        .iter()
        .find(|pasta| pasta.id == id)
        .ok_or_else(|| "PASTA_NAO_ENCONTRADA: essa pasta não existe mais.".to_string())?;
    if let Some(destino) = novo_pai {
        if !pastas.iter().any(|pasta| pasta.id == destino) {
            return Err("PASTA_NAO_ENCONTRADA: a pasta de destino não existe mais.".to_string());
        }
        if descendentes(&pastas, id)
            .iter()
            .any(|pasta| pasta == destino)
        {
            return Err(
                "PASTA_CICLO: Não dá para mover uma pasta para dentro dela mesma.".to_string(),
            );
        }
    }
    if atual.pai_id.as_deref() == novo_pai {
        return Ok(atual.clone());
    }
    if profundidade(&pastas, novo_pai) + altura(&pastas, id) > MAX_PROFUNDIDADE {
        return Err(format!(
            "PASTA_MUITO_FUNDA: Use no máximo {MAX_PROFUNDIDADE} níveis de pastas."
        ));
    }
    if existe_irma(&pastas, &atual.nome, novo_pai, Some(id)) {
        return Err("PASTA_DUPLICADA: Já existe uma pasta com esse nome no destino.".to_string());
    }
    connection
        .execute(
            "UPDATE pastas_notas SET pai_id = ?2 WHERE id = ?1",
            params![id, novo_pai],
        )
        .map_err(|error| format!("mover pasta: {error}"))?;
    Ok(Pasta {
        pai_id: novo_pai.map(str::to_string),
        ..atual.clone()
    })
}

pub fn mover_nota_db(
    connection: &Connection,
    nota_id: &str,
    pasta: Option<&str>,
) -> Result<(), String> {
    let existe: Option<String> = connection
        .query_row("SELECT id FROM notas WHERE id = ?1", [nota_id], |row| {
            row.get(0)
        })
        .optional()
        .map_err(|error| format!("ler nota: {error}"))?;
    if existe.is_none() {
        return Err("NOTA_NAO_ENCONTRADA: esta anotação não existe mais.".to_string());
    }
    match pasta {
        Some(destino) => {
            let achada: Option<String> = connection
                .query_row(
                    "SELECT id FROM pastas_notas WHERE id = ?1",
                    [destino],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|error| format!("ler pasta: {error}"))?;
            if achada.is_none() {
                return Err("PASTA_NAO_ENCONTRADA: a pasta de destino não existe mais.".to_string());
            }
            connection
                .execute(
                    "INSERT INTO notas_pasta (nota_id, pasta_id) VALUES (?1, ?2)
                     ON CONFLICT(nota_id) DO UPDATE SET pasta_id = excluded.pasta_id",
                    params![nota_id, destino],
                )
                .map_err(|error| format!("mover nota: {error}"))?;
        }
        None => {
            connection
                .execute("DELETE FROM notas_pasta WHERE nota_id = ?1", [nota_id])
                .map_err(|error| format!("mover nota: {error}"))?;
        }
    }
    Ok(())
}

pub fn apagar_pasta_db(
    connection: &Connection,
    id: &str,
    apagar_conteudo: bool,
) -> Result<(), String> {
    let pastas = todas_as_pastas(connection)?;
    let atual = pastas
        .iter()
        .find(|pasta| pasta.id == id)
        .ok_or_else(|| "PASTA_NAO_ENCONTRADA: essa pasta não existe mais.".to_string())?
        .clone();
    if apagar_conteudo {
        let alvos = descendentes(&pastas, id);
        let mut notas: Vec<String> = Vec::new();
        for pasta in &alvos {
            let mut statement = connection
                .prepare("SELECT nota_id FROM notas_pasta WHERE pasta_id = ?1")
                .map_err(|error| format!("preparar notas da pasta: {error}"))?;
            let linhas = statement
                .query_map([pasta], |row| row.get::<_, String>(0))
                .map_err(|error| format!("listar notas da pasta: {error}"))?;
            notas.extend(linhas.flatten());
        }
        delete_lousa_for_notes(connection, &notas)?;
        for nota in &notas {
            connection
                .execute("DELETE FROM notas WHERE id = ?1", [nota])
                .map_err(|error| format!("apagar nota: {error}"))?;
        }
        for pasta in &alvos {
            connection
                .execute("DELETE FROM pastas_notas WHERE id = ?1", [pasta])
                .map_err(|error| format!("apagar pasta: {error}"))?;
        }
        return Ok(());
    }
    connection
        .execute(
            "UPDATE pastas_notas SET pai_id = ?2 WHERE pai_id = ?1",
            params![id, atual.pai_id],
        )
        .map_err(|error| format!("subir pastas: {error}"))?;
    match atual.pai_id.as_deref() {
        Some(pai) => connection.execute(
            "UPDATE notas_pasta SET pasta_id = ?2 WHERE pasta_id = ?1",
            params![id, pai],
        ),
        None => connection.execute("DELETE FROM notas_pasta WHERE pasta_id = ?1", [id]),
    }
    .map_err(|error| format!("subir anotações: {error}"))?;
    connection
        .execute("DELETE FROM pastas_notas WHERE id = ?1", [id])
        .map_err(|error| format!("apagar pasta: {error}"))?;
    Ok(())
}

pub fn estrutura_db(connection: &Connection) -> Result<Estrutura, String> {
    let pastas = todas_as_pastas(connection)?;
    let mut statement = connection
        .prepare(
            "SELECT np.nota_id, np.pasta_id FROM notas_pasta np JOIN notas n ON n.id = np.nota_id",
        )
        .map_err(|error| format!("preparar posições: {error}"))?;
    let linhas = statement
        .query_map([], |row| {
            Ok(Posicao {
                nota_id: row.get(0)?,
                pasta_id: row.get(1)?,
            })
        })
        .map_err(|error| format!("listar posições: {error}"))?;
    let posicoes = linhas
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("ler posições: {error}"))?;
    Ok(Estrutura { pastas, posicoes })
}

pub fn caminho_da_pasta(pastas: &[Pasta], id: &str) -> String {
    let mut partes: Vec<String> = Vec::new();
    let mut atual = Some(id.to_string());
    while let Some(codigo) = atual {
        let Some(pasta) = pastas.iter().find(|pasta| pasta.id == codigo) else {
            break;
        };
        partes.push(pasta.nome.clone());
        if partes.len() > MAX_PROFUNDIDADE + 2 {
            break;
        }
        atual = pasta.pai_id.clone();
    }
    partes.reverse();
    partes.join(" / ")
}

pub fn pastas_das_notas(
    app: &AppHandle,
) -> Result<(std::collections::HashMap<String, String>, Vec<Pasta>), String> {
    let connection = connect(app)?;
    let estrutura = estrutura_db(&connection)?;
    let mapa = estrutura
        .posicoes
        .into_iter()
        .map(|posicao| (posicao.nota_id, posicao.pasta_id))
        .collect();
    Ok((mapa, estrutura.pastas))
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn app_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|error| format!("diretorio de dados: {error}"))
}

pub fn notas_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_dir(app)?.join(NOTAS_DB))
}

pub fn notas_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app_dir(app)?.join("notas");
    fs::create_dir_all(&dir).map_err(|error| format!("criar pasta de notas: {error}"))?;
    Ok(dir)
}

pub fn lousa_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app_dir(app)?.join("lousa");
    fs::create_dir_all(&dir).map_err(|error| format!("criar pasta da lousa: {error}"))?;
    Ok(dir)
}

pub fn connect(app: &AppHandle) -> Result<Connection, String> {
    connect_at(&notas_path(app)?)
}

pub fn connect_at(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("criar pasta do banco: {error}"))?;
    }
    let connection =
        Connection::open(path).map_err(|error| format!("abrir banco de notas: {error}"))?;
    let _ = connection.execute_batch("PRAGMA journal_mode=WAL;");
    let _ = connection.busy_timeout(std::time::Duration::from_secs(5));
    migrate(&connection)?;
    Ok(connection)
}

fn migrate(connection: &Connection) -> Result<(), String> {
    let version: i64 = connection
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|error| format!("ler versao do banco: {error}"))?;
    if version < NOTES_SCHEMA_VERSION {
        connection
            .execute_batch(SCHEMA)
            .map_err(|error| format!("preparar banco de notas: {error}"))?;
        if version < 2 {
            connection
                .execute_batch("DROP INDEX IF EXISTS idx_lousa_hash;")
                .map_err(|error| format!("liberar lousas repetidas: {error}"))?;
        }
        connection
            .execute_batch(&format!("PRAGMA user_version = {NOTES_SCHEMA_VERSION};"))
            .map_err(|error| format!("atualizar versao do banco: {error}"))?;
        connection
            .execute_batch("INSERT INTO notas_fts(notas_fts) VALUES('rebuild');")
            .map_err(|error| format!("indexar notas: {error}"))?;
    }
    Ok(())
}

pub fn new_id() -> Result<String, String> {
    let mut buffer = [0u8; 8];
    getrandom::fill(&mut buffer).map_err(|error| format!("Gerar identificador: {error}"))?;
    Ok(hex::encode(buffer))
}

pub fn title_from(content: &str, fallback: &str) -> String {
    for line in content.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("# ") {
            let title = rest.trim();
            if !title.is_empty() {
                return title.to_string();
            }
        }
    }
    for line in content.lines() {
        let trimmed = line.trim();
        if !trimmed.is_empty() && !trimmed.starts_with("```") {
            let clean = trimmed.trim_start_matches(['#', '>', '-', '*', ' ']);
            let clean = if clean.is_empty() { trimmed } else { clean };
            return truncate(clean, 80);
        }
    }
    fallback.to_string()
}

fn truncate(value: &str, limit: usize) -> String {
    let trimmed = value.trim();
    if trimmed.chars().count() <= limit {
        return trimmed.to_string();
    }
    let mut out: String = trimmed.chars().take(limit).collect();
    out.push('…');
    out
}

pub fn excerpt(content: &str) -> String {
    let mut text = String::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with("```") {
            continue;
        }
        if !text.is_empty() {
            text.push(' ');
        }
        text.push_str(trimmed.trim_start_matches(['>', '-', '*', ' ']));
        if text.chars().count() > 160 {
            break;
        }
    }
    truncate(&text, 160)
}

fn row_to_note(row: &rusqlite::Row<'_>) -> rusqlite::Result<Nota> {
    Ok(Nota {
        id: row.get(0)?,
        titulo: row.get(1)?,
        conteudo: row.get(2)?,
        disciplina_codigo: row.get(3)?,
        disciplina_nome: row.get(4)?,
        aula_chave: row.get(5)?,
        lousa_id: row.get(6)?,
        criada_em: row.get(7)?,
        atualizada_em: row.get(8)?,
    })
}

fn row_to_resumo(row: &rusqlite::Row<'_>) -> rusqlite::Result<NotaResumo> {
    let conteudo: String = row.get(2)?;
    Ok(NotaResumo {
        id: row.get(0)?,
        titulo: row.get(1)?,
        trecho: excerpt(&conteudo),
        disciplina_codigo: row.get(3)?,
        disciplina_nome: row.get(4)?,
        lousa_id: row.get(5)?,
        criada_em: row.get(6)?,
        atualizada_em: row.get(7)?,
    })
}

pub fn listar(app: &AppHandle) -> Result<Vec<NotaResumo>, String> {
    let connection = connect(app)?;
    let mut statement = connection
        .prepare(
            "SELECT id, titulo, conteudo, disciplina_codigo, disciplina_nome, lousa_id, criada_em, atualizada_em
             FROM notas ORDER BY atualizada_em DESC LIMIT 500",
        )
        .map_err(|error| format!("preparar notas: {error}"))?;
    let rows = statement
        .query_map([], row_to_resumo)
        .map_err(|error| format!("listar notas: {error}"))?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|error| format!("ler notas: {error}"))
}

pub fn fts_query(term: &str) -> Option<String> {
    let mut tokens: Vec<String> = Vec::new();
    for raw in term.split_whitespace() {
        let token: String = raw
            .chars()
            .filter(|c| c.is_alphanumeric() || *c == '_')
            .collect();
        if token.is_empty() {
            continue;
        }
        tokens.push(format!("\"{}\"*", token.replace('"', "")));
        if tokens.len() >= 8 {
            break;
        }
    }
    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" AND "))
    }
}

pub fn buscar(app: &AppHandle, term: &str) -> Result<Vec<NotaResumo>, String> {
    let Some(query) = fts_query(term) else {
        return listar(app);
    };
    let connection = connect(app)?;
    let mut statement = connection
        .prepare(
            "SELECT n.id, n.titulo, n.conteudo, n.disciplina_codigo, n.disciplina_nome, n.lousa_id, n.criada_em, n.atualizada_em
             FROM notas_fts JOIN notas n ON n.rowid = notas_fts.rowid
             WHERE notas_fts MATCH ?1 ORDER BY n.atualizada_em DESC LIMIT 200",
        )
        .map_err(|error| format!("preparar busca: {error}"))?;
    let rows = statement
        .query_map([&query], row_to_resumo)
        .map_err(|error| format!("buscar notas: {error}"))?;
    let found = rows.collect::<Result<Vec<_>, _>>();
    match found {
        Ok(list) => Ok(list),
        Err(_) => {
            let like = format!("%{}%", term.trim());
            let mut statement = connection
                .prepare(
                    "SELECT id, titulo, conteudo, disciplina_codigo, disciplina_nome, lousa_id, criada_em, atualizada_em
                     FROM notas WHERE titulo LIKE ?1 OR conteudo LIKE ?1 ORDER BY atualizada_em DESC LIMIT 200",
                )
                .map_err(|error| format!("preparar busca: {error}"))?;
            let rows = statement
                .query_map([&like], row_to_resumo)
                .map_err(|error| format!("buscar notas: {error}"))?;
            rows.collect::<Result<Vec<_>, _>>()
                .map_err(|error| format!("ler busca: {error}"))
        }
    }
}

pub fn ler(app: &AppHandle, id: &str) -> Result<Nota, String> {
    let connection = connect(app)?;
    connection
        .query_row(
            "SELECT id, titulo, conteudo, disciplina_codigo, disciplina_nome, aula_chave, lousa_id, criada_em, atualizada_em
             FROM notas WHERE id = ?1",
            [id],
            row_to_note,
        )
        .optional()
        .map_err(|error| format!("ler nota: {error}"))?
        .ok_or_else(|| "NOTA_NAO_ENCONTRADA: esta anotação não existe mais.".to_string())
}

pub fn criar(
    app: &AppHandle,
    titulo: Option<String>,
    conteudo: Option<String>,
    meta: NotaMeta,
) -> Result<Nota, String> {
    let conteudo = conteudo.unwrap_or_default();
    let titulo = titulo
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| title_from(&conteudo, "Nova anotação"));
    let id = new_id()?;
    let now = now_iso();
    let connection = connect(app)?;
    connection
        .execute(
            "INSERT INTO notas (id, titulo, conteudo, disciplina_codigo, disciplina_nome, aula_chave, lousa_id, criada_em, atualizada_em)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
            params![
                id,
                titulo,
                conteudo,
                meta.disciplina_codigo,
                meta.disciplina_nome,
                meta.aula_chave,
                meta.lousa_id,
                now
            ],
        )
        .map_err(|error| format!("criar nota: {error}"))?;
    if let Some(pasta) = meta.pasta_id.as_deref() {
        let _ = mover_nota_db(&connection, &id, Some(pasta));
    }
    ler(app, &id)
}

pub fn salvar(
    app: &AppHandle,
    id: &str,
    titulo: &str,
    conteudo: &str,
    esperado_atualizada_em: Option<&str>,
) -> Result<Nota, String> {
    let connection = connect(app)?;
    let atual: Option<String> = connection
        .query_row(
            "SELECT atualizada_em FROM notas WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| format!("ler nota: {error}"))?;
    let atual =
        atual.ok_or_else(|| "NOTA_NAO_ENCONTRADA: esta anotação não existe mais.".to_string())?;
    if let Some(esperado) = esperado_atualizada_em {
        if !esperado.is_empty() && esperado != atual {
            return Err(
                "NOTA_CONFLITO: a anotação foi alterada em outro lugar. Recarregue antes de salvar."
                    .to_string(),
            );
        }
    }
    let titulo = titulo.trim();
    let titulo = if titulo.is_empty() {
        title_from(conteudo, "Nova anotação")
    } else {
        titulo.to_string()
    };
    let now = now_iso();
    connection
        .execute(
            "UPDATE notas SET titulo = ?2, conteudo = ?3, atualizada_em = ?4 WHERE id = ?1",
            params![id, titulo, conteudo, now],
        )
        .map_err(|error| format!("salvar nota: {error}"))?;
    ler(app, id)
}

fn delete_lousa_for_notes(connection: &Connection, note_ids: &[String]) -> Result<(), String> {
    if note_ids.is_empty() {
        return Ok(());
    }
    let mut statement = connection
        .prepare(
            "SELECT caminho_original, caminho_limpa, caminho_preview FROM foto_lousa WHERE nota_id = ?1",
        )
        .map_err(|error| format!("preparar fotos: {error}"))?;
    for id in note_ids {
        let rows = statement
            .query_map([id], |row| {
                Ok((
                    row.get::<_, Option<String>>(0)?,
                    row.get::<_, Option<String>>(1)?,
                    row.get::<_, Option<String>>(2)?,
                ))
            })
            .map_err(|error| format!("listar fotos: {error}"))?;
        for row in rows.flatten() {
            for path in [row.0, row.1, row.2].into_iter().flatten() {
                let _ = fs::remove_file(path);
            }
        }
    }
    connection
        .execute(
            "DELETE FROM foto_lousa WHERE nota_id IN (SELECT value FROM json_each(?1))",
            [serde_json::to_string(note_ids).map_err(|error| error.to_string())?],
        )
        .map_err(|error| format!("apagar fotos da lousa: {error}"))?;
    Ok(())
}

pub fn apagar(app: &AppHandle, id: &str) -> Result<(), String> {
    let connection = connect(app)?;
    delete_lousa_for_notes(&connection, &[id.to_string()])?;
    connection
        .execute("DELETE FROM notas WHERE id = ?1", [id])
        .map_err(|error| format!("apagar nota: {error}"))?;
    Ok(())
}

fn delete_all_lousa(connection: &Connection) -> Result<(), String> {
    let mut statement = connection
        .prepare("SELECT caminho_original, caminho_limpa, caminho_preview FROM foto_lousa")
        .map_err(|error| format!("preparar fotos: {error}"))?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, Option<String>>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
            ))
        })
        .map_err(|error| format!("listar fotos: {error}"))?;
    for row in rows.flatten() {
        for path in [row.0, row.1, row.2].into_iter().flatten() {
            let _ = fs::remove_file(path);
        }
    }
    drop(statement);
    connection
        .execute("DELETE FROM foto_lousa", [])
        .map_err(|error| format!("apagar fotos da lousa: {error}"))?;
    Ok(())
}

pub fn apagar_todas(app: &AppHandle) -> Result<(), String> {
    let connection = connect(app)?;
    delete_all_lousa(&connection)?;
    connection
        .execute("DELETE FROM notas", [])
        .map_err(|error| format!("apagar notas: {error}"))?;
    connection
        .execute_batch("DELETE FROM notas_pasta; DELETE FROM pastas_notas;")
        .map_err(|error| format!("apagar pastas: {error}"))?;
    Ok(())
}

pub fn criar_com_meta(
    app: &AppHandle,
    titulo: &str,
    conteudo: &str,
    meta: NotaMeta,
) -> Result<Nota, String> {
    criar(
        app,
        Some(titulo.to_string()),
        Some(conteudo.to_string()),
        meta,
    )
}

fn lousa_header(block: &str) -> Option<&str> {
    let first = block.lines().next()?.trim_end();
    first.starts_with("## Lousa — ").then_some(first)
}

fn append_block(content: &str, block: &str) -> String {
    if content.trim().is_empty() {
        block.trim().to_string()
    } else {
        format!("{}\n\n{}", content.trim_end(), block.trim())
    }
}

fn replace_lousa_block(content: &str, header: &str, block: &str) -> String {
    let Some(start) = content.find(header) else {
        return append_block(content, block);
    };
    if start > 0 && !content[..start].ends_with('\n') {
        return append_block(content, block);
    }
    let after = start + header.len();
    let end = content[after..]
        .find("\n## Lousa — ")
        .map(|offset| after + offset + 1)
        .unwrap_or(content.len());
    let before = content[..start].trim_end();
    let after_text = content[end..].trim_start_matches('\n');
    let mut out = String::new();
    if !before.is_empty() {
        out.push_str(before);
        out.push_str("\n\n");
    }
    out.push_str(block.trim());
    if !after_text.is_empty() {
        out.push_str("\n\n");
        out.push_str(after_text);
    }
    out
}

pub fn anexar_bloco(
    app: &AppHandle,
    id: &str,
    bloco: &str,
    meta: NotaMeta,
) -> Result<Nota, String> {
    let nota = ler(app, id)?;
    let conteudo = match lousa_header(bloco) {
        Some(header) => replace_lousa_block(&nota.conteudo, header, bloco),
        None => append_block(&nota.conteudo, bloco),
    };
    let connection = connect(app)?;
    connection
        .execute(
            "UPDATE notas SET conteudo = ?2, atualizada_em = ?3,
             lousa_id = COALESCE(?4, lousa_id),
             disciplina_codigo = COALESCE(disciplina_codigo, ?5),
             disciplina_nome = COALESCE(disciplina_nome, ?6),
             aula_chave = COALESCE(aula_chave, ?7)
             WHERE id = ?1",
            params![
                id,
                conteudo,
                now_iso(),
                meta.lousa_id,
                meta.disciplina_codigo,
                meta.disciplina_nome,
                meta.aula_chave
            ],
        )
        .map_err(|error| format!("anexar conteúdo: {error}"))?;
    ler(app, id)
}

pub fn exportar(app: &AppHandle, id: &str, destino: &str) -> Result<String, String> {
    let nota = ler(app, id)?;
    let mut path = PathBuf::from(destino.trim());
    if path.as_os_str().is_empty() {
        return Err("Informe onde salvar o arquivo.".to_string());
    }
    if path.extension().is_none() {
        path.set_extension("md");
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("criar pasta de destino: {error}"))?;
    }
    let tmp = path.with_extension("md.tmp");
    fs::write(&tmp, nota.conteudo.as_bytes())
        .map_err(|error| format!("salvar arquivo: {error}"))?;
    fs::rename(&tmp, &path).map_err(|error| format!("concluir arquivo: {error}"))?;
    Ok(path.to_string_lossy().to_string())
}

pub fn importar(app: &AppHandle, caminho: &str) -> Result<Nota, String> {
    let path = PathBuf::from(caminho.trim());
    let bytes = fs::read(&path).map_err(|error| format!("ler arquivo: {error}"))?;
    let conteudo = String::from_utf8_lossy(&bytes).to_string();
    if conteudo.trim().is_empty() {
        return Err("O arquivo está vazio.".to_string());
    }
    let fallback = path
        .file_stem()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| "Nota importada".to_string());
    let titulo = title_from(&conteudo, &fallback);
    criar(app, Some(titulo), Some(conteudo), NotaMeta::default())
}

#[tauri::command]
pub fn listar_notas(app: AppHandle) -> Result<Vec<NotaResumo>, String> {
    listar(&app)
}

#[tauri::command]
pub fn buscar_notas(app: AppHandle, termo: String) -> Result<Vec<NotaResumo>, String> {
    if termo.trim().is_empty() {
        listar(&app)
    } else {
        buscar(&app, &termo)
    }
}

#[tauri::command]
pub fn ler_nota(app: AppHandle, id: String) -> Result<Nota, String> {
    ler(&app, &id)
}

#[tauri::command]
pub fn criar_nota(
    app: AppHandle,
    titulo: Option<String>,
    conteudo: Option<String>,
    pasta_id: Option<String>,
) -> Result<Nota, String> {
    let meta = NotaMeta {
        pasta_id: pasta_id.filter(|valor| !valor.trim().is_empty()),
        ..NotaMeta::default()
    };
    criar(&app, titulo, conteudo, meta)
}

#[tauri::command]
pub fn listar_estrutura_notas(app: AppHandle) -> Result<Estrutura, String> {
    estrutura_db(&connect(&app)?)
}

#[tauri::command]
pub fn criar_pasta(app: AppHandle, nome: String, pai_id: Option<String>) -> Result<Pasta, String> {
    criar_pasta_db(&connect(&app)?, &nome, pai_id.as_deref())
}

#[tauri::command]
pub fn garantir_pasta(
    app: AppHandle,
    nome: String,
    pai_id: Option<String>,
) -> Result<Pasta, String> {
    garantir_pasta_db(&connect(&app)?, &nome, pai_id.as_deref())
}

#[tauri::command]
pub fn renomear_pasta(app: AppHandle, id: String, nome: String) -> Result<Pasta, String> {
    renomear_pasta_db(&connect(&app)?, &id, &nome)
}

#[tauri::command]
pub fn mover_pasta(app: AppHandle, id: String, pai_id: Option<String>) -> Result<Pasta, String> {
    mover_pasta_db(&connect(&app)?, &id, pai_id.as_deref())
}

#[tauri::command]
pub fn apagar_pasta(app: AppHandle, id: String, apagar_conteudo: bool) -> Result<(), String> {
    apagar_pasta_db(&connect(&app)?, &id, apagar_conteudo)
}

#[tauri::command]
pub fn mover_nota(app: AppHandle, nota_id: String, pasta_id: Option<String>) -> Result<(), String> {
    mover_nota_db(&connect(&app)?, &nota_id, pasta_id.as_deref())
}

#[tauri::command]
pub fn renomear_nota(app: AppHandle, id: String, titulo: String) -> Result<Nota, String> {
    let titulo = titulo.trim().to_string();
    if titulo.is_empty() {
        return Err("NOTA_TITULO_VAZIO: Dê um título para a anotação.".to_string());
    }
    let connection = connect(&app)?;
    let alteradas = connection
        .execute(
            "UPDATE notas SET titulo = ?2, atualizada_em = ?3 WHERE id = ?1",
            params![id, titulo, now_iso()],
        )
        .map_err(|error| format!("renomear nota: {error}"))?;
    if alteradas == 0 {
        return Err("NOTA_NAO_ENCONTRADA: esta anotação não existe mais.".to_string());
    }
    ler(&app, &id)
}

#[tauri::command]
pub fn salvar_nota(
    app: AppHandle,
    id: String,
    titulo: String,
    conteudo: String,
    esperado_atualizada_em: Option<String>,
) -> Result<Nota, String> {
    salvar(
        &app,
        &id,
        &titulo,
        &conteudo,
        esperado_atualizada_em.as_deref(),
    )
}

#[tauri::command]
pub fn apagar_nota(app: AppHandle, id: String) -> Result<(), String> {
    apagar(&app, &id)
}

#[tauri::command]
pub fn apagar_todas_notas(app: AppHandle) -> Result<(), String> {
    apagar_todas(&app)
}

#[tauri::command]
pub fn importar_nota(app: AppHandle, caminho: String) -> Result<Nota, String> {
    importar(&app, &caminho)
}

#[tauri::command]
pub fn exportar_nota(app: AppHandle, id: String, destino: String) -> Result<String, String> {
    exportar(&app, &id, &destino)
}

#[tauri::command]
pub fn abrir_pasta_notas(app: AppHandle) -> Result<String, String> {
    let dir = notas_dir(&app)?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<&str>)
        .map_err(|error| format!("abrir pasta: {error}"))?;
    Ok(dir.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db() -> PathBuf {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!("pauta-notas-{stamp}.db"))
    }

    fn banco_de_teste() -> (Connection, PathBuf) {
        let caminho = temp_db();
        let connection = connect_at(&caminho).expect("abrir banco");
        (connection, caminho)
    }

    fn inserir_nota(connection: &Connection, id: &str, disciplina: Option<&str>) {
        connection
            .execute(
                "INSERT INTO notas (id, titulo, conteudo, disciplina_nome, criada_em, atualizada_em)
                 VALUES (?1, ?1, 'texto', ?2, 'a', 'a')",
                params![id, disciplina],
            )
            .expect("inserir nota");
    }

    fn limpar_banco(caminho: &Path) {
        for sufixo in ["", "-wal", "-shm"] {
            let _ = fs::remove_file(format!("{}{sufixo}", caminho.display()));
        }
    }

    #[test]
    fn cria_pastas_com_validacao() {
        let (c, caminho) = banco_de_teste();
        let raiz = criar_pasta_db(&c, "  Cálculo  ", None).expect("criar");
        assert_eq!(raiz.nome, "Cálculo");
        assert!(criar_pasta_db(&c, "calculo", None).is_err());
        assert!(criar_pasta_db(&c, "   ", None).is_err());
        assert!(criar_pasta_db(&c, "x", Some("inexistente")).is_err());
        let filha = criar_pasta_db(&c, "calculo", Some(&raiz.id)).expect("mesmo nome em outro pai");
        assert_eq!(filha.pai_id.as_deref(), Some(raiz.id.as_str()));
        let barra = criar_pasta_db(&c, "A/B", None).expect("barra vira espaço");
        assert_eq!(barra.nome, "A B");
        limpar_banco(&caminho);
    }

    #[test]
    fn garantir_pasta_reaproveita_a_existente() {
        let (c, caminho) = banco_de_teste();
        let a = garantir_pasta_db(&c, "Matemática Básica", None).expect("criar");
        let b = garantir_pasta_db(&c, "matematica basica", None).expect("reaproveitar");
        assert_eq!(a.id, b.id);
        assert_eq!(todas_as_pastas(&c).expect("listar").len(), 1);
        limpar_banco(&caminho);
    }

    #[test]
    fn renomear_respeita_nomes_irmaos() {
        let (c, caminho) = banco_de_teste();
        let a = criar_pasta_db(&c, "A", None).expect("a");
        let b = criar_pasta_db(&c, "B", None).expect("b");
        assert!(renomear_pasta_db(&c, &b.id, "a").is_err());
        assert_eq!(
            renomear_pasta_db(&c, &a.id, "A").expect("mesmo nome").nome,
            "A"
        );
        assert_eq!(
            renomear_pasta_db(&c, &b.id, "C").expect("novo nome").nome,
            "C"
        );
        limpar_banco(&caminho);
    }

    #[test]
    fn mover_pasta_impede_ciclos_e_excesso_de_niveis() {
        let (c, caminho) = banco_de_teste();
        let a = criar_pasta_db(&c, "A", None).expect("a");
        let b = criar_pasta_db(&c, "B", Some(&a.id)).expect("b");
        let d = criar_pasta_db(&c, "D", Some(&b.id)).expect("d");
        assert!(mover_pasta_db(&c, &a.id, Some(&a.id)).is_err());
        assert!(mover_pasta_db(&c, &a.id, Some(&d.id)).is_err());
        let movida = mover_pasta_db(&c, &d.id, None).expect("sobe para a raiz");
        assert_eq!(movida.pai_id, None);
        let mut ultimo = a.clone();
        for indice in 0..MAX_PROFUNDIDADE {
            match criar_pasta_db(&c, &format!("n{indice}"), Some(&ultimo.id)) {
                Ok(nova) => ultimo = nova,
                Err(erro) => {
                    assert!(erro.starts_with("PASTA_MUITO_FUNDA"));
                    break;
                }
            }
        }
        assert!(
            profundidade(&todas_as_pastas(&c).expect("listar"), Some(&ultimo.id))
                <= MAX_PROFUNDIDADE
        );
        limpar_banco(&caminho);
    }

    #[test]
    fn mover_nota_e_apagar_nota_atualizam_a_estrutura() {
        let (c, caminho) = banco_de_teste();
        inserir_nota(&c, "n1", None);
        let pasta = criar_pasta_db(&c, "Estudos", None).expect("pasta");
        mover_nota_db(&c, "n1", Some(&pasta.id)).expect("mover");
        let estrutura = estrutura_db(&c).expect("estrutura");
        assert_eq!(estrutura.posicoes.len(), 1);
        assert_eq!(estrutura.posicoes[0].pasta_id, pasta.id);
        mover_nota_db(&c, "n1", None).expect("voltar para a raiz");
        assert!(estrutura_db(&c).expect("estrutura").posicoes.is_empty());
        assert!(mover_nota_db(&c, "n1", Some("inexistente")).is_err());
        assert!(mover_nota_db(&c, "fantasma", None).is_err());
        mover_nota_db(&c, "n1", Some(&pasta.id)).expect("mover de novo");
        c.execute("DELETE FROM notas WHERE id = 'n1'", [])
            .expect("apagar");
        assert!(estrutura_db(&c).expect("estrutura").posicoes.is_empty());
        limpar_banco(&caminho);
    }

    #[test]
    fn apagar_pasta_mantendo_o_conteudo_sobe_um_nivel() {
        let (c, caminho) = banco_de_teste();
        let a = criar_pasta_db(&c, "A", None).expect("a");
        let b = criar_pasta_db(&c, "B", Some(&a.id)).expect("b");
        let sub = criar_pasta_db(&c, "Sub", Some(&b.id)).expect("sub");
        inserir_nota(&c, "n1", None);
        mover_nota_db(&c, "n1", Some(&b.id)).expect("mover");
        apagar_pasta_db(&c, &b.id, false).expect("apagar so a pasta");
        let pastas = todas_as_pastas(&c).expect("listar");
        assert!(!pastas.iter().any(|pasta| pasta.id == b.id));
        let sub_atual = pastas.iter().find(|pasta| pasta.id == sub.id).expect("sub");
        assert_eq!(sub_atual.pai_id.as_deref(), Some(a.id.as_str()));
        let estrutura = estrutura_db(&c).expect("estrutura");
        assert_eq!(estrutura.posicoes[0].pasta_id, a.id);
        apagar_pasta_db(&c, &a.id, false).expect("apagar a raiz");
        let estrutura = estrutura_db(&c).expect("estrutura");
        assert!(estrutura.posicoes.is_empty());
        let total: i64 = c
            .query_row("SELECT COUNT(*) FROM notas", [], |row| row.get(0))
            .expect("contar");
        assert_eq!(total, 1);
        limpar_banco(&caminho);
    }

    #[test]
    fn apagar_pasta_com_conteudo_apaga_as_anotacoes() {
        let (c, caminho) = banco_de_teste();
        let a = criar_pasta_db(&c, "A", None).expect("a");
        let b = criar_pasta_db(&c, "B", Some(&a.id)).expect("b");
        inserir_nota(&c, "n1", None);
        inserir_nota(&c, "n2", None);
        inserir_nota(&c, "solta", None);
        mover_nota_db(&c, "n1", Some(&a.id)).expect("mover");
        mover_nota_db(&c, "n2", Some(&b.id)).expect("mover");
        apagar_pasta_db(&c, &a.id, true).expect("apagar tudo");
        assert!(todas_as_pastas(&c).expect("listar").is_empty());
        let restantes: Vec<String> = c
            .prepare("SELECT id FROM notas")
            .expect("preparar")
            .query_map([], |row| row.get(0))
            .expect("consultar")
            .flatten()
            .collect();
        assert_eq!(restantes, vec!["solta".to_string()]);
        limpar_banco(&caminho);
    }

    #[test]
    fn pasta_da_ia_e_reaproveitada() {
        let (c, caminho) = banco_de_teste();
        let a = garantir_pasta_db(&c, CATEGORIA_IA_NOME, None).expect("criar");
        let b = garantir_pasta_db(&c, "geradas pela ia", None).expect("reaproveitar");
        assert_eq!(a.id, b.id);
        limpar_banco(&caminho);
    }

    #[test]
    fn caminho_da_pasta_junta_os_ancestrais() {
        let (c, caminho) = banco_de_teste();
        let a = criar_pasta_db(&c, "Cálculo", None).expect("a");
        let b = criar_pasta_db(&c, "Provas", Some(&a.id)).expect("b");
        let pastas = todas_as_pastas(&c).expect("listar");
        assert_eq!(caminho_da_pasta(&pastas, &b.id), "Cálculo / Provas");
        assert_eq!(caminho_da_pasta(&pastas, "x"), "");
        limpar_banco(&caminho);
    }

    #[test]
    fn title_from_heading() {
        assert_eq!(
            title_from("# Aula de Cálculo\n\ntexto", "x"),
            "Aula de Cálculo"
        );
        assert_eq!(title_from("", "Nova anotação"), "Nova anotação");
        assert_eq!(title_from("primeira linha\noutra", "x"), "primeira linha");
    }

    #[test]
    fn fts_query_quotes_terms() {
        assert_eq!(
            fts_query("câmera lousa").unwrap(),
            "\"câmera\"* AND \"lousa\"*"
        );
        assert!(fts_query("   ").is_none());
    }

    #[test]
    fn excerpt_skips_markdown_noise() {
        let text = "# Título\n\n- item um\n> citação";
        assert_eq!(excerpt(text), "item um citação");
    }

    #[test]
    fn reprocessing_replaces_the_same_lousa_block() {
        let original =
            "## Lousa — 30/10/2026 23:37\n\nantigo\n\n## Lousa — 31/10/2026 10:00\n\noutro";
        let block = "## Lousa — 30/10/2026 23:37\n\nnovo";
        let out = replace_lousa_block(original, "## Lousa — 30/10/2026 23:37", block);
        assert!(out.contains("novo"));
        assert!(!out.contains("antigo"));
        assert!(out.contains("## Lousa — 31/10/2026 10:00\n\noutro"));
    }

    #[test]
    fn allows_repeated_lousa_hashes() {
        let path = temp_db();
        let connection = connect_at(&path).unwrap();
        let now = now_iso();
        for id in ["1", "2"] {
            connection
                .execute(
                    "INSERT INTO foto_lousa (id, status, hash_imagem, capturada_em, criada_em, atualizada_em)
                     VALUES (?1, 'na_fila', 'mesma-foto', ?2, ?2, ?2)",
                    params![id, now],
                )
                .unwrap();
        }
        let count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM foto_lousa WHERE hash_imagem = 'mesma-foto'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 2);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn migration_drops_unique_hash_index() {
        let path = temp_db();
        {
            let connection = Connection::open(&path).unwrap();
            connection.execute_batch(SCHEMA).unwrap();
            connection
                .execute_batch(
                    "CREATE UNIQUE INDEX idx_lousa_hash ON foto_lousa(hash_imagem);
                     PRAGMA user_version = 1;",
                )
                .unwrap();
        }
        let connection = connect_at(&path).unwrap();
        let count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_lousa_hash'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
        let _ = fs::remove_file(path);
    }

    #[test]
    fn notes_search_is_accent_insensitive() {
        let path = temp_db();
        let connection = connect_at(&path).unwrap();
        let now = now_iso();
        connection
            .execute(
                "INSERT INTO notas (id, titulo, conteudo, criada_em, atualizada_em) VALUES ('1', 'Câmera', 'A câmera da lousa', ?1, ?1)",
                [&now],
            )
            .unwrap();
        let query = fts_query("camera").unwrap();
        let count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM notas_fts WHERE notas_fts MATCH ?1",
                [&query],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 1);
        let _ = fs::remove_file(path);
    }
}
