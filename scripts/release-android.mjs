#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { resolve } from "node:path";
import { loadGoogleOAuthEnv } from "./google-oauth-env.mjs";

const root = resolve(import.meta.dirname, "..");
const version = JSON.parse(
  readFileSync(resolve(root, "package.json"), "utf8"),
).version;
const outputDir = resolve(root, "src-tauri/target/android");
const apkSource = resolve(
  root,
  "src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk",
);
const apkTarget = resolve(outputDir, `Pauta_${version}_android_FTC.apk`);

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

const home = process.env.HOME;
if (!home) {
  fail("HOME não está definido.");
}

const androidHome =
  process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? resolve(home, "Android/Sdk");
const ndkHome =
  process.env.NDK_HOME ??
  resolve(androidHome, "ndk/27.2.12479018");
const keystore = resolve(home, ".config/meu-siga/keystore.properties");
loadGoogleOAuthEnv(home, fail);

for (const [label, path] of [
  ["Android SDK", androidHome],
  ["Android NDK", ndkHome],
  ["assinatura Android", keystore],
]) {
  if (!existsSync(path)) {
    fail(`${label} não encontrado em ${path}.`);
  }
}

const env = {
  ...process.env,
  ANDROID_HOME: androidHome,
  ANDROID_SDK_ROOT: androidHome,
  NDK_HOME: ndkHome,
};

console.log(`\nGerando Pauta ${version} para Android...\n`);
execFileSync("npm", ["run", "build"], { cwd: root, stdio: "inherit", env });
execFileSync(
  "npx",
  ["tauri", "android", "build", "--apk", "--target", "aarch64", "x86_64", "--ci"],
  { cwd: root, stdio: "inherit", env },
);

if (!existsSync(apkSource)) {
  fail(`O build terminou, mas ${apkSource} não foi encontrado.`);
}

mkdirSync(outputDir, { recursive: true });
copyFileSync(apkSource, apkTarget);

const digest = createHash("sha256")
  .update(readFileSync(apkTarget))
  .digest("hex");
const size = (statSync(apkTarget).size / 1024 / 1024).toFixed(1);

console.log(`\nAPK: ${apkTarget}`);
console.log(`Tamanho: ${size} MB`);
console.log(`SHA-256: ${digest}\n`);
