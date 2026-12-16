import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

// Storage keys and migration identifiers must stay readable across upgrades.
const legacy = /cc\s+switch|cc-?switch\.(?:io|com|log)\b|farion1231|cc-switch-sync|\.cc-switch[\\/]|https?:\/\/[^\s"'<>]*cc-switch/i;
function check(path, content) {
  const match = legacy.exec(content);
  if (match) throw new Error(`Legacy branding in ${path}: ${match[0]}`);
}
function checkTranslation(path, value) {
  if (typeof value === "string") {
    assert.ok(!/cc[\s-]?switch/i.test(value), path);
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) checkTranslation(path + "." + key, item);
  }
}
for (const file of readdirSync("src/i18n/locales").filter(f => f.endsWith(".json"))) {
  checkTranslation(file, JSON.parse(readFileSync(join("src/i18n/locales", file), "utf8")));
}
const config = readFileSync("src-tauri/tauri.conf.json", "utf8");
check("tauri.conf.json", config);
assert.equal(JSON.parse(config).productName, "Aittcoway");
assert.ok(readFileSync("dist/index.html", "utf8").includes("<title>Aittcoway</title>"));
const files = readdirSync("dist", { recursive: true }).filter(f => /\.(html|js|css|svg)$/i.test(f));
assert.ok(files.some(f => f.endsWith(".js")));
for (const file of files) check(file, readFileSync(join("dist", file), "utf8"));
console.log("Aittcoway branding verified in translations, metadata and", files.length, "renderer files.");
