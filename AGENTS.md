# AGENTS.md — Guia do projeto Discens Fatec (variante do Discens) para agentes de IA

Este documento existe para que outro agente entenda o Discens rapidamente e possa trabalhar sem quebrar decisões já tomadas. Leia inteiro antes de editar código.

- **Projeto:** Discens (antes Pauta) — cliente desktop/mobile **não oficial** para o SIGA Alunos do Centro Paula Souza.
- **Versão atual:** 2.5.0 (herdada do Discens; a numeração segue daqui em diante)
- **Identificador:** `app.pauta`
- **Binário:** `discens-fatec` (produto `Discens-Fatec`)
- **Idioma do produto:** português do Brasil (UI, mensagens de erro e documentação).
- **Licença/vínculo:** nenhum vínculo com o Centro Paula Souza.

---

## 0. Repositório único: Discens Fatec

- Este é o **único repositório de trabalho** (`DaniloLopes7/pauta`, público). O histórico começa na versão 2.9.0; o antigo `DaniloLopes7/discens-fatec` fica privado só como arquivo e não deve ser usado nem publicado. O projeto nasceu do Discens, mas segue independente: **não consulte, não altere e não faça merge do repositório original do Discens**. O remoto `upstream` existe só como registro da origem e não deve ser usado.
- Identificador, nome do produto, binário e serviço do keyring são próprios (`app.pauta`), para o app não compartilhar sessão, chaves nem dados com o Discens.
- O texto abaixo foi herdado do Discens; onde falar em "Discens" ou em nomes de arquivo antigos, vale o que está neste bloco e nas regras de ouro.

---

## 1. Regras de ouro

1. **Não faça commit, push, tag ou PR** sem pedido explícito do dono.
2. **Não mate o Discens em execução.** Se precisar testar build, use outra instância/janela.
3. **Não instale pacotes do sistema nem rode `sudo`** sem o dono autorizar (o `sudo` é interativo neste ambiente).
4. **Nunca comite segredos.** O repositório é público: credenciais, keystore, `.env`, capturas do SIGA e dados de aluno reais (nome, RA, CPF, id do aluno) nunca entram no git, nem em testes. `google-oauth.txt`, `google-oauth.env`, `*.jks` e `keystore.properties` já estão no `.gitignore`; nos testes, use só dados fictícios.
5. **Mantenha o Client secret embutido no código.** Foi uma decisão explícita do dono (ver §10). Não remova `DEFAULT_CLIENT_SECRET`.
6. **Não implemente retenção/poda automática** de snapshots ou capturas sem confirmação do dono. A limpeza é manual (ou pelo botão “Sair e apagar dados locais”).
7. **Não adicione comentários no código** sem pedido; o estilo atual é praticamente sem comentários.
8. **Mensagens de erro e UI em pt-BR.** Erros de backend são `String` em português, muitas vezes sem acento (padrão antigo) — mantenha o tom.
9. **`camelCase` na fronteira IPC.** Structs Rust usam `#[serde(rename_all = "camelCase")]`; o TypeScript espelha exatamente esses nomes.
10. **Não edite `ARQUITETURA.md`, `ROTEIRO-APRESENTACAO.md` ou `DOCUMENTO-PROFESSOR.md`** sem pedido; são documentos de apresentação do dono.
11. **Toda build nova é uma release completa:** sempre gerar **APK, DEB e EXE**, todos com a **mesma versão**, e atualizar o número de versão antes de compilar (regra detalhada em §16.1).
12. **Nome dos artefatos termina em `FTC`:** todo APK, DEB e EXE gerado deve ter `_FTC` logo antes da extensão, depois da versão e do restante do nome (ex.: `Discens-Fatec_2.5.0_amd64_FTC.deb`, `Discens-Fatec_2.5.0_x64-setup_FTC.exe`, `Discens-Fatec_2.5.0_android_FTC.apk`). Os scripts `release-deb.mjs` e `release-android.mjs` já aplicam isso; nunca entregue um artefato sem o sufixo.
13. **Release completa pelo GitHub Actions e publicação na landing:** siga [`RELEASE-GITHUB-VERCEL.md`](RELEASE-GITHUB-VERCEL.md).

---

## 2. Visão geral

O Discens é **local-first**:

- não existe backend próprio;
- o login acontece **no site real do SIGA**, numa janela webview do próprio app;
- os cookies de sessão são capturados e guardados no **keyring do sistema**;
- as páginas autenticadas são baixadas com `reqwest`, parseadas com `scraper` e transformadas em `StudentData`;
- os dados ficam em **SQLite local** (`meu-siga.db`) e são exibidos em React;
- opcionalmente exporta aulas/prazos para o **Google Calendar** via OAuth 2.0 com PKCE e loopback;
- mantém **anotações Markdown** em banco separado, com busca e import/export `.md`;
- opcionalmente transcreve **fotos da lousa** com a API do Google IA (chave do usuário), após validação e limpeza locais.

Não há telemetria, analytics, servidor intermediário nem sincronização em nuvem.

---

## 3. Stack

| Camada | Tecnologia |
|---|---|
| Shell | Tauri 2 |
| Frontend | React 19 + TypeScript 6 + Vite 8 |
| Estilo | CSS puro (`src/App.css`), variáveis CSS por tema |
| Backend | Rust (edition 2024) |
| HTTP | `reqwest` (rustls, cookies, gzip/brotli/deflate) |
| HTML | `scraper` |
| Cripto | `aes` + `cbc` (AES-128-CBC), `sha2`, `base64`, `hex`, `getrandom` |
| Banco | SQLite via `rusqlite` (bundled, WAL) |
| Segredos | `keyring` (desktop) / `android-native-keyring-store` (Android) |
| Notificações | `tauri-plugin-notification` |
| Diálogos nativos | `tauri-plugin-dialog` |
| Imagens (lousa) | `image` (jpeg/png) + `kamadak-exif` |
| Editor | CodeMirror 6 + `react-markdown` + `remark-gfm` |
| Abrir arquivos/links | `tauri-plugin-opener` |
| Fontes | `@fontsource/inter` 400/500/600 |

---

## 4. Estrutura de pastas

