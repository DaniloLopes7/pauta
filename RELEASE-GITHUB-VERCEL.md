# Release pelo GitHub Actions e publicação na landing (Vercel)

Guia para agentes de IA (e humanos) gerarem uma release completa do **Pauta** (ex-Discens Fatec) na nuvem do GitHub e publicarem os instaladores na landing page.

> Leia antes as **regras de ouro** do [`AGENTS.md`](AGENTS.md), principalmente: não faça commit, push, tag ou PR sem pedido explícito do dono; toda build é uma release completa com a mesma versão; todo artefato termina em `_FTC`.

---

## 1. Visão geral

| Item | Valor |
|---|---|
| Repositório | `DaniloLopes7/discens-fatec` (público) |
| Workflow | `.github/workflows/release.yml` (nome “Release”) |
| Plataformas geradas | Linux `.deb`, Windows `.exe` (NSIS), macOS `.dmg` (universal), Android `.apk` (universal, assinado) |
| Nome do produto | `Pauta` (identificador `app.pauta` desde a 2.9.0; antes era `com.dan.discensfatec`, e o app migra os dados no computador) |
| Landing | pasta `~/Downloads/pauta-site` (site estático) |
| Projeto Vercel | `pauta-site` |
| Domínio | **somente** `https://pauta-download.vercel.app`. Não adicione nem reative outros domínios. |

Por que GitHub Actions: o Mac do dono é Intel, sem Docker e sem as ferramentas de cross-compile; ele só gera APK e DMG localmente. O workflow gera as quatro plataformas com a mesma versão.

Por que os arquivos ficam na landing: é o endereço de download divulgado aos alunos, com links fixos por versão.

---

## 2. Pré-requisitos (já configurados)

