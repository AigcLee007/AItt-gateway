import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const cargo = readFileSync("src-tauri/Cargo.toml", "utf8");
const lock = readFileSync("src-tauri/Cargo.lock", "utf8");
const releaseWorkflow = readFileSync(".github/workflows/release.yml", "utf8");
assert.equal(cargo.match(/^version = "([^"]+)"/m)?.[1], pkg.version);
assert.equal(config.version, pkg.version);
assert.equal(
  lock.match(/name = "aittcoway"\r?\nversion = "([^"]+)"/)?.[1],
  pkg.version,
);
if (process.env.RELEASE_TAG)
  assert.equal(process.env.RELEASE_TAG, `v${pkg.version}`);
assert.equal(config.bundle.createUpdaterArtifacts, false);
assert.equal(config.plugins.updater, undefined);
assert.ok(!releaseWorkflow.includes("TAURI_SIGNING_PRIVATE_KEY"));
for(const target of ["x86_64-pc-windows-msvc","aarch64-apple-darwin","x86_64-apple-darwin"])assert.ok(releaseWorkflow.includes(target));
assert.ok(releaseWorkflow.includes("scripts/deploy-release.sh"));
console.log("Unsigned multi-platform release configuration verified for " + pkg.version);

const nsis = config.bundle.windows.nsis;
assert.deepEqual(nsis.languages, ["SimpChinese"]);
assert.equal(nsis.displayLanguageSelector, false);
assert.equal(nsis.installerIcon, "icons/icon.ico");
assert.ok(config.bundle.icon.includes(nsis.installerIcon));
for (const key of ["headerImage", "sidebarImage"]) {
  const bitmap = readFileSync("src-tauri/" + nsis[key]);
  assert.equal(bitmap.toString("ascii", 0, 2), "BM");
  assert.equal(bitmap.readUInt16LE(28), 24);
  assert.equal(bitmap.readUInt32LE(18) * (key === "sidebarImage" ? 314 : 57),
    bitmap.readUInt32LE(22) * (key === "sidebarImage" ? 164 : 150));
}
const hooks = readFileSync("src-tauri/" + nsis.installerHooks, "utf8");
assert.match(hooks, /MUI_UNICON .*icon\.ico/);
assert.match(hooks, /MUI_HEADERIMAGE_UNBITMAP .*header\.bmp/);
assert.match(hooks, /MUI_CUSTOMFUNCTION_GUIINIT /);
assert.match(hooks, /MUI_CUSTOMFUNCTION_UNGUIINIT /);
console.log("Chinese Windows installer and uninstaller assets verified");
