import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createManifest } from "./make-update-manifest.mjs";

export function verifyRelease(directory, tag, source = ".") {
  const manifest = JSON.parse(readFileSync(join(directory, "latest.json"), "utf8"));
  assert.equal(tag, `v${manifest.version}`, "Tag and manifest version differ");
  assert.equal(JSON.parse(readFileSync(join(source, "package.json"), "utf8")).version, manifest.version);
  const temporary = mkdtempSync(join(tmpdir(), "aittcoway-verify-"));
  try {
    const input = join(temporary, "input");
    // Rebuild only metadata from the original bytes, retaining the build's publication date.
    const names = readdirSync(directory).filter(name => name.startsWith("Aittcoway_"));
    mkdirSync(input);
    for (const name of names) copyFileSync(join(directory, name), join(input, name));
    const expected = createManifest(input, join(temporary, "expected"), manifest.version, manifest.pub_date);
    assert.deepEqual(manifest, expected, "Manifest URLs, sizes or hashes differ from release files");
    const required = [...names, "latest.json", "SHA256SUMS", "index.html", "platform.js"].sort();
    assert.deepEqual(readdirSync(directory).sort(), required, "Unexpected release files");
    for (const name of ["SHA256SUMS", "index.html", "platform.js"]) {
      const expectedPath = name === "SHA256SUMS"
        ? join(temporary, "expected", name)
        : join(source, "scripts/download-site", name);
      assert.deepEqual(readFileSync(join(directory, name)), readFileSync(expectedPath), `${name} differs`);
    }
    return { version: manifest.version, platforms: Object.keys(manifest.platforms), files: names.sort().map(name => {
      const bytes = readFileSync(join(directory, name));
      return { name, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
    }) };
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export async function verifyPublished(directory, report) {
  const root = "https://apiapi.work/aittcoway/";
  for (const name of ["latest.json", "index.html", "platform.js", ...report.files.map(file => `releases/${report.version}/${file.name}`), `releases/${report.version}/SHA256SUMS`]) {
    const response = await fetch(root + name, { redirect: "error", signal: AbortSignal.timeout(180000), headers: { "Cache-Control": "no-cache" } });
    assert.equal(response.status, 200, `HTTP ${response.status} for ${name}`);
    const expectedName = name.split("/").at(-1);
    const expected = readFileSync(join(directory, expectedName));
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of response.body) { hash.update(chunk); size += chunk.length; }
    assert.equal(size, expected.length, `Published size differs for ${name}`);
    assert.equal(hash.digest("hex"), createHash("sha256").update(expected).digest("hex"), `Published hash differs for ${name}`);
    console.log(`Verified HTTP 200, size and SHA-256 for ${name}`);
  }
  return { ...report, publicDownloadsVerified: true, verifiedAt: new Date().toISOString() };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, tag, source = ".", mode] = process.argv.slice(2);
  const report = verifyRelease(directory, tag, source);
  console.log(JSON.stringify(mode === "--online" ? await verifyPublished(directory, report) : report, null, 2));
}
