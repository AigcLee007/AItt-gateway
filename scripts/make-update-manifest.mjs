import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function createManifest(
  source,
  output,
  version,
  date = new Date().toISOString(),
) {
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.notEqual(resolve(source), resolve(output));
  const prefix = "Aittcoway_" + version;
  const definitions = {
    "windows-x86_64": { update: prefix + "_x64-setup.exe" },
    "darwin-aarch64": {
      update: prefix + "_aarch64.app.tar.gz",
      download: prefix + "_aarch64.dmg",
    },
    "darwin-x86_64": {
      update: prefix + "_x86_64.app.tar.gz",
      download: prefix + "_x86_64.dmg",
    },
  };
  const required = Object.values(definitions).flatMap(({ update, download }) =>
    download ? [update, download] : [update],
  );
  assert.deepEqual(
    readdirSync(source).sort(),
    [...required].sort(),
    "Release must contain exactly the three platforms and their update archives",
  );
  mkdirSync(output, { recursive: true });
  const hashes = {};
  for (const name of required) {
    assert.ok(statSync(join(source, name)).isFile(), "Missing " + name);
    const bytes = readFileSync(join(source, name));
    assert.ok(bytes.length, "Empty " + name);
    hashes[name] = createHash("sha256").update(bytes).digest("hex");
    copyFileSync(join(source, name), join(output, name));
  }
  const base = "https://apiapi.work/aittcoway/releases/" + version + "/";
  const platforms = Object.fromEntries(
    Object.entries(definitions).map(([key, { update, download = update }]) => [
      key,
      {
        url: base + update,
        sha256: hashes[update],
        size: statSync(join(source, update)).size,
        download_url: base + download,
        download_sha256: hashes[download],
      },
    ]),
  );
  const manifest = {
    version,
    notes: version === "0.4.8"
      ? "支持在 Codex 内切换 GPT、Gemini 和 Claude，修复重新应用配置后模型列表丢失的问题。升级后请在「模型」页获取模型，点击「在 Codex 中配置全部模型」，再通过中转站应用并启动。"
      : "Aittcoway " + version,
    pub_date: date,
    platforms,
  };
  writeFileSync(
    join(output, "latest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  writeFileSync(
    join(output, "SHA256SUMS"),
    required
      .sort()
      .map((name) => hashes[name] + "  " + name + "\n")
      .join(""),
  );
  copyFileSync("scripts/download-site/index.html", join(output, "index.html"));
  copyFileSync(
    "scripts/download-site/platform.js",
    join(output, "platform.js"),
  );
  return manifest;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [source, output] = process.argv.slice(2);
  assert.ok(
    source && output,
    "Pass combined artifact directory and output directory",
  );
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  createManifest(source, output, version);
  console.log("Prepared unsigned Windows and macOS release " + version);
}