```
meu-siga/
├── index.html                 # entrada Vite
├── package.json               # scripts e versão do produto
├── vite.config.ts             # porta fixa 1420, ignora src-tauri
├── tsconfig.json              # strict, noUnusedLocals/Parameters
├── AGENTS.md                  # este guia
├── google-oauth.txt           # credenciais locais (ignorado pelo git; NUNCA comitar)
├── prints/                    # capturas para documentação/apresentação
├── public/                    # tauri.svg, vite.svg
├── scripts/
│   ├── google-oauth-env.mjs   # carrega ~/.config/meu-siga/google-oauth.env
│   ├── release-deb.mjs        # build .deb + .exe (NSIS)
│   └── release-android.mjs    # build APK universal
├── src/                       # frontend React
│   ├── main.tsx
│   ├── App.tsx                # estado global, IPC, eventos, tema
│   ├── App.css                # todo o CSS
│   ├── types.ts               # espelho TS do modelo de dados
│   ├── styles/discens.css     # CSS do novo layout (classes `d-`, temas via data-theme)
│   ├── lib/                   # theme, prefs, appContext, offline, hooks, glassReveal
│   ├── components/            # Sidebar, Modal, SemesterAgenda, Icons, GlassFold (fundo WebGL do login)
│   │   ├── chat/              # Composer, SeletorArquivos, Mensagem, PermissaoAcesso, ContextoModal
│   │   ├── notas/             # EditorMarkdown, LousaImport
│   │   └── integrations/      # GoogleCalendarCard, GoogleIaCard
│   ├── pages/                 # Login, Home, Agenda, Absences, Materials, Notes, Anotacoes, Integrations
│   └── lib/                   # academic.ts, format.ts, googleCalendar.ts, notas.ts, theme.ts
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json        # janela, CSP, bundle
    ├── capabilities/default.json
    ├── icons/
    ├── gen/android/           # projeto Android gerado
    └── src/                   # backend Rust (ver §8)
        ├── notes.rs           # notas.db: notas, FTS5, import/export
        ├── gemini.rs          # cliente Gemini (modelos, JSON, erros)
        ├── google_ia.rs       # cofre/config da chave Google IA
        ├── lousa.rs + lousa/  # validação, limpeza, fila e transcrição
        ├── chat.rs            # chat com a IA: comandos, permissões, materiais
        ├── chat_guard.rs      # guardrails: entrada, scrub de dados pessoais, saída
        └── chat_context.rs    # contexto do chat por lista branca
```

---

## 5. Arquitetura

```
┌──────────────────────────── React (webview) ────────────────────────────┐
│ App.tsx (estado: status, data, busy, notice, screen, theme, now)        │
│  ├─ Sidebar (navegação, tema, sessão, "apagar dados")                   │
│  └─ pages/  ← consomem StudentData já carregado                          │
│        lib/academic.ts  (derivações: faltas, agenda, prazos, médias)     │
│        lib/format.ts    (datas, horas, nomes)                            │
│        lib/googleCalendar.ts (gera eventos p/ exportar)                  │
└───────────────────────────────┬──────────────────────────────────────────┘
                                │ invoke() / listen()  (IPC Tauri)
┌───────────────────────────────▼──────────────────────────────────────────┐
│ Rust (src-tauri/src)                                                     │
│ session.rs   estado da sessão, cookies, keyring, probe, logout           │
│ login.rs     janelas de login, captura de cookies, renovação             │
│ scrape.rs    cliente GXState (AES-CBC), POST/GET, extração de strings    │
│ sections.rs  orquestra as 6 seções do SIGA e parseia HTML                │
│ db.rs        snapshots + diff + cache SQLite                             │
│ download.rs  download/abertura de materiais                              │
│ google_calendar.rs  OAuth PKCE, criação de calendário/eventos            │
│ notifications.rs    notificações de mudanças                             │
│ privacy.rs   "apagar dados locais"                                       │
│ secrets.rs   abstração keyring desktop/Android                           │
└──────────────────────────────────────────────────────────────────────────┘
```

**Estado no frontend:** não há Redux/Zustand/router. `App.tsx` é o dono do estado e passa props. A navegação é um `useState<Screen>`. O relógio (`now`) atualiza a cada 30 s.

**Eventos backend → frontend** (`listen` em `App.tsx`):

| Evento | Payload | Efeito |
|---|---|---|
| `siga://login-success` | `SessionStatus` | atualiza status e dispara `loadData()` |
| `siga://login-error` | `string` | limpa busy, exige login |
| `siga://login-closed` | `null` | limpa busy de login |
| `siga://session-cleared` | `null` | zera dados e volta ao início |
| `siga://data-updated` | `StudentData` | atualização automática/notificação |
| `siga://data-error` | `string` | mostra aviso |

---

## 6. Fluxo principal

### 6.1 Login (desktop)

1. Frontend chama `open_login`.
2. `login.rs` abre a webview `siga-login` em `LOGIN_URL` com `LOGIN_USER_AGENT`.
3. Um `initialization_script` (`COOKIE_CLEANUP_SCRIPT` em `login.rs`) remove cookies `capc_*`/`capn_*` do SIGA; ao carregar `applogin`, o app clica automaticamente no botão “Acessar” uma vez.
4. A cada ~900 ms, `login_loop` lê os cookies da janela, filtra domínio SIGA, aplica só em memória (`stage_cookies`) e roda `probe_session` (GET em `APP_URL`, até 45 s).
5. Se autenticado: os cookies são persistidos no keyring (`app.pauta` / `siga-session`), evento `siga://login-success`, janela fecha. Sem autenticação, nada é gravado.
6. Se não: até 4 tentativas e devolve erro em pt-BR.
7. `open_login` **retorna imediatamente** no desktop; o restante roda em background e conversa por eventos.

### 6.1.1 Login assistido (desktop)

O formulário de e-mail e senha do app chama `login_credentials`. `login_assist.rs` abre a janela `siga-login-assist` **escondida** (mesmo `build_login_window`) e, a cada 700 ms, lê o estado da página da Microsoft com `eval_with_callback` (e-mail, senha, código `otc`, número do Authenticator, aprovação no celular, "continuar conectado"). Preenche e envia cada etapa; quando precisa de código ou número, emite `siga://assist-challenge` e o app mostra na tela. `siga://assist-progress` informa a etapa e `siga://assist-fallback` mostra a janela quando a página pede algo que o app não sabe fazer (escolha de método, login federado de outro domínio, tempo esgotado). Ao chegar no SIGA, o fluxo normal (`attempt_login`) captura os cookies.

Regras de segurança desse fluxo (não regredir):
- a senha existe só na memória durante o login; nunca vai para disco, keyring, log ou evento. O e-mail é guardado em `localStorage["discens-email"]` só para preencher o campo;
- e-mail, senha e código só são digitados em páginas de `login.microsoftonline.com`, `login.microsoft.com` e `login.live.com` (`is_microsoft_host`); em qualquer outro host o app não digita nada e mostra a janela;
- cada campo é preenchido no máximo 2 vezes, para não bloquear a conta por tentativas repetidas;
- os seletores da página da Microsoft (`STATE_JS`) podem quebrar sem aviso; o fallback com a janela visível é a rede de segurança.

### 6.2 Login (Android)

`start_mobile_login` usa a janela `main` (não abre janela separada), com loop de até ~450 s, tentando `login_loop` a cada 500 ms. É lento por design (aguarda o usuário concluir o login).

### 6.3 Renovação automática

`renew_session` **não abre janela**: faz apenas `probe_session` (GET em `APP_URL`) com os cookies salvos. Funciona quando o SIGA ainda aceita a sessão; se o probe indicar que não está autenticado, os cookies são limpos e o app pede login de novo. Em erro de rede, os cookies são mantidos.

### 6.4 Carga de dados

`fetch_student_data` → `fetch_data_inner`:

1. Adquire `SIGA_IO` (mutex global que serializa todo acesso ao SIGA).
2. Exige `cookie_count() > 0`.
3. Executa **6 navegações sequenciais** via `fetch_click` (GET da página + POST GXState):
   - `FOOTER:MEUCURSO` → perfil
   - `MEUCURSO:NOTAS` → notas
   - `MEUCURSO:FALTAS` → faltas + aulas
   - `MEUCURSO:HORARIO` → horário
   - `MEUCURSO:HISTORICOESCOLAR` → histórico
   - `MEUCURSO:DISCIPLINAS` → materiais (com POST extra por disciplina)
