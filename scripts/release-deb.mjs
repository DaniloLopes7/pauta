#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadGoogleOAuthEnv } from "./google-oauth-env.mjs";

const root = resolve(import.meta.dirname, "..");
const packagePath = resolve(root, "package.json");
const tauriPath = resolve(root, "src-tauri/tauri.conf.json");
const cargoPath = resolve(root, "src-tauri/Cargo.toml");

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) =>
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function bumpPatch(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) {
    fail(`Versão atual inválida: ${version}`);
  }
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

const requested = process.argv[2]?.trim();
const current = readJson(packagePath).version;
const next = requested || bumpPatch(current);

if (!/^\d+\.\d+\.\d+$/.test(next)) {
  fail(`Versão inválida: ${next}. Use o formato MAJOR.MINOR.PATCH.`);
}

const windowsTarget = "x86_64-pc-windows-msvc";
const debDir = resolve(root, "src-tauri/target/release/bundle/deb");
const exeDir = resolve(
  root,
  `src-tauri/target/${windowsTarget}/release/bundle/nsis`,
);
const builtDebPath = resolve(debDir, `Pauta_${next}_amd64.deb`);
const builtExePath = resolve(exeDir, `Pauta_${next}_x64-setup.exe`);
const debPath = resolve(debDir, `Pauta_${next}_amd64_FTC.deb`);
const exePath = resolve(exeDir, `Pauta_${next}_x64-setup_FTC.exe`);
for (const artifact of [builtDebPath, builtExePath, debPath, exePath]) {
  if (existsSync(artifact)) {
    fail(
      `O pacote ${artifact} já existe. Escolha outra versão para não substituí-lo.`,
    );
  }
}

const home = process.env.HOME;
if (!home) {
  fail("HOME não está definido; não é possível localizar as ferramentas do build.");
}
const localBin = resolve(home, ".local/bin");
const cargoBin = resolve(home, ".cargo/bin");
const nsisDir = resolve(home, ".local/nsis");
loadGoogleOAuthEnv(home, fail);
const buildEnv = {
  ...process.env,
  PATH: `${localBin}:${cargoBin}:${process.env.PATH ?? ""}`,
  NSISDIR: nsisDir,
  XWIN_CACHE_DIR: resolve(home, ".cache/xwin"),
};

for (const tool of [
  resolve(cargoBin, "cargo-xwin"),
  resolve(localBin, "clang-cl"),
  resolve(localBin, "lld-link"),
  resolve(localBin, "llvm-lib"),
  resolve(localBin, "llvm-rc"),
  resolve(localBin, "makensis"),
]) {
  if (!existsSync(tool)) {
    fail(
      `Ferramenta ausente para gerar o .exe: ${tool}. ` +
        "Instale cargo-xwin, LLVM/LLD, NSIS e o target x86_64-pc-windows-msvc.",
    );
  }
}

if (next !== current) {
  console.log(`\nAtualizando versão ${current} → ${next}...`);
  execFileSync(
    "npm",
    ["version", next, "--no-git-tag-version", "--allow-same-version"],
    { cwd: root, stdio: "inherit" },
  );

  const tauri = readJson(tauriPath);
  tauri.version = next;
  writeJson(tauriPath, tauri);

  const cargo = readFileSync(cargoPath, "utf8");
  const updatedCargo = cargo.replace(
    /^version = "[^"]+"/m,
    `version = "${next}"`,
  );
  if (updatedCargo === cargo) {
    fail("Não foi possível atualizar a versão em src-tauri/Cargo.toml.");
  }
  writeFileSync(cargoPath, updatedCargo);
  console.log("Versões atualizadas em package.json, Cargo.toml e tauri.conf.json.\n");
}

console.log(`Gerando Pauta ${next} (.deb + .exe)...\n`);
execFileSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" });
execFileSync("npx", ["tauri", "build", "--bundles", "deb"], {
  cwd: root,
  stdio: "inherit",
  env: buildEnv,
});
execFileSync(process.execPath, ["scripts/check-deb.mjs", builtDebPath, next], {
  cwd: root,
  stdio: "inherit",
});
execFileSync(
  "npx",
  [
    "tauri",
    "build",
    "--runner",
    "cargo-xwin",
    "--target",
    windowsTarget,
    "--bundles",
    "nsis",
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: buildEnv,
  },
);

for (const artifact of [builtDebPath, builtExePath]) {
  if (!existsSync(artifact)) {
    fail(`O build terminou, mas ${artifact} não foi encontrado.`);
  }
}
renameSync(builtDebPath, debPath);
renameSync(builtExePath, exePath);

console.log(`\nPacote Linux: ${debPath}`);
console.log(`Instalador Windows: ${exePath}`);
console.log(`\nPara instalar no Linux com as dependências:\nsudo apt install "${debPath}"`);
console.log(`\nNo Windows, execute o instalador .exe gerado.\n`);
