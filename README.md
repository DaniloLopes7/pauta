<div align="center">

<img src="docs/readme/hero.svg" alt="Pauta: cliente não oficial do SIGA Alunos do Centro Paula Souza" width="100%" />

<br /><br />

<a href="https://pauta-download.vercel.app"><b>BAIXAR</b></a>
&nbsp;&nbsp;/&nbsp;&nbsp;
<a href="#começando"><b>COMEÇAR</b></a>
&nbsp;&nbsp;/&nbsp;&nbsp;
<a href="AGENTS.md"><b>GUIA DO PROJETO</b></a>

<br /><br />

<img src="https://img.shields.io/badge/versão-2.9.0-1D1D1F?style=flat-square" alt="Versão 2.9.0" />
<img src="https://img.shields.io/badge/Linux%20·%20Windows%20·%20macOS%20·%20Android-1D1D1F?style=flat-square" alt="Plataformas" />
<img src="https://img.shields.io/badge/dados-100%25%20locais-C2410C?style=flat-square" alt="Dados 100% locais" />
<img src="https://img.shields.io/badge/projeto-não%20oficial-8A8A8E?style=flat-square" alt="Projeto não oficial" />

</div>

<br />

<img src="docs/readme/t-sobre.svg" alt="Sobre" width="100%" />

<div align="center">

### Olá, este é o Pauta.<br />O SIGA do jeito que o aluno da Fatec precisa.

</div>

O **Pauta** é um aplicativo desktop e mobile, **não oficial**, para o SIGA Alunos do Centro Paula Souza. Você entra com a sua própria conta, no site real do SIGA, e o app organiza o que importa no dia a dia: quanto ainda dá para faltar, quando é a próxima aula, qual entrega vem aí, o que o professor publicou e como estão as notas.

O app é **local-first**. Não existe backend próprio, telemetria, analytics nem sincronização em nuvem. As páginas do SIGA são baixadas e lidas no próprio aparelho, os dados ficam num banco SQLite local e os cookies de sessão vão para o cofre de senhas do sistema. As integrações com o Google (Calendar e IA) são opcionais e só funcionam com a conta e a chave do próprio aluno.

> O Pauta não tem nenhum vínculo com o Centro Paula Souza.

<img src="docs/readme/numeros.svg" alt="0 servidores, 6 seções do SIGA por atualização, 30 minutos entre atualizações, 112 testes em Rust" width="100%" />

<img src="docs/readme/t-recursos.svg" alt="Recursos" width="100%" />

<img src="docs/readme/recursos.svg" alt="Agenda, Faltas, Notas, Materiais, Anotações e Chat com IA" width="100%" />

<div align="center">

**Início**<br />
<sub>Próxima aula, faltas, entregas, semana e o cartão “Precisa de atenção”</sub>

**Agenda**<br />
<sub>Aulas e compromissos do dia, entregas previstas e calendário do semestre</sub>

**Faltas**<br />
<sub>Total, limite de 25% por matéria, quanto ainda resta e frequência</sub>

**Notas**<br />
<sub>Médias, avaliações, próxima avaliação e histórico escolar</sub>

**Materiais**<br />
<sub>Arquivos e aulas por matéria, com download para usar sem internet</sub>

**Anotações**<br />
<sub>Editor Markdown com árvore de pastas, busca FTS5, importação e exportação</sub>

**Foto da lousa**<br />
<sub>A foto é limpa no aparelho e transcrita pela IA do Google (só no computador)</sub>

**Chat com a IA**<br />
<sub>Perguntas sobre aulas, prazos e materiais, com permissão por pedido</sub>

**Integrações**<br />
<sub>Exporta aulas e prazos para o Google Calendar e importa os seus compromissos</sub>

**Configurações**<br />
<sub>Tema Claro, Escuro ou Automático, alto contraste, página inicial e avisos</sub>

</div>

Além das telas: atualização automática a cada 30 minutos, notificações quando muda nota, falta, horário, material ou conteúdo de aula, login assistido com e-mail e senha no desktop (beta) e, para o 1º semestre de Ciência de Dados, a agenda pública da turma mesclada à Agenda.

<img src="docs/readme/t-fluxo.svg" alt="Fluxo" width="100%" />

<img src="docs/readme/fluxo.svg" alt="Login no SIGA, cookies no cofre, coleta das seis seções, leitura do HTML, snapshot no SQLite e interface React" width="100%" />