4. Cada falha vira item em `errors[]`; o restante continua.
5. `SESSION_EXPIRED: ...` só quando alguma seção reporta redirecionamento real para o login (texto “Sessao expirada”/“redirecionou para o login”).
6. Sem dados acadêmicos, sem perfil e com erros → erro “Nao foi possivel carregar os dados agora: ...”; se o perfil veio, devolve `StudentData` parcial com `errors[]`.
7. Grava snapshot + diff no SQLite e emite notificações quando chamado pelo fluxo normal.

### 6.5 Cache e atualização

- `get_cached_data` devolve o último snapshot ao abrir o app.
- `start_auto_refresh` (lib.rs) roda a cada **30 min** em background, chama `fetch_data_silent` e emite `siga://data-updated`.
- O botão “Atualizar dados” chama `fetch_student_data` manualmente.

---

## 7. Integração com o SIGA

- `APP_URL` = `https://siga.cps.sp.gov.br/sigaaluno/app.aspx`
- `LOGIN_URL` = `https://siga.cps.sp.gov.br/sigaaluno/applogin.aspx`
- User-Agent fixo Safari/macOS (`LOGIN_USER_AGENT`) para reduzir bloqueio.
- O SIGA usa **GXState**: um campo `GXState` (JSON) com `_EncryptedPassword`/chave/IV. `scrape.rs`:
  - faz parse do `GXState` (`parse_page`);
  - cifra o JSON de evento com **AES-128-CBC/NoPadding** (`encrypt_gx_hex`), prefixando o IV em hex;
  - envia `POST {APP_URL}?{payload},gx-no-cache=...` com `gxfullajaxEvt`;
  - extrai strings do JSON de resposta (`collect_strings`) e delas deriva URLs, botões e textos.
- Limitação conhecida: `encrypt_gx_hex` faz **zero-padding silencioso** se o payload não for múltiplo de 16 bytes.

---

## 8. Backend — módulos e comandos IPC

Registro em `src-tauri/src/lib.rs` (`generate_handler!`).

| Comando | Módulo | Usado no frontend? | Função |
|---|---|---|---|
| `get_status` | session | sim | status da sessão (inclui keyring) |
| `check_session` | session | sim | probe manual |
| `logout` | session | sim | limpa cookies/sessão |
| `clear_local_data` | privacy | sim | apaga SQLite, capturas, downloads Discens e Google |
| `definir_preferencias` | prefs | sim | liga/desliga atualização automática e avisos (`atualizarSozinho`, `avisarMudancas`) |
| `open_login` | login | sim | abre janela de login (fluxo clássico, usado no Android e como alternativa no desktop) |
| `login_assist_supported` | login_assist | sim | `true` no desktop; no Android o login assistido não existe |
| `login_credentials` | login_assist | sim | login assistido: recebe e-mail e senha, conduz uma janela escondida do SIGA/Microsoft e emite `siga://assist-*` |
| `login_submit_code` | login_assist | sim | entrega ao login assistido o código de verificação digitado no app |
| `login_assist_cancel` | login_assist | sim | cancela o login assistido e fecha a janela |
| `renew_session` | login | sim | renova sessão salva |
| `request_notification_permission` | notifications | sim | pede permissão |
| `fetch_student_data` | sections | sim | carga completa |
| `download_material` | download | sim | baixa e abre material |
| `open_material_link` | download | sim | abre link no navegador |
| `get_google_calendar_status` | google_calendar | sim | status OAuth |
| `save_google_calendar_credentials` | google_calendar | sim | salva client id/secret |
| `connect_google_calendar` | google_calendar | sim | fluxo OAuth |
| `disconnect_google_calendar` | google_calendar | sim | revoga/limpa |
| `export_google_calendar` | google_calendar | sim | cria calendário/eventos |
| `listar_calendarios_google` | google_calendar | sim | lista os calendários da conta (exclui o criado pelo app) |
| `definir_calendarios_importados` | google_calendar | sim | guarda quais calendários entram na agenda (até 20) |
| `buscar_compromissos_google` | google_calendar | sim | eventos dos calendários escolhidos num período (`singleEvents`, até 4 páginas por calendário) |
| `buscar_compromissos_curso` | agenda_curso | sim | busca e parseia o ICS público da turma de Ciência de Dados (usado só no 1º semestre; ver §10) |
| `get_google_ia_status` | google_ia | sim | status da chave/modelo/recurso |
| `conectar_google_ia` / `testar_google_ia` / `desconectar_google_ia` | google_ia | sim | valida, testa e remove a chave |
| `definir_recurso_google_ia` | google_ia | sim | switches “Foto da lousa” (`foto_lousa`) e “Chat com a IA” (`chat`) |
| `listar_notas` / `buscar_notas` / `ler_nota` | notes | sim | lista, busca FTS e leitura |
| `criar_nota` / `salvar_nota` / `apagar_nota` / `apagar_todas_notas` | notes | sim | CRUD com controle de conflito |
| `importar_nota` / `exportar_nota` / `abrir_pasta_notas` | notes | sim | arquivos `.md` |
| `validar_foto_lousa` / `salvar_foto_lousa` | lousa | sim | análise local e fila de transcrição |
| `listar_lousas` / `obter_lousa` / `reprocessar_lousa` / `vincular_lousa` | lousa | sim | fotos da lousa |
| `chat_enviar` | chat | sim | mensagem do chat: contexto, anexos e resposta em streaming |
| `chat_decidir_acesso` | chat | sim | aluno permite ou nega a leitura de anotação/material pedida pela IA |
| `chat_ver_contexto` / `chat_listar_anexaveis` / `chat_nova_conversa` | chat | sim | mostra o texto enviado, alimenta o menu “+” e limpa pedidos pendentes |
| `get_cached_data` | db | sim | último snapshot |

### Sessão e cookies

- `AppState` guarda `SessionData { cookies, captured_at, probe }`, cliente HTTP com `Jar`, e `AtomicBool` de login em andamento.
- `CapturedCookie` = `{ name, value, domain?, path? }` (os dois últimos opcionais, compatíveis com keyring antigo).
- `apply_cookies` aplica cada cookie no domínio/path originais; sem domínio, cai na base do SIGA.
- `is_siga_cookie_domain` aceita apenas `siga.cps.sp.gov.br`, `*.siga.cps.sp.gov.br` e `cps.sp.gov.br`; `None` → `false`.
- `probe_session` segura `SIGA_IO` durante o GET (até 45 s).
- `logout_inner` limpa cookies **antes** de fechar as janelas; se nada foi removido, chama `clear_all_browsing_data` na janela `main`.

### Banco (`db.rs`)

```sql
snapshots(id, fetched_at, payload)
changes(id, detected_at, snapshot_id, kind, summary)
```

- Um snapshot por fetch; `payload` é o `StudentData` serializado.
- `diff` compara o snapshot anterior com o atual e gera mudanças `grade`, `absence`, `history`, `schedule`, `material`, `lesson` (publicadas/alteradas/removidas).
- `grade_map` usa chave `(code, label)` — não usa mais string com `|`.
- `changes.snapshot_id` não tem FK; órfãos são possíveis.

---

## 9. Persistência e privacidade

