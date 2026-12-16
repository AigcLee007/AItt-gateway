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
assert.equal(config.bundle.createUpdaterArtifacts, true);
assert.deepEqual(config.plugins.updater.endpoints, [
  "https://apiapi.work/aittcoway/latest.json",
]);
assert.ok(config.plugins.updater.pubkey);
assert.ok(releaseWorkflow.includes("TAURI_SIGNING_PRIVATE_KEY"));
assert.ok(releaseWorkflow.includes("scripts/deploy-release.sh"));
console.log(`Release configuration verified for ${pkg.version}`);
