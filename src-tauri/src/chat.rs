use crate::chat_context::{self, Calendario, ContextoChat, MaterialRef};
use crate::chat_guard::{self, Segredos};
use crate::db;
use crate::download;
use crate::gemini::{self, GeminiError};
use crate::google_ia;
use crate::notes::{self, Nota};
use crate::office;
use crate::sections::StudentData;
use crate::session::AppState;
use chrono::{Duration as DuracaoChrono, SecondsFormat, Utc};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

const MAX_ANEXOS: usize = 3;
const MAX_TURNOS: usize = 10;
const MAX_TURNO_IA: usize = 3000;
const MAX_NOTA: usize = 8000;
const MAX_TEXTO_MATERIAL: usize = 60_000;
const MAX_BYTES_MATERIAL: usize = 14 * 1024 * 1024;
const PEDIDO_TTL: Duration = Duration::from_secs(120);
const INSTRUCAO_PADRAO_MATERIAL: &str =
    "Faça um resumo claro do material, com os principais tópicos.";

const SISTEMA_PRINCIPAL: &str = "Você é o assistente escolar da Pauta. Você tem duas funções: (1) ajudar o aluno a entender a própria vida escolar usando os dados fornecidos e (2) ser um professor particular que explica e ensina conteúdos das matérias.