| Dado | Local |
|---|---|
| SQLite acadêmico | `<app_data_dir>/meu-siga.db` (Linux: `~/.local/share/app.pauta/`) |
| SQLite de anotações | `<app_data_dir>/notas.db` (notas, FTS5, fila e config da IA) |
| Arquivos de anotações | `<app_data_dir>/notas/` |
| Fotos da lousa | `<app_data_dir>/lousa/` (original, limpa e prévia) |
| Capturas legadas (diagnóstico removido) | `<app_data_dir>/captures/` — só apagadas por `clear_local_data` |
| Cookies de sessão | keyring: serviço `app.pauta`, usuário `siga-session` |
| Credenciais/tokens Google | keyring: serviço `app.pauta`, usuário `google-calendar` |
| Chave Google IA | keyring: serviço `app.pauta`, usuário `google-ia-key` |
| Conversa do chat e pedidos de permissão | **só memória** (React `useState` e `PENDENTES` em `chat.rs`); nunca em disco. Switch do recurso: `recurso_chat_ativo` em `notas_config` |
| Materiais baixados | `~/Downloads/Discens/<disciplina>/` |
| Tema | `localStorage["meu-siga-theme"]` |
| Entregas marcadas como feitas | `localStorage["discens-entregas-feitas"]` (chave `disciplina|título` normalizada, sem data, porque as datas projetadas mudam) |
| Compromissos do Google (cache) | `localStorage["discens-compromissos"]` (última lista baixada, para abrir offline) |
| Avisos da Home | `localStorage["discens-radar-estado"]` e `["discens-radar-notas"]` (legado do Radar; a aba foi removida, mas `lib/useRadar.ts` ainda alimenta o cartão “Precisa de atenção” da Home) |

O comando `clear_local_data` (botão **“Sair e apagar dados locais”**):

- limpa cookies/sessão (antes de fechar janelas);
- remove `meu-siga.db*`, `captures/`, `student-data-*.json` legados na raiz do app data;
- remove `Downloads/Discens` e o legado `Downloads/Pauta` (apenas materiais baixados pelo app; decisão do dono: não são dados sensíveis);
- limpa credenciais Google e a chave Google IA;
- **preserva** `notas.db`, `notas/` e `lousa/`; “Apagar todas as anotações” é uma ação separada;
- continua limpando mesmo se uma etapa falhar e retorna erro agregado ao final.

CSP em `tauri.conf.json`: `default-src 'self'`, sem `unsafe-eval`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`. `devCsp` libera apenas `ws://localhost:1420`.

---

## 10. Google Calendar

- OAuth 2.0 **authorization code + PKCE (S256)** com loopback HTTP local.
- Endpoints: `accounts.google.com/o/oauth2/v2/auth`, `oauth2.googleapis.com/token`, `oauth2.googleapis.com/revoke`, `www.googleapis.com/oauth2/v3/userinfo`, `www.googleapis.com/calendar/v3`.
- Escopo: `calendar.app.created calendar.readonly openid email profile`. O `calendar.readonly` é um escopo sensível (tela “app não verificado” em modo de teste; o usuário precisa estar na lista de testadores). Conexões antigas, sem esse escopo, mostram `canRead = false` e pedem para conectar de novo (`GOOGLE_SEM_LEITURA`).
- O app cria um **calendário novo** (`calendar.app.created`) e insere eventos; não altera calendários existentes.
- **Importar compromissos:** em Integrações o usuário escolhe quais calendários entram. `useCompromissos` (`lib/compromissos.ts`, no `AppContext` como `compromissos`) busca de tempos em tempos (30 min), no início do app e quando recebe o evento `discens:google-atualizado`. Eles aparecem na linha do tempo da Agenda semanal, no calendário do semestre (juntos com as aulas, em ordem de horário) e no cartão “Próximos agendamentos”. Ficam **só no aparelho**: não entram em `semesterDays`, então não vão para o chat/IA nem voltam duplicados na exportação. O calendário criado pelo app na exportação não aparece na lista de importação.
- **Agenda da turma (Ciência de Dados):** quando o aluno é do **1º semestre de Ciência de Dados**, o app baixa sem login o ICS público da turma (`agenda_curso.rs`, calendário “Ciência de dados”) e mescla os eventos aos compromissos da Agenda; os demais alunos seguem só com a agenda normal. A elegibilidade fica em `academic.ts` (`ehPrimeiroSemestreCienciaDeDados`): exige “Ciência de Dados” no curso, nenhum semestre encerrado no histórico e ao menos 3 disciplinas do 1º semestre em comum (ou um rótulo de semestre/período no perfil valendo 1). A busca usa o mesmo período do `semesterRange` e ignora eventos cancelados; a mesclagem em `lib/compromissos.ts` remove duplicatas por título+início em relação aos calendários do Google.
- Limite: até 2000 eventos por exportação.
- Credenciais:
  - build lê `PAUTA_GOOGLE_CLIENT_ID` e `PAUTA_GOOGLE_CLIENT_SECRET` de `~/.config/meu-siga/google-oauth.env` (via `scripts/google-oauth-env.mjs`);
  - são embutidas em tempo de compilação com `option_env!`;
  - `DEFAULT_CLIENT_SECRET` no código é **intencional** e não deve ser removido;
  - `npx tauri build` puro **não** embute as credenciais; use `npm run release` / `npm run release:deb`.
- O usuário também pode colar Client ID/secret na tela Integrações; ficam no keyring.

---

## 10.1 Google IA e foto da lousa

- A chave do Google AI Studio fica no keyring (`google-ia-key`) e o modelo/recurso em `notas_config` (`notas.db`); nunca é gravada em texto puro.
- `gemini.rs` usa `x-goog-api-key` em `https://generativelanguage.googleapis.com/v1beta`, com timeout, limite de resposta e retry em 429/5xx.
- A foto da lousa é **analisada e limpa localmente** (`lousa/img.rs`: EXIF, cantos, homografia, máscara, foco/exposição) antes de qualquer envio.
- Só a imagem limpa e redimensionada vai ao Google; o resultado é JSON com tópicos, texto e compromissos, convertido em Markdown.
- A fila (`foto_lousa`) roda em background a cada 20 s, com retry; só processa com IA conectada e switch “Foto da lousa” ligado.
- “Foto da lousa” é exclusiva do desktop; no Android o cartão mostra “Só no computador” no lugar do interruptor, e `validar_foto_lousa`/`definir_recurso_google_ia("foto_lousa")` recusam.
- Estados de erro usam prefixos (`IA_*`, `LOUSA_*`, `NOTA_*`) e a UI traduz para pt-BR.
- Sobrecarga do Google (503/502/504 ou `UNAVAILABLE`/`high demand`) vira `GeminiError::Sobrecarregado` (`IA_SOBRECARREGADA`): até 5 tentativas com espera exponencial e variação (`espera_antes_de_tentar`, teto de 20 s). No chat, cada nova tentativa emite `chat://retentativa` (aviso “Tentando de novo (N de 5)”) e só acontece se nada foi exibido ainda; se falhar, a mensagem de erro traz “Tentar de novo”. Na lousa, volta para a fila em 180 s.

---

## 10.2 Chat com a IA

Seção “Chat” em Ferramentas (desktop e Android; exige IA conectada e o switch “Chat com a IA”). Conectar a chave também funciona no Android (keyring nativo); só a foto da lousa é exclusiva do desktop (`GoogleIaStatus.lousaDisponivel`). Regras que não devem regredir:

- **Minimização no backend:** o frontend nunca envia dados acadêmicos. `chat_context::montar` constrói o contexto por **lista branca** a partir do último snapshot. Nunca entram nome, RA, CPF, `indexes`, unidade, professores, URLs, `downloadRef` nem `fileName`. Materiais aparecem no catálogo só com **id opaco** (`M` + hash). O teste `contexto_nunca_contem_dados_sensiveis` protege isso: ao mexer no contexto, mantenha-o passando.
- **Calendário do semestre:** o frontend monta o calendário com a mesma lógica da Agenda (`semesterDays`) e o envia em `chat_enviar`/`chat_ver_contexto` como `CalendarioChat`. O backend **não confia** nele: desserializa para structs tipadas (campos extras, como professor, são ignorados), valida datas e horas, limita dias e itens e passa todo texto pelo scrub. Itens `projetado` aparecem como “(previsto)”.
- **Dias citados:** quando a pergunta cita uma data (`24/11`, `dia 24 de novembro`, `amanhã`), `chat_context::foco_nos_dias` junta à mensagem um bloco `DIAS-CITADOS` com tudo daquele dia do calendário (aulas, avaliações, entregas, atividades e conteúdos), para o modelo não se perder no contexto grande.
- **Sem travas próprias de conteúdo (decisão do dono):** o chat usa só a segurança do próprio Gemini (`safetySettings` em `gemini.rs`). Foram removidos de propósito, e não devem voltar sem pedido: filtro local de entrada (`validar_entrada`, detecção de jailbreak, limite de 2000 caracteres), gate de escopo (chamada extra à API), regras de escopo/recusa no prompt, cerca de dados com nonce, canário, `validar_saida` (bloqueio de links/HTML/vazamento), varredura de instruções em anotações (`neutralizar_linhas`), quarentena de materiais e os limites de 1 requisição por vez e 40 por hora. Continuam valendo a minimização de dados (lista branca + scrub) e as permissões por pedido.
- **Criar anotação:** a IA pode pedir `criar_nota` (título e conteúdo em Markdown). O backend conserta quebras e corta o conteúdo em 20 mil caracteres, guarda o pedido em memória e só cria a anotação em `chat_decidir_acesso` depois que o aluno autoriza no cartão, que mostra a prévia. Nada é enviado ao Google nessa etapa.
- **Scrub:** todo texto livre passa por `chat_guard::limpar` (CPF, e-mail, telefone, URLs, números longos, RA, nome do aluno e partes dele). O nome vem de `profile` só para filtrar; nunca é enviado.
- **Uma chamada só:** cada mensagem faz uma única chamada em streaming (`gemini::stream_text`, raciocínio `medium`, escolha do dono: `minimal` ficava rápido mas raso), com a resposta em **texto Markdown puro com cabeçalho** (`ACAO`, `ALVO`, `TITULO`, linha `---` e corpo). Para fatos pessoais (notas, faltas, datas, aulas, materiais) a IA usa só os dados. Os dados vão em blocos simples `[NOME]`/`[FIM NOME]`.
- **Anotações e materiais só com permissão** do aluno, por pedido (`chat_decidir_acesso`, ids guardados pelo backend, TTL de 2 min, sem “lembrar escolha”) ou por anexo explícito no “+”.
- **Vários materiais:** até 3 por mensagem, com limite de 14 MB no total, cada um precedido por `Arquivo N: título`. O pedido da IA aceita até 3 ids em `ALVO` e o cartão de permissão libera todos de uma vez (`escolha_id = "todos"`).
- **Materiais:** baixados em memória (`download::fetch_material_bytes`), sem gravar em disco, e anexados à **mesma chamada principal** (com dados, histórico e streaming). PDF e imagem vão como `inline_data`; txt/md/csv/html são decodificados e passam pelo scrub de dados pessoais. **docx, pptx e xlsx** têm o texto extraído localmente em `office.rs` (crate `zip` só com `deflate-flate2`; XML lido por regex; slides em ordem numérica com notas do apresentador; planilhas como TSV, até 2000 linhas por aba; limite de 24 MB por entrada do ZIP) e seguem o mesmo scrub; o arquivo em si nunca vai ao Google. O tipo é detectado pelo conteúdo do ZIP, não pela extensão. Office antigo (doc/ppt/xls) e arquivos só com imagens continuam sem suporte e a mensagem pede para salvar como PDF.
- **Modelo fixo para tudo:** chat e foto da lousa usam só o `gemini-3.1-flash-lite` (`google_ia::MODELO_PADRAO`, resolvido por `modelo_padrao`). Decisão do dono: o `gemini-3.5-flash-lite` dava 503 de alta demanda com frequência. Não há seletor de modelo em lugar nenhum.
- Sem logs do conteúdo de mensagens, notas ou arquivos.
- **Por que texto e não JSON:** respostas longas dentro de uma string JSON quebravam (`\n` literal na tela, `\\` virando `\`). Com texto puro o Markdown e o LaTeX chegam como o modelo escreve, como no app do Gemini. `chat_guard::consertar_quebras` ainda repara `\n` literal fora de código e fórmulas, e `separar_cabecalho` é tolerante (sem cabeçalho, o texto todo é a resposta).
- **Anexar (clipe):** o botão de clipe do campo abre `SeletorArquivos`, que usa o **mesmo componente** da janela de Materiais (`ExploradorBase`, também usado por `FolderWindow`: grade, lista, galeria, ordenação, busca, rodapé). Mudanças visuais no explorador valem para os dois. Tem duas abas separadas, **Materiais** (pastas por matéria, vindas do SIGA) e **Anotações** (a mesma árvore de pastas da tela Anotações, com subpastas e pastas vazias; anotações soltas aparecem na pasta virtual “Sem categoria”, e as criadas pela IA ficam em “Geradas pela IA”). As pastas ficam dentro da janela. Anexa até 3 itens no total (vários materiais são permitidos) e marca como indisponíveis os formatos que o chat não lê. Os dados vêm de `chat_listar_anexaveis` (campo `pasta`).
- **Pastas de anotações (árvore):** a tela Anotações mostra uma **árvore de pastas** (`ArvoreNotas`, feita à mão, sem Tailwind nem biblioteca de árvore): subpastas até 8 níveis, expandir/recolher (salvo em `localStorage`), teclado (setas, F2 renomear, Delete, tecla de menu), **menu de botão direito** (nova anotação, nova pasta, renomear, mover para…, apagar) e **arrastar com ponteiro** (não usa HTML5 drag, que quebra com o `dragDrop` do Tauri no Windows). Dados em `notas.db`: tabelas `pastas_notas` e `notas_pasta` (nota → pasta, com gatilho que limpa ao apagar a nota), versão do banco 3. A categoria de uma anotação é **só a pasta**: não há mais seletor de matéria ao criar nem no editor, e a matéria (`disciplina_*`) não define pasta. **Nova** cria direto na pasta selecionada (ou na raiz). Regras no backend (`notes.rs`): nome único entre irmãs, sem ciclos, limite de profundidade; apagar pasta pode manter o conteúdo (sobe um nível) ou apagá-lo. Comandos: `listar_estrutura_notas`, `criar_pasta`, `garantir_pasta`, `renomear_pasta`, `mover_pasta`, `apagar_pasta`, `mover_nota`, `renomear_nota`.
- **Pasta da IA:** anotações criadas pelo chat (e “Salvar como anotação”) vão para a pasta “Geradas pela IA” (`garantir_pasta`), criada na hora. O seletor do chat espelha a árvore real (aba Anotações: subpastas, pastas vazias e a pasta virtual “Sem categoria” para anotações soltas).
- **Resposta em tempo real:** a chamada principal usa `gemini::stream_text` (`streamGenerateContent?alt=sse`, lendo `reqwest::Response::chunk`, sem dependência nova). Enquanto chega, `trecho_para_exibir` só libera o corpo quando o cabeçalho fechou e a ação é `responder`. O backend emite `chat://trecho` com `{id, texto}` (texto acumulado) e o frontend (`Chat.tsx`) mostra em `MensagemParcial`; a resposta final de `chat_enviar` substitui o parcial. No frontend, `MensagemParcial` **suaviza** a exibição: os trechos chegam em rajadas, então ela revela o texto em ritmo constante (mais rápido quando acumula atraso, e rápido no fim) e só troca pela mensagem final quando termina de mostrar tudo. Sem streaming, a resposta final também aparece digitada. Com `prefers-reduced-motion`, aparece de uma vez. `criar_nota`, `pedir_*` e recusas não são transmitidos.
- **Indicador de espera:** `Pensando.tsx` mostra uma palavra animada e um glifo ASCII sorteado entre 24 spinners (quadros e velocidades do Spinner Set de ascii-magic.com, MIT, de Kailash), sorteado a cada mensagem (aleatório, nunca o mesmo duas vezes seguidas) e mantido até a resposta terminar. Só o glifo anima, sem efeito em volta. Com `prefers-reduced-motion`, o glifo fica parado.
- **Fórmulas:** respostas e preview de anotações renderizam LaTeX com KaTeX (`lib/markdown.ts`). `prepararMarkdown` conserta defeitos comuns do modelo antes de desenhar: `\\` de matriz que vira `\`, fechamento `$|` no lugar de `$$` e ambientes `\begin...\end` sem delimitador. Não há test runner de frontend; ao mexer nisso, valide com um script de Node.
- Interface em CSS puro (`d-chat-*`, `d-msg-*`, `d-perm-*` em `discens.css`), inspirada no campo de mensagem do Claude. **Não** adicionar Tailwind, shadcn nem lucide.

## 11. Notificações e atualização automática

- `notify_changes` usa `tauri-plugin-notification`; título por tipo (`grade`, `absence`, `schedule`, `material`, `lesson`, `history`).
- Sem permissão `Granted`, retorna em silêncio (não há feedback na UI).
- `start_auto_refresh` roda em loop infinito a cada 30 min; não tem cancelamento no shutdown; erros só em `eprintln`.

---

## 12. Frontend

### Estado e fluxo

- `App.tsx` centraliza: `status`, `data`, `busy`, `notice`, `screen`, `theme`, `now`.
- `loadData()` trata `SESSION_EXPIRED`, tenta `renew_session` uma vez e recarrega.
- `loginRequired || (!status.loggedIn && data === null)` → tela de Login.
- Sem router: `screen` é `"inicio" | "agenda" | "faltas" | "materiais" | "notas" | "anotacoes" | "integracoes"`.
- Anotações exige sessão válida (`status.loggedIn`); Integrações continua acessível sem login.

### Páginas

| Página | Conteúdo |
|---|---|
| `Login.tsx` | padrão: botão “Entrar com Microsoft” (janela do SIGA); opcional (beta, só desktop): e-mail e senha com código do Authenticator/número na tela e etapas |
| `Home.tsx` | próxima aula, faltas, entregas, semana, faltas por matéria, materiais/aulas recentes |
| `Agenda.tsx` | aulas e compromissos do dia escolhido (juntos, por horário), cartão “Próximos agendamentos” (Google Calendar), cartão “Entregas previstas para o semestre” (sem datas, com caixa de marcar; `lib/entregas.ts`), agenda do semestre |
| `Absences.tsx` | totais, limite, restam, cartões por disciplina |
| `Materials.tsx` | abas Materiais/Aulas; seções recolhíveis por matéria com cartões; filtro por disciplina e por período, download/abrir |
| `Notes.tsx` | médias, melhor desempenho, próxima avaliação, tabela de notas, histórico em modal |
| (sem página Radar) | A aba Radar foi removida. `lib/radar.ts` (`buildRadar`, `gradeProgress`) e `lib/useRadar.ts` continuam: a Home mostra até 3 avisos (sem “novidades de nota”) e Notas usa `gradeProgress` |
| `Anotacoes.tsx` | lista com busca, editor Markdown, autosave/conflito, import/export, lousa |
| `Integrations.tsx` | cartões Google Calendar e Google IA (chave, modelo, switches da lousa e do chat) |
| `Chat.tsx` | chat com a IA: saudação, conversa só em memória, permissões de anotação/material, “Ver o que é enviado” |

### Componentes

- `Sidebar.tsx`: navegação desktop + barra inferior mobile, menus de tema e sessão, badge de faltas.
- `Modal.tsx`: foco no botão fechar, `Escape`, clique no backdrop, restaura foco/overflow, `role="dialog"` + `aria-modal`.
- `SemesterAgenda.tsx`: cartão-resumo + modal com calendário mensal (5 ou 6 semanas, sem linha vazia), detalhe do dia. Mostra **as aulas do horário e os compromissos importados do Google, juntos e em ordem de horário** (sem provas, entregas nem conteúdos); `semesterDays` continua entregando tudo, porque o chat e a exportação do Google Calendar usam esses dados.
- `notas/EditorMarkdown.tsx`: CodeMirror 6 com toolbar, atalhos, busca e prévia GFM.
- `notas/LousaImport.tsx`: seleção nativa, validação, ajuste de cantos, destino e consentimento.
- `integrations/*Card.tsx`: cartões independentes de Calendar e Google IA.
- `Icons.tsx`: SVGs inline, 18×18, `aria-hidden`.

### Libs

- `academic.ts` (~1.146 linhas): regras de negócio — faltas/limite, agenda semanal, semestre, prazos projetados, médias, situação, histórico. **É o cérebro das derivações; prefira adicionar lógica aqui em vez de duplicar nas páginas.**
- `format.ts`: datas/horas/nomes (pt-BR).
- `googleCalendar.ts`: converte `StudentData` em eventos do Google (aulas recorrentes `RRULE` + prazos).
- `notas.ts`: formatação de data/trecho e rótulos da lousa.
- `theme.ts`: temas, tokens e logos.

---

## 13. Modelo de dados

`StudentData` (Rust `sections.rs` ↔ TS `types.ts`):

```ts
{
  fetchedAt: string;
  profile: { name, ra, status, course, shift, unit, indexes[] } | null;
  grades: DisciplineGrades[];      // code, name, professor, finalGrade, assessments[]
  absences: DisciplineAbsences[];  // classes, classesGiven, absences, presences, presenceRate, totalWorkload?
  // classes = nº de encontros listados (ex.: 20); classesGiven e totalWorkload estão em AULAS (ex.: 56 de 80).
  // Para mostrar "dadas de total", compare classesGiven com totalWorkload, nunca com classes.
  schedule: ScheduleSlot[];        // day, start, end, code, name, professor, classLetter, unit
  history: HistoryEntry[];         // finalGrade, frequency, absences, approved, observation
  materials: Material[];           // id, title, url, downloadRef, fileName, publishedAt, discipline...
  lessons: LessonContent[];        // title, description, summary, objective, forAbsent, date, realizedAt...
  errors: string[];
}
```

Regras: todo campo opcional é `Option<T>` no Rust e `T | null` no TS; nunca invente campos sem atualizar os dois lados.

Anotações e lousa têm tipos próprios (`Nota`, `NotaResumo`, `Lousa`, `ValidacaoLousa`, `GoogleIaStatus`) em `types.ts`, espelhando `notes.rs`, `lousa.rs` e `google_ia.rs`.

---

## 14. Guia de design

### Identidade

- Nome do produto: **Discens** (latim, “quem aprende”; nunca “Meu SIGA” na UI; o crate/identifier ainda usam `meu-siga`).
- Tom: acolhedor, direto, brasileiro, sem jargão técnico.
- Tipografia: Inter 400/500/600.
- Cantos arredondados, cartões claros, chips/pílulas, sombras suaves.
- Logo (`Brand.tsx`) segue a cor de destaque do tema; ícone em `public/discens.svg`.
- Temas: Automático, Claro (padrão) e Escuro (`lib/theme.ts`), escolhidos pelo `ThemeToggle` (login, barra lateral, onboarding, Configurações). Alto contraste é uma opção à parte em Configurações: `data-contrast="alto"` no `<html>`, salvo em `localStorage["discens-alto-contraste"]`, com variantes para o claro e o escuro em `discens.css`. Temas antigos salvos são migrados para o mais parecido por `RETIRED_THEMES`.
- Fluxo: abertura em vidro (WebGL) → login → onboarding só na 1ª vez (tema, página inicial, preferências) → app. Preferências em `localStorage` (`discens-preferencias`); download automático offline em `lib/offline.ts`.
- Modo mock: `npm run dev:mock` (dados simulados, sessão em `localStorage["discens-mock-session"]`, login fictício em ~2 s).

### Temas

`auto` (segue o sistema: `claro` ou `escuro`), `claro`, `escuro`. Modificador: `data-contrast="alto"`.

Tokens aplicados como CSS variables no `<html>`:

`--bg`, `--surface`, `--alt`, `--border`, `--text`, `--muted`, `--accent`, `--warn`, `--track`.

- Use sempre as variáveis; não hardcode cores novas sem adicionar aos 6 temas.
- `color-scheme` é ajustado para `dark` nos temas escuros.
- `auto` escuta `prefers-color-scheme`.

### Classes utilitárias

- `.card`, `.section-title`, `.mut` (texto secundário), `.sm` (pequeno), `.tag`, `.chip`, `.notice`, `.text-link`, `.bar`.
- Layout: `.pg`, `.main`, `.app`, `.summary-grid`, `.agenda-grid`, `.material-grid`, `.semester-*`, `.grade-*`.
- Prefira classes existentes a estilos inline; há muito estilo inline legado (dívida conhecida).

### Acessibilidade

- Modais: foco inicial, `Escape`, restauração de foco, `aria-modal`.
- Ícones decorativos: `aria-hidden="true"`.
- Navegação: `aria-current="page"`, `aria-pressed` em células do calendário, `role="progressbar"` com `aria-valuenow`.
- Mensagens: `role="status"`/`role="alert"`.
- Menus usam `role="menu"`, mas **não** têm navegação por setas (limitação conhecida).

---

## 15. Convenções de código

### Rust

- Módulos privados; comandos `pub async fn` com `#[tauri::command]`.
- Erros como `String` descritiva em pt-BR; evite `unwrap()` em caminho de usuário.
- Serialização: `#[serde(rename_all = "camelCase")]`; campos novos opcionais levam `#[serde(default)]`.
- Todo acesso ao SIGA deve passar por `session::lock_siga_io()`.
- Novo comando precisa ser registrado em `lib.rs`.
- `cargo fmt` antes de terminar; `cargo test` e `cargo clippy --all-targets -- -W clippy::all`.

### TypeScript/React

- Componentes funcionais; estado local quando possível; sem bibliotecas de estado.
- Props tipadas; `type` (não `interface`, na maioria).
- `noUnusedLocals`/`noUnusedParameters` estão ligados — não deixe resíduos.
- Não adicione dependência nova sem justificar (o bundle é enxuto de propósito).
- Datas sempre via `lib/format.ts`/`lib/academic.ts`; não reimplemente parsing.

---

## 16. Build, testes e release

### 16.1 Regra obrigatória de release

> **Release na nuvem e publicação:** o caminho atual para gerar DEB, EXE, DMG e APK é o GitHub Actions, com os instaladores publicados na landing da Vercel. Siga o passo a passo em [`RELEASE-GITHUB-VERCEL.md`](RELEASE-GITHUB-VERCEL.md).

**Toda build nova é uma release completa.** Não existe “build só do desktop” nem “build só do Android”: sempre gerar os **três artefatos com a mesma versão** — APK, DEB e EXE — e atualizar o número da versão antes de compilar.

**Como escolher o número (SemVer):**

| Tamanho da mudança | O que muda | Exemplo |
|---|---|---|
| Pequena | correção de bug, texto, estilo, ajuste interno | `1.7.11` → `1.7.12` |
| Grande | funcionalidade nova ou mudança visível de comportamento | `1.7.11` → `1.8.0` |
| Muito grande | quebra de compatibilidade, migração de dados, redesenho | `1.7.11` → `2.0.0` |

- Pequena → altera o **terceiro** número (patch).
- Grande → altera o **segundo** número (minor) e zera o terceiro.
- Muito grande → altera o **primeiro** número (major) e zera os demais.
- Uma release = um único bump. Os três artefatos usam exatamente a mesma versão.
- Nunca reaproveitar uma versão já publicada.

**Sequência obrigatória:**

```bash
# 1. decidir a versão e gerar DEB + EXE (o script atualiza package.json,
#    package-lock.json, tauri.conf.json e Cargo.toml)
npm run release:deb -- 1.8.0

# 2. sincronizar o Android com a MESMA versão em
#    src-tauri/gen/android/app/tauri.properties (versionName e versionCode)

# 3. gerar o APK (o script lê a versão do package.json)
npm run release:android

# 4. conferir os três artefatos e seus hashes
```

Sem `-- <versão>`, `release:deb` incrementa apenas o patch. Para mudanças grandes/muito grandes, passe a versão explicitamente.

### Desenvolvimento

```bash
npm install
npm run dev            # Vite em http://localhost:1420
npm run tauri dev      # app completo
```

### Verificações

```bash
npx tsc --noEmit
npm run build          # tsc + vite build
cd src-tauri && cargo fmt --check && cargo test && cargo clippy --all-targets -- -W clippy::all
```

Estado atual: **108 testes Rust** passando; não há test runner de frontend.

> Atenção: vários testes de `sections.rs` leem capturas reais em
> `~/.local/share/app.pauta/captures/explore-20261019-231957/`.
> Se o arquivo não existir, o teste retorna cedo e passa sem validar nada.
> Em outra máquina, eles são no-op.

### Release Linux + Windows

```bash
npm run release:deb            # incrementa patch
npm run release:deb -- 1.8.0   # versão explícita (minor/major)
```

- É a **primeira etapa** da release completa (§16.1); roda antes do Android para definir a versão.
- Atualiza versão em `package.json`, `package-lock.json`, `tauri.conf.json` e `Cargo.toml`.
- **Não atualiza** `src-tauri/gen/android/app/tauri.properties` (atualize manualmente antes do APK).
- Gera `.deb` e `.exe` (NSIS via `cargo-xwin`).
- Exige ferramentas em `~/.cargo/bin` e `~/.local/bin` (`cargo-xwin`, `clang-cl`, `lld-link`, `llvm-lib`, `llvm-rc`, `makensis`) e o arquivo de credenciais Google.
- Artefatos: `src-tauri/target/release/bundle/deb/Discens-Fatec_<v>_amd64_FTC.deb` e `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/Discens-Fatec_<v>_x64-setup_FTC.exe`.

### Release Android

```bash
npm run release:android
```

- Roda **depois** do `release:deb`, com a mesma versão já sincronizada em `tauri.properties`.
- Exige Android SDK, NDK `27.2.12479018`, keystore em `~/.config/meu-siga/keystore.properties`.
- Gera `src-tauri/target/android/Discens-Fatec_<v>_android_FTC.apk` (universal, aarch64 + x86_64) e imprime SHA-256.

### Instalação Linux

```bash
sudo dpkg -i src-tauri/target/release/bundle/deb/Discens-Fatec_<v>_amd64_FTC.deb
```

---

## 17. Estado da auditoria e dívida técnica

Corrigido nesta rodada (não regredir):

- cookies agora preservam domínio/path e nunca apagam cookies de outros sites no logout;
- `logout_inner` limpa cookies antes de fechar janelas;
- `clear_local_data` remove legados, continua após falhas e reporta erro agregado;
- `db::diff` detecta remoções; `grade_map` usa tupla (sem colisão por `|`);
- código morto de TS/CSS e os comandos `finish_login`/`list_changes` foram removidos;
- calendário do semestre não gera mais semana vazia; menu mobile fecha pelo próprio botão;
- `busy` do login persiste até o evento; chaves React dos grupos de materiais e das faltas são únicas;
- `renew_session` não abre mais webview; a renovação é só probe e limpa os cookies quando a sessão expirou;
- cookies do login só são persistidos depois de o probe validar a sessão;
- `sections.rs` só devolve `SESSION_EXPIRED` em redirecionamento real para o login.

Pendências conhecidas (priorizadas):

**Privacidade/segurança**
- `download.rs` usa `unsafe { JavaVM::from_raw / JObject::from_raw }` sem validação extra.

**Correção**
- `download.rs`: `response.bytes()` carrega o arquivo inteiro em memória; nomes reservados do Windows não são tratados.

**Performance**
- `sections.rs`: ~12 requisições sequenciais por refresh; `fetch_materials` faz POST por disciplina em série.
- `session.rs`: `status()` consulta o keyring de forma síncrona a cada chamada.
- `db.rs`: schema executado em toda conexão.

**Código morto**

> Já removidos: `finish_login`, `list_changes`, exports TS sem uso, campos `checkedAt`/`cookieNames`/`capturedAt`/`persisted` e CSS `.ni`/`.tablewrap`/`.empty-state`.

**Estilo**
- Vários `collapsible_if` no clippy (pré-existentes).
- Estilos inline repetidos em páginas; `window.confirm` para ações destrutivas.

---

## 18. Mapa rápido de arquivos

| Arquivo | Papel |
|---|---|
| `src/App.tsx` | estado global, IPC, eventos, tema, ações de sessão |
| `src/components/Sidebar.tsx` | navegação, tema, menus de sessão |
| `src/components/Modal.tsx` | modal acessível reutilizável |
| `src/components/SemesterAgenda.tsx` | calendário do semestre |
| `src/pages/*.tsx` | telas |
| `src/components/notas/*` | editor e fluxo da foto da lousa |
| `src/components/integrations/*` | cartões de integração |
| `src/lib/notas.ts` | formatação de anotações |
| `src/lib/academic.ts` | regras acadêmicas e derivações |
| `src/lib/format.ts` | formatação de datas/nomes |
| `src/lib/theme.ts` | temas, tokens e logos |
| `src/lib/googleCalendar.ts` | eventos para exportação |
| `src/types.ts` | contrato TS do `StudentData` |
| `src/App.css` | todo o CSS |
| `src-tauri/src/lib.rs` | registro de plugins/comandos, tray, auto-refresh |
| `src-tauri/src/session.rs` | sessão, cookies, keyring, probe |
| `src-tauri/src/login.rs` | login desktop/mobile, renovação |
| `src-tauri/src/scrape.rs` | GXState/AES, POST/GET, extração |
| `src-tauri/src/sections.rs` | orquestração e parsers do SIGA |
| `src-tauri/src/db.rs` | SQLite, snapshots, diff |
| `src-tauri/src/download.rs` | materiais |
| `src-tauri/src/google_calendar.rs` | OAuth e Calendar API |
| `src-tauri/src/notes.rs` | banco de notas, FTS5 e arquivos `.md` |
| `src-tauri/src/gemini.rs` | cliente Gemini |
| `src-tauri/src/google_ia.rs` | cofre e configuração da IA |
| `src-tauri/src/lousa.rs` / `lousa/img.rs` | validação, limpeza e fila da lousa |
| `src-tauri/src/notifications.rs` | notificações |
| `src-tauri/src/privacy.rs` | apagar dados locais |
| `src-tauri/src/secrets.rs` | keyring |
| `scripts/release-deb.mjs` | release Linux + Windows |
| `scripts/release-android.mjs` | release Android |
| `scripts/google-oauth-env.mjs` | carrega credenciais de build |

---

## 19. Glossário

- **SIGA Alunos:** sistema acadêmico do Centro Paula Souza.
- **GXState:** estado JSON embutido nas páginas do SIGA, usado para eventos AJAX.
- **Probe:** GET em `APP_URL` para verificar se a sessão ainda está autenticada.
- **Snapshot:** `StudentData` completo salvo no SQLite a cada carga.
- **Sessão persistida:** cookies guardados no keyring e restaurados no boot.
- **Projeção:** aula/prazo futuro sem data explícita, inferido do horário semanal.

---

## 20. Checklist antes de concluir uma mudança

1. O comportamento é o mesmo em desktop e Android (quando aplicável)?
2. `cargo fmt`, `cargo test`, `cargo clippy` e `npx tsc --noEmit` passam?
3. Atualizou `types.ts` **e** a struct Rust se mudou o contrato?
4. Registrou o comando em `lib.rs` se criou um novo?
5. Não introduziu segredo, log sensível ou dependência desnecessária?
6. Mensagens novas estão em pt-BR e no tom do app?
7. Se mexeu em release, gerou **APK + DEB + EXE na mesma versão, todos com o sufixo `_FTC`**, fez o bump correto (patch/minor/major), sincronizou `tauri.properties` e confirmou as credenciais Google?
8. Se a mudança afeta privacidade, o botão “Sair e apagar dados locais” continua cobrindo o novo dado?