| O quê | Onde |
|---|---|
| GitHub CLI | `~/.local/bin/gh` (logado como `DaniloLopes7`, escopos `repo` e `workflow`; o git usa o `gh` como credential helper) |
| Vercel CLI | `npx -y vercel@latest` (já logado) |
| Secrets do repositório | `PAUTA_GOOGLE_CLIENT_ID`, `PAUTA_GOOGLE_CLIENT_SECRET`, `ANDROID_KEYSTORE_B64`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` |
| Credenciais locais | `~/.config/meu-siga/google-oauth.env`, `~/.config/meu-siga/keystore.properties`, `~/.config/meu-siga/discens-fatec.jks` |

Confira com:

```bash
~/.local/bin/gh auth status
~/.local/bin/gh secret list -R DaniloLopes7/discens-fatec
npx -y vercel@latest whoami
```

**Nunca** imprima, comite ou cole em chat senhas, a keystore ou o client secret. Para atualizar um secret, envie o valor por pipe direto do arquivo para `gh secret set`.

> A keystore do Android é a criada neste Mac (não a original do Linux). APKs assinados com ela não atualizam instalações assinadas com a chave antiga. Não gere uma keystore nova.

---

## 3. Passo a passo da release

### 3.1 Escolher a versão (SemVer)

Siga o §16.1 do `AGENTS.md`: patch para correção, minor para funcionalidade ou mudança visível, major para quebra. Nunca reaproveite uma versão já publicada (veja os arquivos em `pauta-site/downloads/`).

### 3.2 Atualizar a versão nos quatro lugares

```bash
V=2.7.2   # exemplo
cd ~/Documents/GitHub/discens-fatec
npm version $V --no-git-tag-version --allow-same-version
sed -i '' "s/\"version\": \"[0-9.]*\"/\"version\": \"$V\"/" src-tauri/tauri.conf.json
sed -i '' "s/^version = \"[0-9.]*\"/version = \"$V\"/" src-tauri/Cargo.toml
# Android: versionName = V; versionCode = MAJOR*1000000 + MINOR*1000 + PATCH (ex.: 2.7.2 -> 2007002)
sed -i '' "s/^tauri.android.versionName=.*/tauri.android.versionName=$V/" src-tauri/gen/android/app/tauri.properties
sed -i '' "s/^tauri.android.versionCode=.*/tauri.android.versionCode=2007002/" src-tauri/gen/android/app/tauri.properties
(cd src-tauri && cargo check)   # atualiza o Cargo.lock
npx tsc --noEmit
```

O `versionCode` precisa ser **maior** que o da release anterior, senão o Android recusa a atualização.

### 3.3 Disparar o workflow

O workflow roda em três situações:

1. **Push para um branch `release/**`** (forma usada até aqui):
   ```bash
   git checkout -b release/$V
   git add -A && git commit -m "release: Pauta $V"
   git push -u origin release/$V
   ```
2. **Manual**, a partir do `main` (o arquivo do workflow já está no `main`):
   ```bash
   ~/.local/bin/gh workflow run release.yml -R DaniloLopes7/discens-fatec --ref main
   ```
3. **Push de tag `v*`** (só com pedido explícito do dono).

Push direto no `main` **não** dispara a build.

### 3.4 Acompanhar

```bash
~/.local/bin/gh run list -R DaniloLopes7/discens-fatec --limit 3
~/.local/bin/gh run watch <RUN_ID> -R DaniloLopes7/discens-fatec --exit-status --interval 60
```

Tempo típico: 10 a 25 min (Windows é o mais lento). Rode o `watch` em segundo plano.

Se um job falhar, os logs só ficam disponíveis pelo `gh run view --log-failed` depois que o run inteiro termina. Durante o run, use a API:

```bash
J=<JOB_ID>   # gh run view <RUN_ID> --json jobs
~/.local/bin/gh api --allow-escape-sequences repos/DaniloLopes7/discens-fatec/actions/jobs/$J/logs | sed 's/\x1b\[[0-9;]*m//g' | grep -n -i -B5 'error'
```

### 3.5 Baixar e conferir os artefatos

O job “Pacote final” junta tudo no artefato `pauta-release`, com `SHA256SUMS.txt`.

```bash
D=~/Documents/GitHub/discens-fatec/src-tauri/target/release-$V
mkdir -p $D
~/.local/bin/gh run download <RUN_ID> -R DaniloLopes7/discens-fatec -n pauta-release -D $D
cd $D && shasum -a 256 -c SHA256SUMS.txt
```

Arquivos esperados:

```
Pauta_<V>_amd64_FTC.deb
Pauta_<V>_x64-setup_FTC.exe
Pauta_<V>_universal_FTC.dmg
Pauta_<V>_android_FTC.apk
SHA256SUMS.txt
```

Verificações recomendadas:

```bash
# APK assinado com a keystore deste Mac (as duas impressões digitais devem ser iguais)
$(ls -d ~/Library/Android/sdk/build-tools/*/ | tail -1)apksigner verify --print-certs Pauta_${V}_android_FTC.apk | grep SHA-256
# compare com: keytool -list -v -keystore ~/.config/meu-siga/discens-fatec.jks -alias <alias>
#              (senha em keystore.properties; não imprima a senha)