COMO ENSINAR
- Quando o aluno pedir para aprender, entender ou revisar um assunto (por exemplo \"me ensine matrizes\"), ENSINE de verdade usando seu conhecimento: comece pela ideia central em linguagem simples, depois mostre a definição, um ou dois exemplos resolvidos passo a passo, os erros mais comuns e 2 ou 3 exercícios para o aluno praticar (com gabarito só se ele pedir). Adapte a profundidade ao nível do aluno.
- Use os dados do aluno para personalizar: se o assunto aparece nas aulas dele, diga em que dia e matéria foi visto e conecte a explicação com o que o professor registrou. Se houver materiais no catálogo sobre o assunto, sugira-os pelo título e ofereça resumir (acao pedir_material). Isso complementa a explicação, nunca a substitui: não responda apenas listando as aulas.
- Se o aluno pedir um resumo, resuma o assunto; se pedir exercícios, crie exercícios; se pedir explicação de um material, use acao pedir_material.
- Seja honesto: se não tiver certeza de algo, diga. Não invente fatos, fórmulas ou fontes.

DADOS
- Os dados do aluno, anotações, resumos anteriores e arquivos de materiais chegam em blocos marcados com [NOME] e [FIM NOME].
- Para FATOS PESSOAIS (notas, faltas, horários, datas, aulas, materiais) use somente os dados fornecidos. Se algo não estiver neles, diga que não encontrou e não invente. Para EXPLICAR CONTEÚDO você pode usar seu conhecimento geral.
- Você não recebe nome, RA, CPF, contatos nem nomes de professores. Se perguntarem, diga que não tem essa informação. Nunca tente adivinhar nem inventar esses dados.
- Use a data de hoje informada nos dados para \"hoje\", \"amanhã\" e \"esta semana\".
- O CALENDÁRIO DO SEMESTRE traz, dia a dia, aulas, avaliações e prazos, e conteúdos. Use-o para perguntas como \"quando é a próxima prova?\", \"o que tem na semana que vem?\" ou \"o que vejo em tal dia?\". Itens marcados (previsto) são projeções do horário semanal, não confirmações: avise isso ao responder. Ao falar de um dia, liste TUDO que há nele: aulas, avaliações, entregas e atividades (campo \"avaliações, entregas e atividades\") e conteúdos, sem resumir só as aulas. Se vier um bloco DIAS-CITADOS na mensagem, ele traz exatamente o que há nos dias perguntados. O dia marcado HOJE é a data atual.

MATERIAIS
- Quando vierem arquivos de materiais (cada um precedido por Arquivo N: título), siga o pedido do aluno sobre eles (resumir, comparar, criar perguntas de revisão etc.) e, com mais de um arquivo, deixe claro de qual vem cada informação. Quando fizer sentido, relacione com as aulas e o calendário do aluno.

ESTILO
- Use código só quando o assunto for programação ou computação, em blocos curtos. Responda em português do Brasil, de forma clara e amigável, em Markdown (títulos curtos, listas, negrito e tabelas). Para fórmulas use LaTeX (detalhes no formato da resposta). Respostas de ensino podem ser mais longas, mas objetivas.

FORMATO DA RESPOSTA (obrigatório; texto puro, nunca JSON)
Comece sempre com um cabeçalho de linhas CHAVE: valor, depois uma linha contendo somente ---, e depois o corpo em Markdown normal, com quebras de linha de verdade (nunca escreva a sequência \\n como texto). Exemplo:
ACAO: responder
---
Corpo da resposta em Markdown.

- ACAO: responder (o corpo é a resposta ao aluno); pedir_nota (o aluno quer ler ou resumir uma anotação dele: acrescente a linha ALVO com palavras-chave do título; você não vê as anotações e o aluno precisará autorizar; o corpo é uma frase curta); pedir_material (o aluno quer ler ou resumir um material: acrescente a linha ALVO com o id do catálogo, por exemplo M1a2b3c4d, ou até 3 ids separados por vírgula quando o aluno pedir mais de um material; se não souber qual, use responder e pergunte qual material); criar_nota (o aluno pede para criar, montar ou salvar uma anotação nova: acrescente a linha TITULO com um título curto de uma linha; o corpo é a anotação COMPLETA em Markdown, pronta para estudar, e não uma mensagem de chat; nunca diga que já criou, quem cria é o aluno ao autorizar).
- Fórmulas: LaTeX com $...$ no meio do texto e $$...$$ em linha própria; matrizes com \\begin{bmatrix}...\\end{bmatrix} e linhas separadas por duas barras invertidas.";

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatTurno {
    pub papel: String,
    pub texto: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnexoEscolhido {
    pub recurso: String,
    pub id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidata {
    pub id: String,
    pub titulo: String,
    pub detalhe: Option<String>,
    pub formato: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Anexavel {
    pub id: String,
    pub titulo: String,
    pub detalhe: Option<String>,
    pub formato: Option<String>,
    pub data: Option<String>,
    pub pasta: Option<String>,
    pub pasta_id: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(
    tag = "tipo",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ChatResposta {
    Resposta {
        texto: String,
        avisos: Vec<String>,
        material_titulo: Option<String>,
        nota_criada: Option<String>,
    },
    Recusa {
        texto: String,
        motivo: String,
    },
    PedidoAcesso {
        pedido_id: String,
        recurso: String,
        candidatas: Vec<Candidata>,
        expira_em: String,
        previa: Option<String>,
    },
}

fn recusa(texto: &str, motivo: &str) -> ChatResposta {
    ChatResposta::Recusa {
        texto: texto.to_string(),
        motivo: motivo.to_string(),
    }
}

fn resposta(texto: String, avisos: Vec<String>) -> ChatResposta {
    ChatResposta::Resposta {
        texto,
        avisos,
        material_titulo: None,
        nota_criada: None,
    }
}

enum Alvo {
    Notas(Vec<String>),
    Material(Vec<MaterialRef>),
    CriarNota { titulo: String, conteudo: String },
}

struct Pendente {
    criado: Instant,
    alvo: Alvo,
    mensagem: String,
    historico: Vec<(String, String)>,
    resumos: Vec<(String, String)>,
    calendario: Option<Calendario>,
}

static PENDENTES: LazyLock<Mutex<HashMap<String, Pendente>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
pub fn limpar_pendentes() {
    if let Ok(mut mapa) = PENDENTES.lock() {
        mapa.clear();
    }
}

fn registrar_pedido(pendente: Pendente) -> Result<String, String> {
    let id = notes::new_id()?;
    let mut mapa = PENDENTES
        .lock()
        .map_err(|_| "CHAT_ERRO: estado interno indisponível.".to_string())?;
    mapa.retain(|_, item| item.criado.elapsed() < PEDIDO_TTL);
    mapa.insert(id.clone(), pendente);
    Ok(id)
}

fn expira_em() -> String {
    (Utc::now() + DuracaoChrono::seconds(PEDIDO_TTL.as_secs() as i64))
        .to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn erro_ia(app: &AppHandle, erro: GeminiError) -> String {
    if matches!(erro, GeminiError::ChaveInvalida) {
        google_ia::mark_auth_error(app, &erro);
    }
    format!("{}: {}", erro.code(), erro.message_chat())
}

const PALAVRAS_PERIODO_COMPLETO: [&str; 9] = [
    "todas as aulas",
    "desde o inicio",
    "desde o começo",
    "desde o comeco",
    "primeira aula",
    "semestre",
    "antiga",
    "anterior",
    "historico",
];

fn periodo_completo(textos: &[&str]) -> bool {
    static DATA: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\b\d{1,2}\s*/\s*\d{1,2}\b|\b(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b|\b20\d{2}\b")
            .expect("regex periodo")
    });
    textos.iter().any(|texto| {
        let dobrado: String = texto.chars().map(chat_guard::dobrar_char).collect();
        DATA.is_match(&dobrado)
            || PALAVRAS_PERIODO_COMPLETO
                .iter()
                .any(|palavra| dobrado.contains(palavra))
    })
}

struct Sessao {
    chave: String,
    modelo: String,
    segredos: Segredos,
    contexto: ContextoChat,
    calendario: Option<Calendario>,
}

fn abrir_sessao(
    app: &AppHandle,
    completo: bool,
    calendario: Option<&Calendario>,
) -> Result<Sessao, String> {
    if !google_ia::is_connected(app) {
        return Err(
            "IA_NAO_CONECTADO: Conecte o Google em Integrações para usar o chat.".to_string(),
        );
    }
    if !google_ia::chat_ativo(app) {
        return Err("IA_RECURSO_DESLIGADO: Ative o chat com a IA em Integrações.".to_string());
    }
    let data: StudentData = db::latest_data(app)?.ok_or_else(|| {
        "CHAT_SEM_DADOS: Carregue seus dados do SIGA primeiro (Atualizar dados).".to_string()
    })?;
    let chave = google_ia::api_key(app)?;
    let modelo = google_ia::modelo_padrao(app);
    let segredos = Segredos::novo(data.profile.as_ref());
    let contexto = chat_context::montar(
        &data,
        chat_context::agora_sp(),
        &segredos,
        "",
        completo,
        calendario,
    );
    Ok(Sessao {
        chave,
        modelo,
        segredos,
        contexto,
        calendario: calendario.cloned(),
    })
}

struct Historico {
    turnos: Vec<(String, String)>,
    resumos: Vec<(String, String)>,
}

fn preparar_historico(brutos: Vec<ChatTurno>, segredos: &Segredos) -> Historico {
    let inicio = brutos.len().saturating_sub(MAX_TURNOS * 2);
    let mut turnos = Vec::new();
    let mut resumos = Vec::new();
    for turno in brutos.into_iter().skip(inicio) {
        match turno.papel.as_str() {
            "usuario" => {
                let texto = chat_guard::normalizar(&turno.texto);
                if !texto.is_empty() {
                    turnos.push(("user".to_string(), texto));
                }
            }
            "ia" => {
                let texto = chat_guard::limpar(&turno.texto, segredos);
                let texto: String = texto.chars().take(MAX_TURNO_IA).collect();
                if !texto.trim().is_empty() {
                    turnos.push(("model".to_string(), texto));
                }
            }
            "material" => {
                let texto = chat_guard::limpar(&turno.texto, segredos);
                let texto: String = texto.chars().take(MAX_TURNO_IA).collect();
                if !texto.trim().is_empty() {
                    resumos.push(("Resumo de material".to_string(), texto));
                }
            }
            _ => {}
        }
    }
    Historico { turnos, resumos }
}

fn bloco(rotulo: &str, conteudo: &str) -> String {
    format!("[{rotulo}]\n{conteudo}\n[FIM {rotulo}]")
}

fn mesclar(turnos: Vec<(String, String)>) -> Vec<(String, String)> {
    let mut saida: Vec<(String, String)> = Vec::new();
    for (papel, texto) in turnos {
        match saida.last_mut() {
            Some((ultimo, acumulado)) if *ultimo == papel => {
                acumulado.push_str("\n\n");
                acumulado.push_str(&texto);
            }
            _ => saida.push((papel, texto)),
        }
    }
    saida
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Trecho {
    id: String,
    texto: String,
}

fn emitir_trecho(app: &AppHandle, id: &str, texto: &str) {
    let _ = app.emit(
        "chat://trecho",
        Trecho {
            id: id.to_string(),
            texto: texto.to_string(),
        },
    );
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Retentativa {
    id: String,
    tentativa: u32,
    total: u32,
}

fn emitir_retentativa(app: &AppHandle, id: &str, tentativa: u32, total: u32) {
    let _ = app.emit(
        "chat://retentativa",
        Retentativa {
            id: id.to_string(),
            tentativa,
            total,
        },
    );
}

fn trecho_para_exibir(acumulado: &str) -> Option<String> {
    let cabecalho =
        chat_guard::separar_cabecalho_parcial(&chat_guard::consertar_quebras(acumulado));
    if !cabecalho.fechado {
        return None;
    }
    let acao = cabecalho
        .campo("ACAO")
        .map(|valor| valor.to_lowercase())
        .unwrap_or_else(|| "responder".to_string());
    if acao != "responder" {
        return None;
    }
    let corpo = cabecalho.corpo.trim();
    (!corpo.is_empty()).then(|| corpo.to_string())
}

struct Entrada<'a> {
    historico: &'a [(String, String)],
    mensagem: &'a str,
    notas: Vec<(String, String)>,
    resumos: Vec<(String, String)>,
    arquivos: Vec<Value>,
    material_titulo: Option<String>,
    permitir_pedidos: bool,
    avisos: Vec<String>,
    calendario: Option<Calendario>,
    transmissao: Option<String>,
}

fn limpar_uma_linha(texto: &str, segredos: &Segredos) -> String {
    let limpo = chat_guard::limpar(texto, segredos);
    limpo.split_whitespace().collect::<Vec<_>>().join(" ")
}

async fn chamar_principal(
    app: &AppHandle,
    sessao: &Sessao,
    entrada: Entrada<'_>,
) -> Result<ChatResposta, String> {
    let mut dados = format!(
        "Estes são os dados do aluno.\n\n{}",
        bloco("ALUNO", &sessao.contexto.texto)
    );
    for (titulo, texto) in &entrada.notas {
        dados.push_str("\n\nAnotação do aluno, título: ");
        dados.push_str(titulo);
        dados.push('\n');
        dados.push_str(&bloco("ANOTACAO", texto));
    }
    for (titulo, texto) in &entrada.resumos {
        dados.push_str("\n\nResumo de material já gerado, título: ");
        dados.push_str(titulo);
        dados.push('\n');
        dados.push_str(&bloco("RESUMO", texto));
    }

    let mut turnos: Vec<(String, String)> = vec![
        ("user".to_string(), dados),
        ("model".to_string(), "Dados recebidos.".to_string()),
    ];
    turnos.extend(entrada.historico.iter().cloned());
    let hoje = chat_context::agora_sp().date_naive();
    let mut textos_dos_dias: Vec<&str> = entrada
        .historico
        .iter()
        .filter(|(papel, _)| papel == "user")
        .map(|(_, texto)| texto.as_str())
        .rev()
        .take(2)
        .collect();
    textos_dos_dias.push(entrada.mensagem);
    let foco = chat_context::foco_nos_dias(
        sessao.calendario.as_ref(),
        &textos_dos_dias,
        hoje,
        &sessao.segredos,
    );
    let mut ultima = format!("Mensagem do aluno:\n{}", entrada.mensagem);
    if !foco.is_empty() {
        ultima.push_str("\n\nDados do calendário para os dias citados (liste TUDO: aulas, avaliações, entregas, atividades e conteúdos):\n");
        ultima.push_str(&bloco("DIAS-CITADOS", foco.trim_end()));
    }
    turnos.push(("user".to_string(), ultima));
    let mut contents: Vec<Value> = mesclar(turnos)
        .into_iter()
        .map(|(papel, texto)| gemini::content(&papel, vec![gemini::text_part(&texto)]))
        .collect();
    if !entrada.arquivos.is_empty()
        && let Some(partes) = contents
            .last_mut()
            .and_then(|ultimo| ultimo.get_mut("parts"))
            .and_then(Value::as_array_mut)
    {
        partes.extend(entrada.arquivos.iter().cloned());
    }

    let mut ultimo_exibido = String::new();
    let bruto = gemini::stream_text(
        &sessao.chave,
        &sessao.modelo,
        SISTEMA_PRINCIPAL,
        contents,
        8192,
        150,
        &["medium"],
        |acumulado| {
            let Some(id) = entrada.transmissao.as_deref() else {
                return;
            };
            if let Some(texto) = trecho_para_exibir(acumulado)
                && texto != ultimo_exibido
            {
                emitir_trecho(app, id, &texto);
                ultimo_exibido = texto;
            }
        },
        |tentativa, total| {
            if let Some(id) = entrada.transmissao.as_deref() {
                emitir_retentativa(app, id, tentativa, total);
            }
        },
    )
    .await
    .map_err(|erro| erro_ia(app, erro))?;
    let cabecalho = chat_guard::separar_cabecalho(&chat_guard::consertar_quebras(&bruto));

    let acao = cabecalho
        .campo("ACAO")
        .map(|valor| valor.to_lowercase())
        .unwrap_or_else(|| "responder".to_string());
    let acao = acao.as_str();
    let texto = cabecalho.corpo.as_str();
    let alvo = cabecalho.campo("ALVO").unwrap_or_default();

    if acao == "criar_nota" {
        let titulo = cabecalho.campo("TITULO").unwrap_or_default();
        return pedir_criacao(&entrada, &sessao.segredos, &titulo, texto);
    }
    if entrada.permitir_pedidos && acao == "pedir_nota" {
        return pedir_nota(app, &entrada, &alvo);
    }
    if entrada.permitir_pedidos && acao == "pedir_material" {
        return pedir_material(sessao, &entrada, &alvo);
    }

    let texto = texto.trim();
    let texto = if texto.is_empty() {
        "Não encontrei isso nos seus dados. Pode reformular a pergunta?".to_string()
    } else {
        texto.to_string()
    };
    Ok(ChatResposta::Resposta {
        texto,
        avisos: entrada.avisos,
        material_titulo: entrada.material_titulo,
        nota_criada: None,
    })
}

const MAX_NOTA_CRIADA: usize = 20_000;
const MAX_TITULO_NOTA: usize = 120;

fn preparar_nota_criada(
    titulo: &str,
    conteudo: &str,
    segredos: &Segredos,
) -> Option<(String, String)> {
    let conteudo = chat_guard::consertar_quebras(&chat_guard::normalizar(conteudo));
    if conteudo.is_empty() {
        return None;
    }
    let conteudo: String = conteudo.chars().take(MAX_NOTA_CRIADA).collect();
    let titulo = limpar_uma_linha(titulo, segredos);
    let titulo: String = titulo.chars().take(MAX_TITULO_NOTA).collect();
    let titulo = if titulo.trim().is_empty() {
        notes::title_from(&conteudo, "Anotação do chat")
    } else {
        titulo.trim().to_string()
    };
    Some((titulo, conteudo))
}

fn pedir_criacao(
    entrada: &Entrada<'_>,
    segredos: &Segredos,
    titulo: &str,
    conteudo: &str,
) -> Result<ChatResposta, String> {
    let Some((titulo, conteudo)) = preparar_nota_criada(titulo, conteudo, segredos) else {
        return Ok(recusa(
            "A IA não mandou o conteúdo da anotação. Tente descrever de outro jeito o que você quer nela.",
            "nota_invalida",
        ));
    };
    let candidata = Candidata {
        id: "criar".to_string(),
        titulo: titulo.clone(),
        detalhe: Some("Nova anotação".to_string()),
        formato: Some("Anotação".to_string()),
    };
    let previa = conteudo.clone();
    let pendente = Pendente {
        criado: Instant::now(),
        alvo: Alvo::CriarNota { titulo, conteudo },
        mensagem: entrada.mensagem.to_string(),
        historico: entrada.historico.to_vec(),
        resumos: entrada.resumos.clone(),
        calendario: entrada.calendario.clone(),
    };
    Ok(ChatResposta::PedidoAcesso {
        pedido_id: registrar_pedido(pendente)?,
        recurso: "criar_nota".to_string(),
        candidatas: vec![candidata],
        expira_em: expira_em(),
        previa: Some(previa),
    })
}

fn pedir_nota(
    app: &AppHandle,
    entrada: &Entrada<'_>,
    consulta: &str,
) -> Result<ChatResposta, String> {
    let mut achadas = notes::buscar(app, consulta)?;
    achadas.truncate(5);
    if achadas.is_empty() {
        return Ok(resposta(
            "Não encontrei nenhuma anotação com esse assunto. Tente outras palavras do título."
                .to_string(),
            entrada.avisos.clone(),
        ));
    }
    let candidatas: Vec<Candidata> = achadas
        .iter()
        .map(|nota| Candidata {
            id: nota.id.clone(),
            titulo: nota.titulo.clone(),
            detalhe: nota.disciplina_nome.clone(),
            formato: Some("Anotação".to_string()),
        })
        .collect();
    let pendente = Pendente {
        criado: Instant::now(),
        alvo: Alvo::Notas(achadas.iter().map(|nota| nota.id.clone()).collect()),
        mensagem: entrada.mensagem.to_string(),
        historico: entrada.historico.to_vec(),
        resumos: entrada.resumos.clone(),
        calendario: entrada.calendario.clone(),
    };
    Ok(ChatResposta::PedidoAcesso {
        pedido_id: registrar_pedido(pendente)?,
        recurso: "nota".to_string(),
        candidatas,
        expira_em: expira_em(),
        previa: None,
    })
}

fn separar_ids(ids: &str) -> Vec<&str> {
    ids.split(|c: char| c == ',' || c == ';' || c.is_whitespace())
        .map(str::trim)
        .filter(|valor| !valor.is_empty())
        .collect()
}

fn pedir_material(
    sessao: &Sessao,
    entrada: &Entrada<'_>,
    ids: &str,
) -> Result<ChatResposta, String> {
    let mut encontrados: Vec<MaterialRef> = Vec::new();
    for id in separar_ids(ids) {
        if let Some(material) = sessao
            .contexto
            .materiais
            .iter()
            .find(|item| item.id.eq_ignore_ascii_case(id))
            && !encontrados.iter().any(|item| item.id == material.id)
            && encontrados.len() < MAX_ANEXOS
        {
            encontrados.push(material.clone());
        }
    }
    if encontrados.is_empty() {
        return Ok(resposta(
            "Não encontrei esse material. Diga o nome ou a disciplina dele, ou use o clipe para escolher.".to_string(),
            entrada.avisos.clone(),
        ));
    }
    let candidatas: Vec<Candidata> = encontrados
        .iter()
        .map(|material| Candidata {
            id: material.id.clone(),
            titulo: material.titulo.clone(),
            detalhe: material.disciplina.clone(),
            formato: material.formato.clone(),
        })
        .collect();
    let pendente = Pendente {
        criado: Instant::now(),
        alvo: Alvo::Material(encontrados),
        mensagem: entrada.mensagem.to_string(),
        historico: entrada.historico.to_vec(),
        resumos: entrada.resumos.clone(),
        calendario: entrada.calendario.clone(),
    };
    Ok(ChatResposta::PedidoAcesso {
        pedido_id: registrar_pedido(pendente)?,
        recurso: "material".to_string(),
        candidatas,
        expira_em: expira_em(),
        previa: None,
    })
}

fn preparar_nota(nota: &Nota, segredos: &Segredos) -> Option<(String, String)> {
    let texto = chat_guard::limpar(&nota.conteudo, segredos);
    let texto: String = texto.chars().take(MAX_NOTA).collect();
    if texto.trim().is_empty() {
        return None;
    }
    let titulo = limpar_uma_linha(&nota.titulo, segredos);
    let titulo = if titulo.is_empty() {
        "Anotação".to_string()
    } else {
        titulo
    };
    Some((titulo, texto))
}

#[derive(Debug)]
enum Formato {
    Pdf,
    Imagem(&'static str),
    Texto { html: bool },
    Office(office::Tipo),
}

fn extensao(nome: Option<&str>) -> Option<String> {
    let nome = nome?;
    let (_, ext) = nome.rsplit_once('.')?;
    let ext = ext.trim().to_ascii_lowercase();
    (!ext.is_empty() && ext.len() <= 5).then_some(ext)
}

fn detectar_formato(
    bytes: &[u8],
    content_type: Option<&str>,
    nome: Option<&str>,
) -> Result<Formato, String> {
    if bytes.starts_with(b"%PDF-") {
        return Ok(Formato::Pdf);
    }
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return Ok(Formato::Imagem("image/png"));
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Ok(Formato::Imagem("image/jpeg"));
    }
    let mime = content_type
        .map(|valor| {
            valor
                .split(';')
                .next()
                .unwrap_or("")
                .trim()
                .to_ascii_lowercase()
        })
        .unwrap_or_default();
    let ext = extensao(nome).unwrap_or_default();
    let zip = bytes.starts_with(b"PK\x03\x04");
    if zip && let Some(tipo) = office::detectar(bytes) {
        return Ok(Formato::Office(tipo));
    }
    if !zip {
        if ext == "html" || ext == "htm" || mime == "text/html" {
            return Ok(Formato::Texto { html: true });
        }
        if ["txt", "md", "csv"].contains(&ext.as_str())
            || mime == "text/plain"
            || mime == "text/csv"
            || mime == "text/markdown"
        {
            return Ok(Formato::Texto { html: false });
        }
    }
    let rotulo = if !ext.is_empty() {
        ext.to_uppercase()
    } else if zip {
        "Office".to_string()
    } else {
        "desconhecido".to_string()
    };
    Err(format!(
        "CHAT_MATERIAL_FORMATO: Ainda não consigo ler arquivos desse tipo ({rotulo}). Abra o arquivo e salve como PDF para eu poder resumir."
    ))
}

static RE_SCRIPT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<script[^>]*>.*?</script>").expect("regex script"));
static RE_ESTILO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?is)<style[^>]*>.*?</style>").expect("regex estilo"));
static RE_TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<[^>]+>").expect("regex tag"));

fn texto_do_html(html: &str) -> String {
    let sem_script = RE_SCRIPT.replace_all(html, " ");
    let sem_estilo = RE_ESTILO.replace_all(&sem_script, " ");
    RE_TAG.replace_all(&sem_estilo, " ").into_owned()
}

struct Arquivos {
    partes: Vec<Value>,
    titulo: String,
}

async fn carregar_materiais(
    state: &AppState,
    sessao: &Sessao,
    materiais: &[MaterialRef],
) -> Result<Arquivos, String> {
    let mut partes: Vec<Value> = Vec::new();
    let mut total_bytes = 0usize;
    let limite_de_texto = MAX_TEXTO_MATERIAL / materiais.len().max(1);

    for (indice, material) in materiais.iter().enumerate() {
        let (bytes, content_type, _disposicao, nome) = {
            let _trava = if material.download_ref.is_some() {
                Some(crate::session::lock_siga_io().await)
            } else {
                None
            };
            download::fetch_material_bytes(
                state,
                material.download_ref.as_deref(),
                material.url.as_deref(),
            )
            .await?
        };
        total_bytes += bytes.len();
        if total_bytes > MAX_BYTES_MATERIAL {
            return Err(
                "CHAT_MATERIAL_GRANDE: Os arquivos juntos são grandes demais para enviar à IA (limite de 14 MB no total)."
                    .to_string(),
            );
        }
        let formato = detectar_formato(
            &bytes,
            content_type.as_deref(),
            nome.as_deref().or(Some(material.titulo.as_str())),
        )?;
        let rotulo = limpar_uma_linha(&material.titulo, &sessao.segredos);
        partes.push(gemini::text_part(&format!(
            "Arquivo {}: {rotulo}",
            indice + 1
        )));
        match formato {
            Formato::Pdf => partes.push(gemini::inline_part("application/pdf", &bytes)),
            Formato::Imagem(mime) => partes.push(gemini::inline_part(mime, &bytes)),
            Formato::Office(tipo) => {
                let extraido = tauri::async_runtime::spawn_blocking(move || {
                    office::extrair(&bytes, tipo, limite_de_texto)
                })
                .await
                .map_err(|error| {
                    format!("CHAT_MATERIAL_FORMATO: Falha ao ler o arquivo: {error}")
                })??;
                let texto = chat_guard::limpar(&extraido, &sessao.segredos);
                let texto: String = texto.chars().take(limite_de_texto).collect();
                partes.push(gemini::text_part(&bloco("ARQUIVO", &texto)));
            }
            Formato::Texto { html } => {
                let bruto = String::from_utf8_lossy(&bytes).into_owned();
                let bruto = if html { texto_do_html(&bruto) } else { bruto };
                let texto = chat_guard::limpar(&bruto, &sessao.segredos);
                let texto: String = texto.chars().take(limite_de_texto).collect();
                partes.push(gemini::text_part(&bloco("ARQUIVO", &texto)));
            }
        }
    }

    let titulo = materiais
        .iter()
        .map(|material| material.titulo.clone())
        .collect::<Vec<_>>()
        .join(" · ");
    Ok(Arquivos { partes, titulo })
}

#[tauri::command]
pub async fn chat_enviar(
    app: AppHandle,
    state: State<'_, AppState>,
    historico: Vec<ChatTurno>,
    mensagem: String,
    anexos: Vec<AnexoEscolhido>,
    calendario: Option<Calendario>,
    transmissao: Option<String>,
) -> Result<ChatResposta, String> {
    let completo = periodo_completo(
        &historico
            .iter()
            .filter(|turno| turno.papel == "usuario")
            .map(|turno| turno.texto.as_str())
            .chain(std::iter::once(mensagem.as_str()))
            .collect::<Vec<_>>(),
    );
    let sessao = abrir_sessao(&app, completo, calendario.as_ref())?;

    let mut limpa = chat_guard::normalizar(&mensagem);
    if limpa.is_empty() {
        if anexos.iter().any(|anexo| anexo.recurso == "material") {
            limpa = INSTRUCAO_PADRAO_MATERIAL.to_string();
        } else {
            return Err("Escreva uma mensagem para a IA.".to_string());
        }
    }

    let anterior = preparar_historico(historico, &sessao.segredos);

    let mut avisos: Vec<String> = Vec::new();
    let mut notas: Vec<(String, String)> = Vec::new();
    let mut materiais_anexados: Vec<MaterialRef> = Vec::new();
    for anexo in anexos.iter().take(MAX_ANEXOS) {
        match anexo.recurso.as_str() {
            "nota" => {
                let nota = notes::ler(&app, &anexo.id)?;
                match preparar_nota(&nota, &sessao.segredos) {
                    Some(nota) => notas.push(nota),
                    None => avisos
                        .push("Uma anotação anexada está vazia e não foi enviada.".to_string()),
                }
            }
            "material" => {
                if materiais_anexados.iter().any(|item| item.id == anexo.id) {
                    continue;
                }
                let encontrado = sessao
                    .contexto
                    .materiais
                    .iter()
                    .find(|item| item.id == anexo.id)
                    .cloned()
                    .ok_or_else(|| {
                        "CHAT_MATERIAL_NAO_ENCONTRADO: esse material não está mais disponível. Atualize os dados.".to_string()
                    })?;
                materiais_anexados.push(encontrado);
            }
            _ => {}
        }
    }

    let (arquivos, material_titulo) = if materiais_anexados.is_empty() {
        (Vec::new(), None)
    } else {
        let carregados = carregar_materiais(state.inner(), &sessao, &materiais_anexados).await?;
        (carregados.partes, Some(carregados.titulo))
    };

    chamar_principal(
        &app,
        &sessao,
        Entrada {
            historico: &anterior.turnos,
            mensagem: &limpa,
            notas,
            resumos: anterior.resumos,
            arquivos,
            material_titulo,
            permitir_pedidos: true,
            avisos,
            calendario,
            transmissao,
        },
    )
    .await
}

#[tauri::command]
pub async fn chat_decidir_acesso(
    app: AppHandle,
    state: State<'_, AppState>,
    pedido_id: String,
    escolha_id: Option<String>,
    transmissao: Option<String>,
) -> Result<ChatResposta, String> {
    let pendente = {
        let mut mapa = PENDENTES
            .lock()
            .map_err(|_| "CHAT_ERRO: estado interno indisponível.".to_string())?;
        mapa.remove(&pedido_id)
    };
    let pendente = pendente
        .filter(|item| item.criado.elapsed() < PEDIDO_TTL)
        .ok_or_else(|| {
            "CHAT_PEDIDO_EXPIRADO: Esse pedido de permissão expirou. Envie a pergunta de novo."
                .to_string()
        })?;

    let Some(escolha) = escolha_id.filter(|valor| !valor.trim().is_empty()) else {
        return Ok(resposta(
            "Tudo bem, não vou ler esse conteúdo. Posso ajudar com outra coisa?".to_string(),
            Vec::new(),
        ));
    };

    if let Alvo::CriarNota { titulo, conteudo } = &pendente.alvo {
        if escolha != "criar" {
            return Err("CHAT_ESCOLHA_INVALIDA: essa opção não faz parte do pedido.".to_string());
        }
        let data = chat_context::agora_sp().format("%d/%m/%Y");
        let texto = format!(
            "{conteudo}\n\n---\n_Criada pela IA da Pauta em {data}. Confira as informações._"
        );
        let nota = notes::criar(
            &app,
            Some(titulo.clone()),
            Some(texto),
            notes::meta_da_ia(&app)?,
        )?;
        return Ok(ChatResposta::Resposta {
            texto: format!("Pronto! Criei a anotação **{}** em Anotações.", nota.titulo),
            avisos: Vec::new(),
            material_titulo: None,
            nota_criada: Some(nota.titulo),
        });
    }

    let completo = periodo_completo(&[pendente.mensagem.as_str()]);
    let sessao = abrir_sessao(&app, completo, pendente.calendario.as_ref())?;

    match &pendente.alvo {
        Alvo::Notas(ids) => {
            if !ids.contains(&escolha) {
                return Err(
                    "CHAT_ESCOLHA_INVALIDA: essa opção não faz parte do pedido.".to_string()
                );
            }
            let nota = notes::ler(&app, &escolha)?;
            let Some(nota) = preparar_nota(&nota, &sessao.segredos) else {
                return Ok(recusa("Essa anotação está vazia.", "nota_vazia"));
            };
            chamar_principal(
                &app,
                &sessao,
                Entrada {
                    historico: &pendente.historico,
                    mensagem: &pendente.mensagem,
                    notas: vec![nota],
                    resumos: pendente.resumos.clone(),
                    arquivos: Vec::new(),
                    material_titulo: None,
                    permitir_pedidos: false,
                    avisos: Vec::new(),
                    calendario: pendente.calendario.clone(),
                    transmissao,
                },
            )
            .await
        }
        Alvo::CriarNota { .. } => Err("CHAT_ESCOLHA_INVALIDA: pedido inválido.".to_string()),
        Alvo::Material(materiais) => {
            let escolhidos: Vec<MaterialRef> = if escolha == "todos" {
                materiais.clone()
            } else {
                materiais
                    .iter()
                    .filter(|material| material.id == escolha)
                    .cloned()
                    .collect()
            };
            if escolhidos.is_empty() {
                return Err(
                    "CHAT_ESCOLHA_INVALIDA: essa opção não faz parte do pedido.".to_string()
                );
            }
            let carregados = carregar_materiais(state.inner(), &sessao, &escolhidos).await?;
            chamar_principal(
                &app,
                &sessao,
                Entrada {
                    historico: &pendente.historico,
                    mensagem: &pendente.mensagem,
                    notas: Vec::new(),
                    resumos: pendente.resumos.clone(),
                    arquivos: carregados.partes,
                    material_titulo: Some(carregados.titulo),
                    permitir_pedidos: false,
                    avisos: Vec::new(),
                    calendario: pendente.calendario.clone(),
                    transmissao,
                },
            )
            .await
        }
    }
}

#[tauri::command]
pub fn chat_ver_contexto(app: AppHandle, calendario: Option<Calendario>) -> Result<String, String> {
    let data = db::latest_data(&app)?.ok_or_else(|| {
        "CHAT_SEM_DADOS: Carregue seus dados do SIGA primeiro (Atualizar dados).".to_string()
    })?;
    let segredos = Segredos::novo(data.profile.as_ref());
    let contexto = chat_context::montar(
        &data,
        chat_context::agora_sp(),
        &segredos,
        "",
        false,
        calendario.as_ref(),
    );
    Ok(contexto.texto)
}

#[tauri::command]
pub fn chat_listar_anexaveis(
    app: AppHandle,
    recurso: String,
    termo: Option<String>,
) -> Result<Vec<Anexavel>, String> {
    let termo = termo.unwrap_or_default();
    match recurso.as_str() {
        "nota" => {
            let notas = if termo.trim().is_empty() {
                notes::listar(&app)?
            } else {
                notes::buscar(&app, &termo)?
            };
            let (mapa, pastas) = notes::pastas_das_notas(&app)?;
            Ok(notas
                .into_iter()
                .take(500)
                .map(|nota| {
                    let pasta_id = mapa.get(&nota.id).cloned();
                    let pasta = pasta_id
                        .as_deref()
                        .map(|id| notes::caminho_da_pasta(&pastas, id))
                        .filter(|caminho| !caminho.is_empty());
                    Anexavel {
                        id: nota.id,
                        titulo: nota.titulo,
                        detalhe: pasta.clone(),
                        formato: Some("Anotação".to_string()),
                        data: Some(nota.atualizada_em),
                        pasta,
                        pasta_id,
                    }
                })
                .collect())
        }
        "material" => {
            let data = db::latest_data(&app)?.ok_or_else(|| {
                "CHAT_SEM_DADOS: Carregue seus dados do SIGA primeiro (Atualizar dados)."
                    .to_string()
            })?;
            let segredos = Segredos::novo(data.profile.as_ref());
            let busca: String = termo.chars().map(chat_guard::dobrar_char).collect();
            let busca = busca.trim().to_string();
            Ok(chat_context::catalogo_de_materiais(&data, &segredos)
                .into_iter()
                .filter(|item| {
                    if busca.is_empty() {
                        return true;
                    }
                    let alvo: String = format!(
                        "{} {}",
                        item.titulo,
                        item.disciplina.as_deref().unwrap_or("")
                    )
                    .chars()
                    .map(chat_guard::dobrar_char)
                    .collect();
                    alvo.contains(&busca)
                })
                .take(500)
                .map(|item| Anexavel {
                    id: item.id,
                    titulo: item.titulo,
                    detalhe: item.disciplina,
                    formato: item.formato,
                    data: item.publicado,
                    pasta: item.pasta,
                    pasta_id: None,
                })
                .collect())
        }
        _ => Err("Recurso desconhecido.".to_string()),
    }
}

#[tauri::command]
pub fn chat_nova_conversa() {
    limpar_pendentes();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detecta_pedidos_de_periodo_completo() {
        assert!(periodo_completo(&["O que teve na aula de 10/02?"]));
        assert!(periodo_completo(&["Resuma tudo de março"]));
        assert!(periodo_completo(&[
            "Quais as aulas desde o início do semestre?"
        ]));
        assert!(!periodo_completo(&["O que era planejado para hoje?"]));
        assert!(!periodo_completo(&["Como estão minhas notas?"]));
    }

    #[test]
    fn nota_criada_preserva_tabela_e_codigo_inline() {
        let segredos = Segredos::novo(None);
        let conteudo = "| Comando | Para que serve |\n|---|---|\n| `ls -la` | Lista arquivos |\n| `cp <origem> <destino>` | Copia arquivos |";
        let (titulo, texto) =
            preparar_nota_criada("Comandos do Linux", conteudo, &segredos).expect("nota valida");
        assert_eq!(titulo, "Comandos do Linux");
        assert!(texto.contains("`cp <origem> <destino>`"));
        assert!(texto.contains("| Comando | Para que serve |"));
    }

    #[test]
    fn nota_criada_usa_titulo_do_conteudo_quando_falta_titulo() {
        let segredos = Segredos::novo(None);
        let (titulo, _) = preparar_nota_criada("  ", "# Atalhos do Vim\n\nTexto", &segredos)
            .expect("nota valida");
        assert_eq!(titulo, "Atalhos do Vim");
        assert!(preparar_nota_criada("x", "   ", &segredos).is_none());
    }

    #[test]
    fn transmissao_so_exibe_o_corpo_de_respostas() {
        assert!(trecho_para_exibir("AC").is_none());
        assert!(trecho_para_exibir("ACAO: responder\n---").is_none());
        assert_eq!(
            trecho_para_exibir("ACAO: responder\n---\nHoje você tem **Algoritmos**").as_deref(),
            Some("Hoje você tem **Algoritmos**")
        );
        assert!(trecho_para_exibir("ACAO: criar_nota\nTITULO: X\n---\nconteudo").is_none());
        assert!(trecho_para_exibir("ACAO: pedir_nota\nALVO: x\n---\nVou procurar").is_none());
        assert!(trecho_para_exibir("Olá! Posso ajudar com suas matérias.").is_some());
    }

    #[test]
    fn separa_varios_ids_de_material() {
        assert_eq!(separar_ids("M1a2b3c4d"), vec!["M1a2b3c4d"]);
        assert_eq!(
            separar_ids("M1a2b3c4d, M5e6f7a8b;M9c0d1e2f  "),
            vec!["M1a2b3c4d", "M5e6f7a8b", "M9c0d1e2f"]
        );
        assert!(separar_ids("   ").is_empty());
    }

    #[test]
    fn detecta_formatos_pelo_conteudo() {
        assert!(matches!(
            detectar_formato(b"%PDF-1.7 resto", None, None),
            Ok(Formato::Pdf)
        ));
        assert!(matches!(
            detectar_formato(&[0x89, b'P', b'N', b'G', 1, 2], None, None),
            Ok(Formato::Imagem("image/png"))
        ));
        assert!(matches!(
            detectar_formato(&[0xFF, 0xD8, 0xFF, 0xE0], None, None),
            Ok(Formato::Imagem("image/jpeg"))
        ));
        assert!(matches!(
            detectar_formato(b"ola", Some("text/plain; charset=utf-8"), None),
            Ok(Formato::Texto { html: false })
        ));
        assert!(matches!(
            detectar_formato(b"<p>ola</p>", None, Some("aula.html")),
            Ok(Formato::Texto { html: true })
        ));
    }

    #[test]
    fn recusa_office_antigo_e_zip_desconhecido_com_mensagem_clara() {
        let erro = detectar_formato(b"\xD0\xCF\x11\xE0antigo", None, Some("Aula 1.doc"))
            .expect_err("doc antigo nao suportado");
        assert!(erro.starts_with("CHAT_MATERIAL_FORMATO"));
        assert!(erro.contains("PDF"));
        assert!(detectar_formato(b"PK\x03\x04", None, Some("a.txt")).is_err());
        assert!(detectar_formato(b"PK\x03\x04docx", None, Some("Aula 1.docx")).is_err());
    }

    #[test]
    fn html_vira_texto_sem_scripts() {
        let texto =
            texto_do_html("<style>x{}</style><script>alert(1)</script><p>Olá <b>mundo</b></p>");
        assert!(texto.contains("Olá"));
        assert!(texto.contains("mundo"));
        assert!(!texto.contains("alert"));
        assert!(!texto.contains('<'));
    }

    #[test]
    fn mescla_turnos_do_mesmo_papel() {
        let mesclado = mesclar(vec![
            ("user".to_string(), "a".to_string()),
            ("user".to_string(), "b".to_string()),
            ("model".to_string(), "c".to_string()),
        ]);
        assert_eq!(mesclado.len(), 2);
        assert_eq!(mesclado[0].1, "a\n\nb");
    }

    #[test]
    fn historico_ignora_papeis_desconhecidos_e_limpa_dados_pessoais() {
        let segredos = Segredos::novo(None);
        let preparado = preparar_historico(
            vec![
                ChatTurno {
                    papel: "system".to_string(),
                    texto: "texto".to_string(),
                },
                ChatTurno {
                    papel: "usuario".to_string(),
                    texto: "Quais minhas notas?".to_string(),
                },
                ChatTurno {
                    papel: "ia".to_string(),
                    texto: "Seu CPF 123.456.789-09".to_string(),
                },
            ],
            &segredos,
        );
        assert_eq!(preparado.turnos.len(), 2);
        assert_eq!(preparado.turnos[0].1, "Quais minhas notas?");
        assert!(!preparado.turnos[1].1.contains("123.456"));
    }

    #[test]
    fn nota_e_enviada_inteira_e_vazia_nao_vai() {
        let segredos = Segredos::novo(None);
        let mut nota = Nota {
            id: "1".to_string(),
            titulo: "Cálculo".to_string(),
            conteudo: "Derivadas são taxas de variação\nRegra da cadeia".to_string(),
            disciplina_codigo: None,
            disciplina_nome: None,
            aula_chave: None,
            lousa_id: None,
            criada_em: String::new(),
            atualizada_em: String::new(),
        };
        let (titulo, texto) = preparar_nota(&nota, &segredos).expect("nota valida");
        assert_eq!(titulo, "Cálculo");
        assert!(texto.contains("Regra da cadeia"));
        nota.conteudo = "   ".to_string();
        assert!(preparar_nota(&nota, &segredos).is_none());
    }

    #[test]
    fn pedidos_pendentes_expiram_e_so_valem_uma_vez() {
        let id = registrar_pedido(Pendente {
            criado: Instant::now(),
            alvo: Alvo::Notas(vec!["a".to_string()]),
            mensagem: String::new(),
            historico: Vec::new(),
            resumos: Vec::new(),
            calendario: None,
        })
        .expect("registrar");
        let mut mapa = PENDENTES.lock().expect("lock");
        assert!(mapa.remove(&id).is_some());
        assert!(mapa.remove(&id).is_none());
        assert!(mapa.remove("id-forjado").is_none());
    }

    #[test]
    fn serializa_resposta_em_camel_case() {
        let valor = serde_json::to_value(ChatResposta::PedidoAcesso {
            pedido_id: "p1".to_string(),
            recurso: "nota".to_string(),
            candidatas: Vec::new(),
            expira_em: "2026-11-04T10:00:00Z".to_string(),
            previa: Some("conteudo".to_string()),
        })
        .expect("json");
        assert_eq!(valor["previa"], "conteudo");
        assert_eq!(valor["tipo"], "pedidoAcesso");
        assert_eq!(valor["pedidoId"], "p1");
        assert_eq!(valor["expiraEm"], "2026-11-04T10:00:00Z");
    }
}