1. **Login no SIGA.** O app abre o site real do SIGA numa janela própria. O aluno entra pela Microsoft como faria no navegador. No desktop há também o login assistido, que conduz a página da Microsoft numa janela escondida e mostra na tela do app o código ou o número do Authenticator.
2. **Cookies no cofre.** A cada ~900 ms o app lê os cookies da janela, aplica só os do domínio do SIGA em memória e testa a sessão. Só quando o teste confirma o login os cookies são gravados no cofre do sistema (`keyring`). A senha nunca vai para disco, log ou evento.
3. **Coleta das seis seções.** Com um único mutex (`SIGA_IO`) segurando o acesso, o backend navega em sequência por perfil, notas, faltas, horário, histórico e disciplinas. Cada falha vira um item em `errors[]` e o resto continua.
4. **Leitura do HTML.** O SIGA usa GeneXus: cada clique é um POST com o estado `GXState` cifrado em **AES-128-CBC**. `scrape.rs` reproduz isso e `sections.rs` transforma o HTML em `StudentData` com `scraper`.
5. **Snapshot no SQLite.** Cada carga vira um snapshot em `meu-siga.db`. O diff com o anterior gera as mudanças (nota publicada, falta lançada, material novo) que viram notificação.
6. **Interface React.** O frontend recebe os dados por IPC e deriva tudo o que mostra (limite de faltas, semestre, prazos projetados, médias) em `lib/academic.ts`.

Ao abrir, o app mostra o último snapshot na hora e renova a sessão em segundo plano, sem abrir janela. Se o SIGA não aceitar mais a sessão, os cookies são apagados e o app pede login de novo.

<img src="docs/readme/t-arquitetura.svg" alt="Arquitetura" width="100%" />

<img src="docs/readme/arquitetura.svg" alt="Interface React conversa por IPC com o backend em Rust, que acessa SIGA, Google Calendar, Google IA e o armazenamento do aparelho" width="100%" />

<div align="center">

**Tauri 2**<br /><sub>Shell desktop e mobile</sub>

**React 19 · TypeScript 6 · Vite 8**<br /><sub>Interface em CSS puro, temas por variáveis</sub>

**Rust edition 2024**<br /><sub>Backend, rede, banco, criptografia</sub>

**reqwest + scraper**<br /><sub>HTTP com rustls e parser do HTML do SIGA</sub>

**SQLite (rusqlite, WAL)**<br /><sub>Dados acadêmicos, anotações e busca FTS5</sub>

**CodeMirror 6 + KaTeX**<br /><sub>Editor Markdown e fórmulas</sub>

</div>

### Módulos do backend

| Módulo | Responsabilidade |
|---|---|
| `session.rs` | Estado da sessão, cookies, cofre do sistema e teste de sessão |
| `login.rs` · `login_assist.rs` | Janela de login, captura de cookies, renovação e login assistido |
| `scrape.rs` | Cliente GXState (AES-128-CBC), POST e GET no SIGA |
| `sections.rs` | Orquestra as seis seções e converte o HTML em `StudentData` |
| `db.rs` | Snapshots, diff entre cargas e cache |
| `notes.rs` | Anotações, pastas, busca FTS5 e arquivos `.md` |
| `lousa.rs` · `lousa/` | Validação, limpeza da foto (EXIF, cantos, homografia) e fila |
| `chat.rs` · `chat_context.rs` · `chat_guard.rs` | Chat com a IA, contexto por lista branca e limpeza de dados pessoais |
| `gemini.rs` · `google_ia.rs` | Cliente do Gemini com streaming e retentativas, cofre da chave |
| `google_calendar.rs` · `agenda_curso.rs` | OAuth 2.0 com PKCE, exportação e importação de calendários |
| `download.rs` · `office.rs` | Materiais e extração de texto de docx, pptx e xlsx |
| `notifications.rs` · `privacy.rs` | Avisos de mudança e “Sair e apagar dados locais” |

### Decisões que valem para todo o código

- **Sem estado global externo.** `App.tsx` é dono do estado e a navegação é um `useState`. Não há router, Redux nem Zustand.
- **Contrato espelhado.** Structs Rust usam `camelCase` na serialização e `src/types.ts` repete os mesmos nomes.
- **Erros em português.** Mensagens de backend e de interface são em pt-BR.
- **Bundle enxuto.** CSS puro, sem Tailwind, shadcn ou bibliotecas de ícones.

<img src="docs/readme/t-privacidade.svg" alt="Privacidade" width="100%" />

<div align="center">

### Os dados do aluno ficam com o aluno.

</div>

| Dado | Onde fica |
|---|---|
| Notas, faltas, horário, histórico e materiais | `meu-siga.db` (SQLite local) |
| Anotações e fotos da lousa | `notas.db`, `notas/` e `lousa/` na pasta de dados do app |
| Cookies do SIGA, tokens do Google e chave da IA | Cofre do sistema (`keyring`) ou keystore do Android |
| Conversa do chat | Só na memória, nunca em disco |
| Materiais baixados | Pasta `Pauta` dentro de Downloads |

