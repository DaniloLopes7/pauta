use regex::Regex;
use std::collections::HashMap;
use std::io::{Cursor, Read};
use std::sync::LazyLock;
use zip::ZipArchive;

const MAX_ENTRADA: u64 = 24 * 1024 * 1024;
const MAX_LINHAS_PLANILHA: usize = 2000;

type Arquivo<'a> = ZipArchive<Cursor<&'a [u8]>>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tipo {
    Docx,
    Pptx,
    Xlsx,
}

impl Tipo {
    pub fn rotulo(self) -> &'static str {
        match self {
            Tipo::Docx => "documento do Word",
            Tipo::Pptx => "apresentação do PowerPoint",
            Tipo::Xlsx => "planilha do Excel",
        }
    }
}

static RE_DOCX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?s)<w:t(?:\s[^>]*)?>(.*?)</w:t>|(</w:p>)|(<w:tab\s*/>)|(<w:br\s*/>)|(</w:tc>)|(</w:tr>)",
    )
    .expect("regex docx")
});
static RE_PPTX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)<a:t(?:\s[^>]*)?>(.*?)</a:t>|(</a:p>)|(<a:tab\s*/>)|(<a:br\s*/>)")
        .expect("regex pptx")
});
static RE_SI: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<si>(.*?)</si>").expect("regex si"));
static RE_T: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<t(?:\s[^>]*)?>(.*?)</t>").expect("regex t"));
static RE_LINHA: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<row\b[^>]*>(.*?)</row>").expect("regex linha"));
static RE_CELULA: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<c\b([^>]*?)(?:/>|>(.*?)</c>)").expect("regex celula"));
static RE_TIPO_CELULA: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"\bt="(\w+)""#).expect("regex tipo celula"));
static RE_VALOR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)<v>(.*?)</v>").expect("regex valor"));
static RE_PLANILHA: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"<sheet\b[^>]*?\bname="([^"]*)""#).expect("regex nome da planilha")
});
static RE_ENTIDADE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);").expect("regex entidade")
});
static RE_NUMERO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(\d+)\.xml$").expect("regex numero"));
static RE_QUEBRAS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\n{3,}").expect("regex quebras"));

fn abrir(bytes: &[u8]) -> Option<Arquivo<'_>> {
    ZipArchive::new(Cursor::new(bytes)).ok()
}

pub fn detectar(bytes: &[u8]) -> Option<Tipo> {
    let arquivo = abrir(bytes)?;
    let mut docx = false;
    let mut pptx = false;
    let mut xlsx = false;
    for nome in arquivo.file_names() {
        match nome {
            "word/document.xml" => docx = true,
            "ppt/presentation.xml" => pptx = true,
            "xl/workbook.xml" => xlsx = true,
            _ => {}
        }
    }
    if docx {
        Some(Tipo::Docx)
    } else if pptx {
        Some(Tipo::Pptx)
    } else if xlsx {
        Some(Tipo::Xlsx)
    } else {
        None
    }
}

