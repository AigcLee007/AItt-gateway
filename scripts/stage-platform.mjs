import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const [target, output] = process.argv.slice(2);
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const supported = [
  "x86_64-pc-windows-msvc",
  "aarch64-apple-darwin",
  "x86_64-apple-darwin",
];
assert.ok(supported.includes(target), "Unsupported release target");
mkdirSync(output, { recursive: true });
const bundle = join("src-tauri/target", target, "release/bundle");
if (target.includes("windows")) {
  const name = "Aittcoway_" + version + "_x64-setup.exe";
  copyFileSync(join(bundle, "nsis", name), join(output, name));
} else {
  const arch = target.split("-")[0];
  const dmgs = readdirSync(join(bundle, "dmg")).filter((file) =>
    file.endsWith(".dmg"),
  );
  assert.equal(dmgs.length, 1, "Expected one DMG for the target");
  copyFileSync(
    join(bundle, "dmg", dmgs[0]),
    join(output, "Aittcoway_" + version + "_" + arch + ".dmg"),
  );
  execFileSync("/usr/bin/tar", [
    "-czf",
    join(
      process.cwd(),
      output,
      "Aittcoway_" + version + "_" + arch + ".app.tar.gz",
    ),
    "-C",
    join(bundle, "macos"),
    "Aittcoway.app",
  ]);
}
