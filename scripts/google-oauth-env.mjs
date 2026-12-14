import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export function loadGoogleOAuthEnv(home, fail) {
  const path = resolve(home, ".config/meu-siga/google-oauth.env");
  if (!existsSync(path)) {
    fail(
      `Credenciais do Google Calendar não encontradas em ${path}. ` +
        "Crie o arquivo com PAUTA_GOOGLE_CLIENT_ID e PAUTA_GOOGLE_CLIENT_SECRET.",
    );
  }

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    let content = line.trim();
    if (!content || content.startsWith("#")) {
      continue;
    }
    if (content.startsWith("export ")) {
      content = content.slice(7).trim();
    }
    const separator = content.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    const key = content.slice(0, separator).trim();
    let value = content.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key !== "PAUTA_GOOGLE_CLIENT_ID" && key !== "PAUTA_GOOGLE_CLIENT_SECRET") {
      continue;
    }
    if (process.env[key] && process.env[key] !== value) {
      fail(`${key} diverge entre o ambiente e ${path}. Confira o projeto OAuth antes de gerar a versão.`);
    }
    process.env[key] = value;
  }

  if (!process.env.PAUTA_GOOGLE_CLIENT_ID) {
    fail("PAUTA_GOOGLE_CLIENT_ID não está definido no arquivo de credenciais.");
  }
  if (!process.env.PAUTA_GOOGLE_CLIENT_SECRET) {
    fail("PAUTA_GOOGLE_CLIENT_SECRET não está definido no arquivo de credenciais.");
  }
  console.log(`Credenciais do Google Calendar carregadas de ${path}.`);
}
