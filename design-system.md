# design-system.md — Design do Discens para agentes de IA

Guia visual e de interface do Discens. Leia junto com o `AGENTS.md` (regras de projeto, stack e IPC). Este arquivo cobre só **como a interface deve parecer e se comportar**.

Fonte da verdade: `src/styles/discens.css` (layout novo, classes `d-`). O `src/App.css` é o CSS **legado**: ainda serve algumas telas, mas não deve receber estilo novo.

---

## 1. Princípios

- **Acolhedor, calmo e direto.** É um app de estudante. Nada de visual "painel corporativo" nem de excesso de cor.
- **Neutro com um único acento.** Superfícies quase sem cor, uma cor de destaque (`--accent`) e três cores semânticas (`--ok`, `--caution`, `--warn`).
- **Cantos arredondados, bordas finas, sombras suaves.** Cartões claros, chips e pílulas.
- **Restrição.** Um cartão por assunto, pouco texto, uma ação principal por área.
- **Português do Brasil**, tom humano e sem jargão técnico. O nome do produto na UI é sempre **Discens** (nunca "Meu SIGA" nem "Pauta").
- **Sem Tailwind, shadcn, lucide ou biblioteca de componentes.** CSS puro, SVG inline próprio.

---

## 2. Tokens

Definidos em `:root` e redefinidos por `data-theme` (`claro` | `escuro`) e `data-contrast="alto"` no `<html>`. **Use sempre as variáveis. Nunca escreva cor fixa** em componente novo.

### 2.1 Cores base

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--bg` | `#F6F6F3` | `#1C1D21` | fundo da página e dos campos |
| `--surface` | `#FDFDFB` | `#232428` | cartões, modais, popovers |
| `--alt` | `#EFEFEB` | `#2A2C31` | fundo secundário, hover, blocos internos |
| `--border` | `#E3E3DE` | `#34363C` | bordas |
| `--text` | `#2B2D31` | `#DEDFE3` | texto principal |
| `--muted` | `#62666D` | `#9B9EA6` | texto secundário |
| `--accent` | `#3A6A9E` | `#86A9D4` | destaque, ação principal, foco |
| `--on-accent` | `#FFFFFF` | `#17191D` | texto sobre o acento |
| `--warn` | `#AD5049` | `#DE8F88` | erro, risco, ação destrutiva |
| `--caution` | `#8C6820` | `#D3B26E` | atenção |
| `--ok` | `#3B7C55` | `#82BE98` | sucesso, conectado |
| `--track` | `#E8E8E3` | `#33353B` | trilho de barras e interruptores |

### 2.2 Derivados

- Fundos suaves: `--accent-soft`, `--ok-soft`, `--warn-soft`, `--caution-soft` (mistura de ~12% da cor com `--surface`).
- Cartão: `--card-line` (borda), `--card-hi` (brilho interno no topo), `--card-shadow`, `--card-shadow-up` (hover), `--card-pad` (22px).
- Controles interativos (bordas de chip, campo e interruptor): `--ctl` (`#8A8D93` claro, `#7C8088` escuro). É mais forte que `--border` de propósito, para o controle ser visível.
- Barras: `--bar`, `--bar-watch`, `--bar-risk`.
- Sombra geral: `--shadow`.

### 2.3 Forma, tipografia e movimento

| Item | Valor |
|---|---|
| Raio de cartão | `--rc: 16px` |
| Raio de botão/campo | `--rb: 10px` (campos e blocos internos usam 10–12px) |
| Fonte | **Inter** 400/500/600 (`@fontsource/inter`); `--fd`/`--fm` herdam |
| `h1` | 30px (25px em ≤719px), peso `--fwd` (650), `letter-spacing:-.025em` |
| Título de cartão (`h2`) | 15px, peso 650 |
| Texto de apoio | 12.5px–13px, `--muted` |
| Números | `font-variant-numeric: tabular-nums` |
| Easing padrão | `--ease: cubic-bezier(.22,.8,.24,1)`; `--ease-io` para vai-e-volta |
| Transições | 180ms em cor/borda, 250ms em sombra |

### 2.4 Temas

- `auto` segue o sistema; `claro` é o padrão; `escuro`. Escolha em `ThemeToggle`, salva em `localStorage["meu-siga-theme"]` (`lib/theme.ts`).
- **Alto contraste** é um modificador à parte (`data-contrast="alto"`, `localStorage["discens-alto-contraste"]`), com paletas próprias para claro e escuro. Todo componente novo precisa funcionar nos 4 casos (claro, escuro, claro+alto, escuro+alto). Usar só variáveis garante isso.
- Os temas antigos (okabe, grafite, vinho…) estão aposentados e migram para `claro` ou `escuro` (`RETIRED_THEMES`). Não crie tema novo.

