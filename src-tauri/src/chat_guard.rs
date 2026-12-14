use crate::sections::StudentProfile;
use regex::Regex;
use std::sync::LazyLock;

const STOP_NOME: [&str; 15] = [
    "dos", "das", "dias", "campos", "costa", "rosa", "luz", "paz", "mar", "cruz", "flor", "vale",
    "pinto", "leite", "lobo",
];

#[derive(Clone, Debug)]
pub struct Segredos {
    pub tokens: Vec<String>,
    pub ra: Option<String>,
}

impl Segredos {
    pub fn novo(profile: Option<&StudentProfile>) -> Self {
        let mut tokens: Vec<String> = Vec::new();
        if let Some(nome) = profile.and_then(|item| item.name.as_deref()) {
            for palavra in nome.split_whitespace() {
                let dobrada: String = palavra
                    .chars()
                    .filter(|c| c.is_alphanumeric())
                    .map(dobrar_char)
                    .collect();
                if dobrada.chars().count() >= 3 && !STOP_NOME.contains(&dobrada.as_str()) {
                    tokens.push(dobrada);
                }
            }
        }
        tokens.sort();
        tokens.dedup();
        let ra = profile
            .and_then(|item| item.ra.as_deref())
            .map(|valor| {
                valor
                    .chars()
                    .filter(|c| c.is_alphanumeric())
                    .map(dobrar_char)
                    .collect::<String>()
            })
            .filter(|valor| valor.chars().count() >= 5);
        Segredos { tokens, ra }
    }
}

pub fn dobrar_char(c: char) -> char {
    let base = match c {
        'À'..='Å' | 'à'..='å' => 'a',
        'Ç' | 'ç' => 'c',
        'È'..='Ë' | 'è'..='ë' => 'e',
        'Ì'..='Ï' | 'ì'..='ï' => 'i',
        'Ñ' | 'ñ' => 'n',
        'Ò'..='Ö' | 'ò'..='ö' | 'Ø' | 'ø' => 'o',
        'Ù'..='Ü' | 'ù'..='ü' => 'u',
        'Ý' | 'ý' | 'ÿ' => 'y',
        _ => c,
    };
    base.to_lowercase().next().unwrap_or(base)
}

fn invisivel(c: char) -> bool {
    matches!(c as u32,
        0x00AD | 0x180E | 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x2064 | 0x2066..=0x2069
        | 0xFE00..=0xFE0F | 0xFEFF | 0xE0000..=0xE007F)
}

fn largura_total(c: char) -> char {
    match c as u32 {
        0xFF01..=0xFF5E => char::from_u32(c as u32 - 0xFEE0).unwrap_or(c),
        0x3000 => ' ',
        _ => c,
    }
}

pub fn normalizar(texto: &str) -> String {
    texto
        .chars()
        .filter(|c| !invisivel(*c))
        .map(largura_total)
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .collect::<String>()
        .trim()
        .to_string()
}

static RE_URL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?i)\b(?:https?://|www\.)[^\s<>"')\]]+"#).expect("regex url"));
static RE_EMAIL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}\b").expect("regex email")
});
static RE_CPF: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b").expect("regex cpf"));
static RE_TELEFONE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:\+?55\s?)?\(?\d{2}\)\s?9?\d{4}-?\d{4}|(?:\+?55\s?)?\b\d{2}\s?9?\d{4}-\d{4}\b")
        .expect("regex telefone")
});
static RE_NUMERO_LONGO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b\d{10,}\b").expect("regex numero longo"));

fn remover_nomes(texto: &str, tokens: &[String]) -> String {
    if tokens.is_empty() {
        return texto.to_string();
    }
    let original: Vec<char> = texto.chars().collect();
    let dobrado: Vec<char> = original.iter().map(|c| dobrar_char(*c)).collect();
    let mut marcado = vec![false; original.len()];
    for token in tokens {
        let alvo: Vec<char> = token.chars().collect();
        if alvo.is_empty() || alvo.len() > dobrado.len() {
            continue;
        }
        let mut i = 0;
        while i + alvo.len() <= dobrado.len() {
            if dobrado[i..i + alvo.len()] == alvo[..] {
                let antes = i == 0 || !dobrado[i - 1].is_alphanumeric();
                let fim = i + alvo.len();
                let depois = fim == dobrado.len() || !dobrado[fim].is_alphanumeric();
                if antes && depois {
                    for marca in marcado.iter_mut().take(fim).skip(i) {
                        *marca = true;
                    }
                    i = fim;
                    continue;
                }
            }
            i += 1;
        }
    }
    let mut saida = String::with_capacity(texto.len());
    let mut dentro = false;
    for (indice, caractere) in original.iter().enumerate() {
        if marcado[indice] {
            if !dentro {
                saida.push_str("[nome removido]");
                dentro = true;
            }
        } else {
            dentro = false;
            saida.push(*caractere);
        }
    }
    saida
}