- **Sem servidor intermediário.** O app fala direto com o SIGA e, se o aluno quiser, com o Google.
- **Chat com minimização no backend.** O contexto é montado por lista branca a partir do último snapshot. Nome, RA, CPF, professores e links nunca são enviados, e todo texto livre passa por uma limpeza de dados pessoais. Um teste em Rust protege essa regra.
- **Anotações e materiais só com permissão.** A IA pede, o aluno libera item por item. Materiais são baixados em memória e não tocam o disco.
- **Foto da lousa limpa antes de sair.** Só a imagem tratada e reduzida vai para o Google.
- **Um botão para tudo.** “Sair e apagar dados locais” limpa sessão, banco, downloads e credenciais do Google. As anotações são preservadas e têm a sua própria ação de apagar.

A política de segurança da janela (CSP) bloqueia `unsafe-eval`, objetos e frames externos.

<img src="docs/readme/t-comecando.svg" alt="Começando" width="100%" />

<a id="começando"></a>

### Só a interface, com dados fictícios

Não precisa de Rust, conta nem rede.

```bash
npm install
npm run dev:mock
```

Abra `http://localhost:1420/#demo`. O login fictício leva uns 2 segundos.

### App completo

Pré-requisitos: Node.js 20+, Rust (`rustup`) e as [dependências do Tauri 2](https://v2.tauri.app/start/prerequisites/) do seu sistema. No Ubuntu ou Debian:

```bash
sudo apt install build-essential curl wget file libwebkit2gtk-4.1-dev \
  libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev libsecret-1-dev
```

```bash
npm install
npm run tauri dev
```

### Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Só a interface, em `localhost:1420` |
| `npm run dev:mock` | Interface com dados fictícios |
| `npm run tauri dev` | App completo, com o backend em Rust |
| `npm run build` | Checagem de tipos e build de produção |
| `npm run release:deb` | Gera `.deb` e `.exe` localmente |
| `npm run release:android` | Gera o `.apk` |

### Verificações

```bash
npx tsc --noEmit
cd src-tauri && cargo fmt --check && cargo test && cargo clippy --all-targets -- -W clippy::all
```

### Estrutura

```
pauta/
├── src/                 interface React
│   ├── pages/           telas (Início, Agenda, Faltas, Notas, Chat...)
│   ├── components/      barra lateral, modais, chat, anotações, integrações
│   ├── lib/             regras acadêmicas, temas, formatação, Markdown
│   ├── mock/            dados fictícios do modo demonstração
│   └── styles/          CSS do layout e dos temas
├── src-tauri/           backend Rust e projeto Android
│   └── src/             sessão, SIGA, banco, downloads, Google, IA, notas
├── scripts/             release local e credenciais de build
├── .github/workflows/   release na nuvem
└── docs/readme/         ilustrações deste README
```

<img src="docs/readme/t-release.svg" alt="Release" width="100%" />

Toda build nova é uma **release completa**: todos os instaladores saem com a **mesma versão** e terminam em `_FTC` (por exemplo, `Pauta_2.9.0_amd64_FTC.deb`). A versão segue SemVer: correção sobe o patch, funcionalidade sobe o minor, quebra de compatibilidade sobe o major.

| Plataforma | Formato |
|---|---|
| Linux | `.deb` |
| Windows | `.exe` (NSIS) |
| macOS | `.dmg` universal |
| Android | `.apk` universal, assinado |

O caminho principal é o workflow **Release** do GitHub Actions, que gera as quatro plataformas e um pacote final com os hashes SHA-256. Os instaladores são publicados na landing [pauta-download.vercel.app](https://pauta-download.vercel.app). O passo a passo está em [`RELEASE-GITHUB-VERCEL.md`](RELEASE-GITHUB-VERCEL.md).

As credenciais do Google e a chave de assinatura do Android **não ficam no repositório**: vêm dos secrets do GitHub ou de `~/.config/meu-siga/`.

<br />

<div align="center">

---

<br />

**[pauta-download.vercel.app](https://pauta-download.vercel.app)**

<br />

[Guia do projeto](AGENTS.md) &nbsp;·&nbsp; [Release](RELEASE-GITHUB-VERCEL.md) &nbsp;·&nbsp; [Design system](design-system.md)

<br />

<sub>PROJETO NÃO OFICIAL · SEM VÍNCULO COM O CENTRO PAULA SOUZA · FEITO POR DANILO LOPES</sub>

</div>