fn ler(arquivo: &mut Arquivo<'_>, nome: &str) -> Option<String> {
    let entrada = arquivo.by_name(nome).ok()?;
    let mut bytes = Vec::new();
    entrada.take(MAX_ENTRADA).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn numero_do_arquivo(nome: &str) -> u64 {
    RE_NUMERO
        .captures(nome)
        .and_then(|captura| captura[1].parse().ok())
        .unwrap_or(0)
}

fn arquivos_numerados(arquivo: &Arquivo<'_>, prefixo: &str) -> Vec<String> {
    let mut nomes: Vec<String> = arquivo
        .file_names()
        .filter(|nome| nome.starts_with(prefixo) && nome.ends_with(".xml"))
        .map(str::to_string)
        .collect();
    nomes.sort_by_key(|nome| numero_do_arquivo(nome));
    nomes
}

fn decodificar(texto: &str) -> String {
    RE_ENTIDADE
        .replace_all(texto, |captura: &regex::Captures| {
            let entidade = &captura[1];
            match entidade {
                "amp" => "&".to_string(),
                "lt" => "<".to_string(),
                "gt" => ">".to_string(),
                "quot" => "\"".to_string(),
                "apos" => "'".to_string(),
                _ => {
                    let codigo = if let Some(hex) = entidade.strip_prefix("#x") {
                        u32::from_str_radix(hex, 16).ok()
                    } else {
                        entidade[1..].parse::<u32>().ok()
                    };
                    codigo
                        .and_then(char::from_u32)
                        .map(String::from)
                        .unwrap_or_default()
                }
            }
        })
        .into_owned()
}

fn texto_das_tags(xml: &str) -> String {
    RE_T.captures_iter(xml)
        .map(|captura| decodificar(&captura[1]))
        .collect()
}

fn extrair_marcado(xml: &str, regex: &Regex, celula: bool) -> String {
    let mut saida = String::new();
    for captura in regex.captures_iter(xml) {
        if let Some(texto) = captura.get(1) {
            saida.push_str(&decodificar(texto.as_str()));
        } else if captura.get(2).is_some() {
            saida.push('\n');
        } else if captura.get(3).is_some() {
            saida.push('\t');
        } else if captura.get(4).is_some() {
            saida.push('\n');
        } else if celula && captura.get(5).is_some() {
            saida.push_str(" | ");
        } else if celula && captura.get(6).is_some() {
            saida.push('\n');
        }
    }
    saida
}

fn extrair_docx(arquivo: &mut Arquivo<'_>, limite: usize) -> String {
    let mut saida = String::new();
    let mut partes = vec!["word/document.xml".to_string()];
    for nome in ["word/footnotes.xml", "word/endnotes.xml"] {
        partes.push(nome.to_string());
    }
    for nome in partes {
        if let Some(xml) = ler(arquivo, &nome) {
            let texto = extrair_marcado(&xml, &RE_DOCX, true);
            if !texto.trim().is_empty() {
                if !saida.is_empty() {
                    saida.push_str("\n\nNotas de rodapé:\n");
                }
                saida.push_str(&texto);
            }
        }
        if saida.len() > limite {
            break;
        }
    }
    saida.replace("\n | ", " | ")
}

fn so_digitos(texto: &str) -> bool {
    texto.trim().chars().all(|c| c.is_ascii_digit())
}

fn extrair_pptx(arquivo: &mut Arquivo<'_>, limite: usize) -> String {
    let mut saida = String::new();
    let lamina_notas: HashMap<u64, String> = arquivos_numerados(arquivo, "ppt/notesSlides/")
        .into_iter()
        .map(|nome| (numero_do_arquivo(&nome), nome))
        .collect();
    for nome in arquivos_numerados(arquivo, "ppt/slides/") {
        let numero = numero_do_arquivo(&nome);
        let Some(xml) = ler(arquivo, &nome) else {
            continue;
        };
        let texto = extrair_marcado(&xml, &RE_PPTX, false);
        let notas = lamina_notas
            .get(&numero)
            .and_then(|caminho| ler(arquivo, caminho))
            .map(|xml| extrair_marcado(&xml, &RE_PPTX, false))
            .filter(|texto| !texto.trim().is_empty() && !so_digitos(texto));
        if texto.trim().is_empty() && notas.is_none() {
            continue;
        }
        saida.push_str(&format!("## Slide {numero}\n{}\n", texto.trim()));
        if let Some(notas) = notas {
            saida.push_str(&format!("Notas do apresentador: {}\n", notas.trim()));
        }
        saida.push('\n');
        if saida.len() > limite {
            break;
        }
    }
    saida
}

fn textos_compartilhados(arquivo: &mut Arquivo<'_>) -> Vec<String> {
    let Some(xml) = ler(arquivo, "xl/sharedStrings.xml") else {
        return Vec::new();
    };
    RE_SI
        .captures_iter(&xml)
        .map(|captura| texto_das_tags(&captura[1]))
        .collect()
}

fn valor_da_celula(atributos: &str, miolo: &str, compartilhados: &[String]) -> Option<String> {
    let tipo = RE_TIPO_CELULA
        .captures(atributos)
        .map(|captura| captura[1].to_string())
        .unwrap_or_default();
    let valor = RE_VALOR
        .captures(miolo)
        .map(|captura| decodificar(&captura[1]));
    let texto = match tipo.as_str() {
        "s" => compartilhados
            .get(valor?.trim().parse::<usize>().ok()?)?
            .clone(),
        "inlineStr" => texto_das_tags(miolo),
        "b" => if valor?.trim() == "1" {
            "verdadeiro"
        } else {
            "falso"
        }
        .to_string(),
        "e" => return None,
        _ => valor?,
    };
    let texto = texto.replace(['\r', '\n', '\t'], " ");
    let texto = texto.trim();
    (!texto.is_empty()).then(|| texto.to_string())
}

fn extrair_xlsx(arquivo: &mut Arquivo<'_>, limite: usize) -> String {
    let compartilhados = textos_compartilhados(arquivo);
    let nomes: Vec<String> = ler(arquivo, "xl/workbook.xml")
        .map(|xml| {
            RE_PLANILHA
                .captures_iter(&xml)
                .map(|captura| decodificar(&captura[1]))
                .collect()
        })
        .unwrap_or_default();
    let planilhas = arquivos_numerados(arquivo, "xl/worksheets/sheet");
    let mut saida = String::new();
    for (indice, caminho) in planilhas.iter().enumerate() {
        let Some(xml) = ler(arquivo, caminho) else {
            continue;
        };
        let titulo = if nomes.len() == planilhas.len() {
            nomes[indice].clone()
        } else {
            format!("Planilha {}", indice + 1)
        };
        let mut linhas: Vec<String> = Vec::new();
        for linha in RE_LINHA.captures_iter(&xml) {
            let celulas: Vec<String> = RE_CELULA
                .captures_iter(&linha[1])
                .filter_map(|celula| {
                    let miolo = celula.get(2).map(|m| m.as_str()).unwrap_or("");
                    valor_da_celula(&celula[1], miolo, &compartilhados)
                })
                .collect();
            if !celulas.is_empty() {
                linhas.push(celulas.join("\t"));
            }
            if linhas.len() >= MAX_LINHAS_PLANILHA {
                break;
            }
        }
        if linhas.is_empty() {
            continue;
        }
        saida.push_str(&format!("## {titulo}\n{}\n\n", linhas.join("\n")));
        if saida.len() > limite {
            break;
        }
    }
    saida
}

fn normalizar(texto: &str) -> String {
    let linhas: Vec<&str> = texto.lines().map(str::trim_end).collect();
    let junto = linhas.join("\n");
    RE_QUEBRAS.replace_all(junto.trim(), "\n\n").into_owned()
}

pub fn extrair(bytes: &[u8], tipo: Tipo, limite: usize) -> Result<String, String> {
    let mut arquivo = abrir(bytes).ok_or_else(|| {
        "CHAT_MATERIAL_FORMATO: Não consegui abrir esse arquivo do Office. Salve como PDF para eu poder ler."
            .to_string()
    })?;
    let limite_bruto = limite.saturating_mul(4);
    let bruto = match tipo {
        Tipo::Docx => extrair_docx(&mut arquivo, limite_bruto),
        Tipo::Pptx => extrair_pptx(&mut arquivo, limite_bruto),
        Tipo::Xlsx => extrair_xlsx(&mut arquivo, limite_bruto),
    };
    let texto = normalizar(&bruto);
    if texto.is_empty() {
        return Err(format!(
            "CHAT_MATERIAL_VAZIO: Não encontrei texto nesse(a) {} (pode ter só imagens). Salve como PDF para eu poder ler.",
            tipo.rotulo()
        ));
    }
    Ok(texto)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn montar(arquivos: &[(&str, &str)]) -> Vec<u8> {
        let mut escritor = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let opcoes =
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        for (nome, conteudo) in arquivos {
            escritor.start_file(*nome, opcoes).expect("iniciar arquivo");
            escritor
                .write_all(conteudo.as_bytes())
                .expect("escrever arquivo");
        }
        escritor.finish().expect("fechar zip").into_inner()
    }

    #[test]
    fn docx_extrai_paragrafos_tabelas_e_entidades() {
        let bytes = montar(&[(
            "word/document.xml",
            r#"<w:document><w:body>
            <w:p><w:r><w:t>Programa &amp; Ementa</w:t></w:r></w:p>
            <w:p><w:r><w:t xml:space="preserve">Unidade </w:t></w:r><w:r><w:t>1</w:t></w:r></w:p>
            <w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
            </w:body></w:document>"#,
        )]);
        assert_eq!(detectar(&bytes), Some(Tipo::Docx));
        let texto = extrair(&bytes, Tipo::Docx, 10_000).expect("docx");
        assert!(texto.contains("Programa & Ementa"));
        assert!(texto.contains("Unidade 1"));
        assert!(texto.contains("A | B"));
    }

    #[test]
    fn pptx_ordena_slides_pelo_numero_e_inclui_notas() {
        let bytes = montar(&[
            ("ppt/presentation.xml", "<p:presentation/>"),
            (
                "ppt/slides/slide10.xml",
                "<p:sld><a:p><a:r><a:t>Dez</a:t></a:r></a:p></p:sld>",
            ),
            (
                "ppt/slides/slide2.xml",
                "<p:sld><a:p><a:r><a:t>Dois</a:t></a:r></a:p><a:p><a:r><a:t>Linha</a:t></a:r></a:p></p:sld>",
            ),
            (
                "ppt/notesSlides/notesSlide2.xml",
                "<p:notes><a:p><a:r><a:t>Cai na prova</a:t></a:r></a:p></p:notes>",
            ),
        ]);
        assert_eq!(detectar(&bytes), Some(Tipo::Pptx));
        let texto = extrair(&bytes, Tipo::Pptx, 10_000).expect("pptx");
        let dois = texto.find("## Slide 2").expect("slide 2");
        let dez = texto.find("## Slide 10").expect("slide 10");
        assert!(dois < dez);
        assert!(texto.contains("Dois\nLinha"));
        assert!(texto.contains("Notas do apresentador: Cai na prova"));
    }

    #[test]
    fn xlsx_le_textos_compartilhados_numeros_e_nomes() {
        let bytes = montar(&[
            (
                "xl/workbook.xml",
                r#"<workbook><sheets><sheet name="Notas" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
            ),
            (
                "xl/sharedStrings.xml",
                "<sst><si><t>Aluno</t></si><si><r><t>Nota </t></r><r><t>final</t></r></si></sst>",
            ),
            (
                "xl/worksheets/sheet1.xml",
                r#"<worksheet><sheetData>
                <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
                <row r="2"><c r="A2" t="inlineStr"><is><t>Ana</t></is></c><c r="B2"><v>9.5</v></c><c r="C2"/></row>
                </sheetData></worksheet>"#,
            ),
        ]);
        assert_eq!(detectar(&bytes), Some(Tipo::Xlsx));
        let texto = extrair(&bytes, Tipo::Xlsx, 10_000).expect("xlsx");
        assert!(texto.starts_with("## Notas"));
        assert!(texto.contains("Aluno\tNota final"));
        assert!(texto.contains("Ana\t9.5"));
    }

    #[test]
    fn arquivo_sem_texto_e_zip_invalido_dao_mensagem_clara() {
        let vazio = montar(&[
            ("ppt/presentation.xml", "<p/>"),
            ("ppt/slides/slide1.xml", "<p/>"),
        ]);
        let erro = extrair(&vazio, Tipo::Pptx, 1000).expect_err("sem texto");
        assert!(erro.starts_with("CHAT_MATERIAL_VAZIO"));
        let erro = extrair(b"PK\x03\x04lixo", Tipo::Docx, 1000).expect_err("zip invalido");
        assert!(erro.starts_with("CHAT_MATERIAL_FORMATO"));
        assert_eq!(detectar(&montar(&[("a.txt", "oi")])), None);
    }

    #[test]
    fn entidades_numericas_sao_decodificadas() {
        assert_eq!(decodificar("a&#233;b&#x41;&lt;"), "aébA<");
    }
}