fn remover_ra(texto: &str, ra: &str) -> String {
    let original: Vec<char> = texto.chars().collect();
    let dobrado: Vec<char> = original.iter().map(|c| dobrar_char(*c)).collect();
    let alvo: Vec<char> = ra.chars().collect();
    if alvo.is_empty() || alvo.len() > dobrado.len() {
        return texto.to_string();
    }
    let mut saida = String::with_capacity(texto.len());
    let mut i = 0;
    while i < original.len() {
        if i + alvo.len() <= dobrado.len() && dobrado[i..i + alvo.len()] == alvo[..] {
            saida.push_str("[dado removido]");
            i += alvo.len();
        } else {
            saida.push(original[i]);
            i += 1;
        }
    }
    saida
}

pub fn limpar(texto: &str, segredos: &Segredos) -> String {
    let mut atual = normalizar(texto);
    atual = RE_URL.replace_all(&atual, "[link removido]").into_owned();
    atual = RE_EMAIL.replace_all(&atual, "[dado removido]").into_owned();
    atual = RE_CPF.replace_all(&atual, "[dado removido]").into_owned();
    atual = RE_TELEFONE
        .replace_all(&atual, "[dado removido]")
        .into_owned();
    atual = RE_NUMERO_LONGO
        .replace_all(&atual, "[dado removido]")
        .into_owned();
    if let Some(ra) = segredos.ra.as_deref() {
        atual = remover_ra(&atual, ra);
    }
    remover_nomes(&atual, &segredos.tokens)
}