---

## 3. Layout

- `.d-app`: grade com **barra lateral** (`.d-rail`, 200px, flutuante, raio 22px, translúcida) + `.d-main` (padding `28px 32px 56px`).
- Abaixo de **720px**, a barra lateral vira **barra inferior** (`.d-tabbar`, `.d-tab`) mais uma `.d-topbar`; o padding da página diminui.
- Páginas começam com `<div className="d-page">`: coluna única, `gap:20px`, `max-width:1180px`, centralizada. `d-page d-narrow` limita a 720px (usada em Configurações).
- Os filhos diretos de `.d-page` entram com `fadeUp` escalonado (≈40ms entre eles). Não reimplemente isso.
- Todo conteúdo de página começa com **`PageHeader`** (`eyebrow`, `title`, `sub`, `extra`, `showRefresh`).
- Breakpoints em uso: `719px` (mobile, o principal), `899px`, `1099px`, `640px`/`560px`/`520px`/`380px` (ajustes pontuais). Priorize **720px**.
- Sem router: a navegação é um `useState<Screen>` em `App.tsx`.

---

## 4. Componentes

### 4.1 Compartilhados (`src/components/`)

| Componente | Para quê |
|---|---|
| `PageHeader` | cabeçalho de página, com chip "Atualizado…" opcional |
| `Seg` | controle segmentado (`variant="seg"`) ou abas sublinhadas (`variant="tabs"`), com indicador deslizante |
| `Bar` / `Collapse` | barra de progresso (`role="progressbar"`) e seção recolhível |
| `SwitchRow` | linha com interruptor (`role="switch"`/`aria-checked`) |
| `ConfirmDialog` | confirmação destrutiva. **Não use `window.confirm` em código novo** |
| `Modal` | modal com foco, Escape e restauração de foco |
| `Ic` | ícones de traço (`<Ic name="refresh" size={16}/>`); novos ícones entram no `PATHS` de `Ic.tsx` |
| `Icons.tsx` | SVGs de marca/ilustração (18×18, `aria-hidden`) |
| `ThemeToggle`, `Brand`, `PastaGlifo`, `ExploradorBase` | tema, logo, pastas e explorador de arquivos (Materiais e seletor do chat) |

### 4.2 Classes utilitárias (`d-`)

**Superfícies**
- `.d-card`: fundo `--surface`, borda `--card-line`, raio 16px, padding `--card-pad`, brilho interno. Cartões clicáveis (`a`, `button`, `[role=button]`) sobem 1px no hover.
- `.d-card-h`: cabeçalho de cartão (título à esquerda, apoio à direita).
- `.d-set` + `.d-set-h` + `.d-set-card` + `.d-set-row`: grupos de Configurações (título pequeno em caixa normal, cartão com linhas separadas por borda).
- `.d-hero`: cartão grande de destaque (gradiente suave do acento).
- `.d-kpi` (`.d-lab`, `.d-val`, `.d-hint`): número grande com rótulo.
- `.d-callout`: bloco de aviso em tom de acento.

**Ações**
- `.d-btn`: botão padrão (40px, borda, fundo `--surface`). Variantes: `.d-pri` (acento, **uma por área**), `.d-danger` (preenchido vermelho, só em diálogo de confirmação), `.d-dg` (contorno vermelho, ação destrutiva no meio da tela), `.d-sm2` (34px).
- `.d-chip`: pílula de 36px, filtro ou ação leve. `aria-pressed="true"` ou `.d-on` marca ativo.
- `.d-link`: texto de ação em acento. `.d-iconbtn`: botão só de ícone (38px).

**Status e avisos**
- `.d-pill`: selo de 22–24px. Variantes `.d-ok`, `.d-watch`, `.d-risk`/`.d-limit`, `.d-acc`.
- `.d-notice`: aviso de erro (fundo `--warn-soft`). `.d-notice.d-neutral`: mensagem informativa. Use `<span className="d-grow">` para o texto.
- `.d-banner` (`.d-err`, `.d-banner-warn`): faixa de topo.
- `.d-empty`: estado vazio (`h2` + texto + lista opcional).

**Formulário**
- Campo de texto: altura 38–42px, `border:1px solid var(--ctl)`, fundo `--bg`, foco com `border-color:var(--accent)` e anel `0 0 0 3px var(--accent-soft)`. Ver `.d-int-field`.
- Interruptores: `.d-swrow`/`.d-switch` (trilho `--track`, acento quando ligado).

**Camadas**
- `.d-scrim` (fundo escurecido) + `.d-dlg` (diálogo centralizado, 460px) ou `.d-sheetbox` (folha de baixo, no mobile). `.d-pop` é o popover.

