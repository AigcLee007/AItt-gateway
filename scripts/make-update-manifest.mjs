import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const [source, output] = process.argv.slice(2);
assert.ok(source && output, "Pass bundle directory and output directory");
assert.notEqual(resolve(source), resolve(output));
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const name = `Aittcoway_${version}_x64-setup.exe`;
assert.ok(readdirSync(source).includes(name), `Missing ${name}`);
const signature = readFileSync(join(source, `${name}.sig`), "utf8").trim();
assert.ok(signature, "Missing updater signature");
const hash = createHash("sha256")
  .update(readFileSync(join(source, name)))
  .digest("hex");
mkdirSync(output, { recursive: true });
copyFileSync("scripts/download-site/index.html", join(output, "index.html"));
for (const file of [name, `${name}.sig`])
  copyFileSync(join(source, file), join(output, file));
const manifest = {
  version,
  notes: `Aittcoway ${version}`,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature,
      url: `https://apiapi.work/aittcoway/releases/${version}/${name}`,
    },
  },
};
writeFileSync(
  join(output, "latest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
writeFileSync(join(output, "SHA256SUMS"), `${hash}  ${name}\n`);
console.log(`Prepared signed updater release ${version}`);