static RE_PROTEGIDO: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)```.*?```|`[^`\n]*`|\$\$.*?\$\$|\$[^$\n]+\$").expect("regex protegido")
});

fn consertar_trecho(trecho: &str) -> String {
    trecho
        .replace("\\r\\n", "\n")
        .replace("\\n", "\n")
        .replace("\\t", "    ")
        .replace("\\\"", "\"")
}

pub fn consertar_quebras(texto: &str) -> String {
    if !texto.contains("\\n") && !texto.contains("\\t") && !texto.contains("\\\"") {
        return texto.to_string();
    }
    let mut saida = String::with_capacity(texto.len());
    let mut ultimo = 0;
    for protegido in RE_PROTEGIDO.find_iter(texto) {
        saida.push_str(&consertar_trecho(&texto[ultimo..protegido.start()]));
        saida.push_str(protegido.as_str());
        ultimo = protegido.end();
    }
    saida.push_str(&consertar_trecho(&texto[ultimo..]));
    saida
}

#[derive(Debug, Default)]
pub struct Cabecalho {
    pub campos: Vec<(String, String)>,
    pub corpo: String,
    pub fechado: bool,
}

impl Cabecalho {
    pub fn campo(&self, nome: &str) -> Option<String> {
        self.campos
            .iter()
            .find(|(chave, _)| chave == nome)
            .map(|(_, valor)| valor.trim().to_string())
            .filter(|valor| !valor.is_empty())
    }
}

const CHAVES_DO_CABECALHO: [&str; 4] = ["ESCOPO", "ACAO", "ALVO", "TITULO"];

fn chave_normalizada(texto: &str) -> String {
    texto
        .trim()
        .chars()
        .map(dobrar_char)
        .collect::<String>()
        .to_uppercase()
}

fn parece_comeco_de_cabecalho(linha: &str) -> bool {
    match linha.split_once(':') {
        Some((chave, _)) => CHAVES_DO_CABECALHO.contains(&chave_normalizada(chave).as_str()),
        None => {
            let parcial = chave_normalizada(linha);
            CHAVES_DO_CABECALHO
                .iter()
                .any(|chave| chave.starts_with(&parcial))
        }
    }
}

fn analisar_cabecalho(texto: &str, completo: bool) -> Cabecalho {
    let linhas: Vec<&str> = texto.lines().collect();
    let mut campos: Vec<(String, String)> = Vec::new();
    let mut indice = 0;
    while indice < linhas.len() && indice < 10 {
        let linha = linhas[indice].trim();
        if linha.is_empty() {
            indice += 1;
            continue;
        }
        let terminada = completo || indice + 1 < linhas.len() || texto.ends_with('\n');
        if !terminada {
            if parece_comeco_de_cabecalho(linha) || linha == "---" || linha == "--" || linha == "-"
            {
                return Cabecalho {
                    campos,
                    corpo: String::new(),
                    fechado: false,
                };
            }
            break;
        }
        if linha == "---" {
            return Cabecalho {
                campos,
                corpo: linhas[indice + 1..].join("\n").trim().to_string(),
                fechado: true,
            };
        }
        let Some((chave, valor)) = linha.split_once(':') else {
            break;
        };
        let chave = chave_normalizada(chave);
        if !CHAVES_DO_CABECALHO.contains(&chave.as_str()) {
            break;
        }
        campos.push((chave, valor.trim().to_string()));
        indice += 1;
    }
    if campos.is_empty() {
        return Cabecalho {
            campos,
            corpo: texto.trim().to_string(),
            fechado: true,
        };
    }
    let fechado = completo || indice < linhas.len();
    Cabecalho {
        campos,
        corpo: linhas[indice.min(linhas.len())..]
            .join("\n")
            .trim()
            .to_string(),
        fechado,
    }
}

pub fn separar_cabecalho(texto: &str) -> Cabecalho {
    analisar_cabecalho(texto, true)
}

pub fn separar_cabecalho_parcial(texto: &str) -> Cabecalho {
    analisar_cabecalho(texto, false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segredos() -> Segredos {
        let perfil = StudentProfile {
            name: Some("Maria Fernanda Albuquerque Dias".to_string()),
            ra: Some("1234567890123".to_string()),
            status: None,
            course: None,
            shift: None,
            unit: None,
            indexes: Vec::new(),
        };
        Segredos::novo(Some(&perfil))
    }

    #[test]
    fn limpa_dados_pessoais_do_texto() {
        let segredos = segredos();
        let texto = "Aluna Maria Fernanda, CPF 123.456.789-09, RA 1234567890123, \
                     e-mail maria@exemplo.com, tel (11) 91234-5678, site https://exemplo.com/x";
        let limpo = limpar(texto, &segredos);
        for proibido in [
            "Maria",
            "Fernanda",
            "123.456.789-09",
            "1234567890123",
            "maria@exemplo.com",
            "91234-5678",
            "exemplo.com",
        ] {
            assert!(!limpo.contains(proibido), "vazou {proibido}: {limpo}");
        }
    }

    #[test]
    fn nome_com_acento_e_caixa_diferente_e_removido() {
        let segredos = segredos();
        let limpo = limpar("FERNANDA e albuquerque entregaram", &segredos);
        assert!(!limpo.to_lowercase().contains("fernanda"));
        assert!(!limpo.to_lowercase().contains("albuquerque"));
        assert!(limpo.contains("entregaram"));
    }

    #[test]
    fn nao_remove_palavra_comum_que_e_sobrenome() {
        let segredos = segredos();
        let limpo = limpar("Faltam 3 dias para a prova", &segredos);
        assert!(limpo.contains("dias"));
    }

    #[test]
    fn conserta_quebras_de_linha_escritas_como_texto() {
        let entrada = "Olá!\\n\\n- item um\\n- item dois";
        assert_eq!(consertar_quebras(entrada), "Olá!\n\n- item um\n- item dois");
    }

    #[test]
    fn nao_mexe_em_latex_nem_em_codigo() {
        let entrada =
            "Se $a \\neq b$ e $$\\nu = 1$$ use `printf(\"\\n\")`.\\n```c\nputs(\"a\\n\");\n```";
        let saida = consertar_quebras(entrada);
        assert!(saida.contains("$a \\neq b$"));
        assert!(saida.contains("$$\\nu = 1$$"));
        assert!(saida.contains("`printf(\"\\n\")`"));
        assert!(saida.contains("puts(\"a\\n\");"));
        assert!(saida.contains(".\n```c"));
    }

    #[test]
    fn separa_cabecalho_e_corpo() {
        let cab = separar_cabecalho(
            "ACAO: criar_nota\nTITULO: Comandos\n---\n| a | b |\n|---|---|\n| 1 | 2 |",
        );
        assert_eq!(cab.campo("ACAO").as_deref(), Some("criar_nota"));
        assert_eq!(cab.campo("TITULO").as_deref(), Some("Comandos"));
        assert!(cab.corpo.starts_with("| a | b |"));
        assert!(cab.corpo.contains("|---|---|"));
    }

    #[test]
    fn cabecalho_aceita_acento_caixa_e_ausencia_de_separador() {
        let cab = separar_cabecalho("Ação: responder\n\nTexto da resposta");
        assert_eq!(cab.campo("ACAO").as_deref(), Some("responder"));
        assert_eq!(cab.corpo, "Texto da resposta");
    }

    #[test]
    fn cabecalho_parcial_espera_a_linha_terminar() {
        assert!(!separar_cabecalho_parcial("AC").fechado);
        assert!(!separar_cabecalho_parcial("ACAO: respon").fechado);
        assert!(!separar_cabecalho_parcial("ACAO: responder\n---").fechado);
        let pronto = separar_cabecalho_parcial("ACAO: responder\n---\nOlá");
        assert!(pronto.fechado);
        assert_eq!(pronto.corpo, "Olá");
        assert_eq!(pronto.campo("ACAO").as_deref(), Some("responder"));
    }

    #[test]
    fn cabecalho_parcial_reconhece_texto_sem_cabecalho() {
        let sem = separar_cabecalho_parcial("Olá! Posso aj");
        assert!(sem.fechado);
        assert_eq!(sem.corpo, "Olá! Posso aj");
    }

    #[test]
    fn sem_cabecalho_o_texto_inteiro_e_o_corpo() {
        let cab = separar_cabecalho("Olá, tudo bem?\nPosso ajudar.");
        assert!(cab.campos.is_empty());
        assert_eq!(cab.corpo, "Olá, tudo bem?\nPosso ajudar.");
        let titulo = separar_cabecalho("Resumo: matrizes são tabelas");
        assert!(titulo.campos.is_empty());
    }
}