### 4.3 Padrão "cartão de integração" (`d-int-*`)

Referência recente e completa: `src/components/integrations/GoogleCalendarCard.tsx`.

```
<section class="d-card d-int">
  <header class="d-int-head">  logo 44px · título+descrição · .d-pill de status
  <div class="d-int-body">     campos (.d-int-field), blocos de número (.d-int-stats), conta (.d-int-account)
  <div class="d-int-acts">     .d-btn.d-pri primeiro, secundários, destrutivo com .d-int-end (à direita)
  .d-notice (erro) / .d-notice.d-neutral (mensagem)
  <ConfirmDialog …/>           para desconectar/apagar
```

Receita para telas novas: cartão → cabeçalho com título e descrição curta → corpo com no máximo um bloco de campos → linha de ações com **um** botão primário → avisos no fim.

---

## 5. Movimento

- Entrada de página/seção: `fadeUp` (12px, ~460ms). Modais: `popIn`; folhas: `sheetIn`; gavetas: `drawerIn`. Saída com a classe `.d-closing` (hook `useExit`).
- Botões afundam em `:active` (`scale(.97)`).
- A troca de tema usa View Transition; `html.d-theme-fade` desliga transições durante ela.
- **Sempre respeite `prefers-reduced-motion`.** Animações novas precisam de fallback sem movimento.
- Anime só `transform`, `opacity` e cores. Evite largura/altura.

---

## 6. Acessibilidade (obrigatório)

- Modais: foco inicial no controle seguro, `Escape` fecha, devolve o foco, `role="dialog"`/`alertdialog` + `aria-modal`.
- Ícones decorativos: `aria-hidden="true"`. Botão só de ícone: `aria-label`.
- Estado: `aria-pressed` (chips, seg), `aria-selected` (abas), `aria-current="page"` (navegação), `aria-checked` (interruptores).
- Barras: `role="progressbar"` com `aria-valuenow/min/max`.
- Mensagens: `role="alert"` para erro, `role="status"` para informação.
- Alvos de toque ≥ 36–40px (≥ 44px em abas e botões de mobile).
- Contraste: não use cor sozinha para comunicar estado; combine com texto ou ícone.
- Limitação conhecida: menus `role="menu"` não têm navegação por setas.

---

## 7. Regras para quem for editar a interface

**Faça**
1. Estilo novo vai em `src/styles/discens.css`, com prefixo `d-` (um prefixo por feature, como `d-int-`, `d-chat-`, `d-ob-`).
2. Reuse `d-card`, `d-btn`, `d-pill`, `d-notice`, `PageHeader`, `ConfirmDialog`, `Seg`, `SwitchRow` antes de criar algo.
3. Use só variáveis de tema e confira em claro, escuro e alto contraste.
4. Teste no mobile (≤719px): botões em largura total quando fizer sentido, sem rolagem horizontal.
5. Textos novos em pt-BR, curtos e acolhedores.
6. Para ver telas sem login: `npm run dev:mock`.

**Não faça**
- Não adicione Tailwind, shadcn, lucide, nem biblioteca de UI/animação.
- Não escreva cor hexadecimal em componente; se faltar um token, adicione-o aos temas (`claro`, `escuro` e alto contraste).
- Não crie tema novo nem seletor de modelo/tema extra.
- Não use `window.confirm` nem estilo inline repetido em código novo.
- Não use HTML5 drag-and-drop (quebra com o `dragDrop` do Tauri no Windows); a árvore de anotações usa arrastar por ponteiro.
- Não adicione comentários ao código sem pedido (regra do projeto).

---

## 8. Dívida de design conhecida

- `GoogleIaCard.tsx` ainda usa as classes legadas `card integration-*` (`App.css`). O cartão do Calendar já migrou para `d-int-*`. Ao migrar o da IA, dá para remover as regras `integration-*` do `App.css`.
- Há estilo inline legado em várias páginas, e `window.confirm` em ações destrutivas antigas.
- `App.css` (~3.000 linhas) mistura regras vivas e mortas; confirme o uso antes de apagar.

---

## 9. Mapa rápido

| O que | Onde |
|---|---|
| Tokens, temas, componentes `d-` | `src/styles/discens.css` |
| CSS legado | `src/App.css` |
| Temas e logos | `src/lib/theme.ts` |
| Preferências (tema, página inicial, cartões) | `src/lib/prefs.ts` |
| Componentes compartilhados | `src/components/` |
| Ícones | `src/components/Ic.tsx` (traço) e `Icons.tsx` (marca) |
| Páginas | `src/pages/` |
| Exemplo de cartão novo | `src/components/integrations/GoogleCalendarCard.tsx` |
| Exemplo de grupo de configurações | `src/pages/Settings.tsx` |
