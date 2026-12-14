import { execFileSync } from "node:child_process";

const [file, version] = process.argv.slice(2);
const field = (name) =>
  execFileSync("dpkg-deb", ["--field", file, name], { encoding: "utf8" }).trim();

const arch = field("Architecture");
const actual = field("Version");
const depends = field("Depends");
console.log(`Pacote Debian ${actual} (${arch}). Dependências: ${depends}`);
if (arch !== "amd64" || actual !== version) {
  throw new Error(`Esperado pacote amd64 na versão ${version}.`);
}

const packages = depends.split(/[,|]/).map((part) => part.trim().split(/[\s:(]/)[0]);
for (const alternatives of [
  ["libwebkit2gtk-4.1-0"],
  ["libgtk-3-0", "libgtk-3-0t64"],
  ["libayatana-appindicator3-1", "libappindicator3-1"],
]) {
  if (!alternatives.some((name) => packages.includes(name))) {
    throw new Error(`Dependência ausente no pacote: ${alternatives.join(" ou ")}.`);
  }
}