# credenciais Google embutidas (deve imprimir 1 ou mais)
unzip -p Pauta_${V}_android_FTC.apk 'lib/arm64-v8a/*.so' | strings | grep -c 'apps.googleusercontent.com'
```

O `.exe` e o `.dmg` são comprimidos; não dá para procurar strings neles diretamente. O passo “Conferir credenciais Google” do workflow falha o job se os secrets estiverem ausentes.

---

## 4. Publicar na landing (Vercel)

> **Só mexa na landing depois que os 4 instaladores estiverem baixados e conferidos** (arquivo presente e não vazio, `shasum -c` ok, certificado do APK e credencial Google). Se o download travar ou falhar, pare: não apague os arquivos da versão anterior nem faça deploy. Em script automático, saia com erro em cada verificação (`|| exit 1`), em vez de confiar em `set -e`. Na 2.7.3, um download interrompido publicou a landing sem os arquivos e os links ficaram em 404 por alguns minutos.

### 4.1 Copiar os arquivos

```bash
cd ~/Downloads/pauta-site
rm -f downloads/Pauta_*_FTC.* downloads/SHA256SUMS.txt   # remove a versão anterior
cp ~/Documents/GitHub/discens-fatec/src-tauri/target/release-$V/* downloads/
```

### 4.2 Atualizar os links e textos em `index.html`

Os 8 botões de download (4 no hero, 4 na seção final) apontam para `/downloads/Pauta_<versão>_..._FTC.<ext>` com o atributo `download`. Troque a versão antiga pela nova em todo o arquivo:

```bash
OLD=2.7.1   # versão que está no ar
sed -i '' "s/Pauta_${OLD}_/Pauta_${V}_/g; s/Pauta-${OLD}-setup/Pauta-${V}-setup/g; s/Versão ${OLD}/Versão ${V}/g" index.html
grep -o 'href="/downloads/[^"]*"' index.html | sort | uniq -c   # devem ser 4 links, 2 vezes cada
```

Também aparecem a versão na animação de instalação (`Pauta-<V>-setup`), no comando do Linux (`sudo apt install ./Pauta_<V>_amd64_FTC.deb`) e no rodapé (`Versão <V>`).

Se mudar CSS ou JS da landing, atualize o `?v=` dos links de `style.css`, `main.js` e `painting.js` (o `vercel.json` manda cachear esses arquivos por 1 hora).

### 4.3 Publicar

```bash
cd ~/Downloads/pauta-site
npx -y vercel@latest --prod --yes --force
```

Use sempre `--force`: sem ele a Vercel já deduplicou um deploy e manteve a versão antiga no ar.

### 4.4 Verificar o que está no ar

```bash
B=https://pauta-download.vercel.app
for f in Pauta_${V}_x64-setup_FTC.exe Pauta_${V}_universal_FTC.dmg Pauta_${V}_amd64_FTC.deb Pauta_${V}_android_FTC.apk; do
  printf '%s: ' $f; curl -s -o /dev/null -w '%{http_code} %{size_download}B %{content_type}\n' "$B/downloads/$f"
done
curl -s "$B/?r=$RANDOM" | grep -o 'href="/downloads/[^"]*"' | sort -u
```

Todos devem responder `200`, com o mesmo tamanho dos arquivos locais. Às vezes a primeira consulta logo após o deploy ainda devolve a versão anterior; espere uns 10 s e repita.

---

## 5. Depois da release

- Se o dono pedir, faça o merge do branch `release/<V>` no `main` (`git checkout main && git merge --ff-only release/<V> && git push origin main`).
- Avise o dono sobre as limitações conhecidas:
  - **Android:** quem tem uma instalação assinada com a chave antiga precisa desinstalar antes.
  - **macOS:** o `.dmg` não é assinado pela Apple; aparece “desenvolvedor não identificado” (botão direito → Abrir).
  - **Windows:** pode aparecer o SmartScreen (“Mais informações → Executar assim mesmo”).
  - **Linux:** o pacote se chama `pauta` e não substitui o antigo `discens-fatec`.

---

## 6. Problemas já resolvidos (não regredir)

| Sintoma | Causa | Solução aplicada |
|---|---|---|
| `workflow release.yml not found on the default branch` | `workflow_dispatch` só funciona com o arquivo no branch padrão | gatilho por push em `release/**`; hoje o arquivo já está no `main` |
| Job Android falha em `android-actions/setup-android` | a ação tenta instalar o pacote obsoleto `tools` | o workflow usa o SDK que já vem no runner e instala só o NDK `27.2.12479018` |
| Push do workflow recusado | token sem escopo `workflow` | `gh auth refresh -h github.com -s workflow` |
| `git push` pede usuário | git sem credencial | `gh auth setup-git` |
