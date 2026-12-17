import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createManifest } from "../make-update-manifest.mjs";
import { verifyRelease } from "../verify-release.mjs";
import { detectPlatform, packageUrl } from "../download-site/platform.js";
test("detects Windows and both Mac architectures and asks when the browser hides the chip", () => {
  assert.equal(detectPlatform({ platform: "Win32" }), "windows-x86_64");
  assert.equal(
    detectPlatform({ platform: "MacIntel" }, "ANGLE Apple M4"),
    "darwin-aarch64",
  );
  assert.equal(
    detectPlatform({ platform: "MacIntel" }, "Intel Iris Plus"),
    "darwin-x86_64",
  );
  assert.equal(detectPlatform({ platform: "MacIntel" }), "mac-unknown");
  assert.equal(
    detectPlatform({ platform: "MacIntel", maxTouchPoints: 5 }),
    null,
  );
});
test("requires every platform and generates unsigned hashes, download URLs and update archives", () => {
  const source = mkdtempSync(join(tmpdir(), "aittcoway-input-"));
  const output = mkdtempSync(join(tmpdir(), "aittcoway-output-"));
  try {
    for (const suffix of [
      "x64-setup.exe",
      "aarch64.dmg",
      "aarch64.app.tar.gz",
      "x86_64.dmg",
      "x86_64.app.tar.gz",
    ]) {
      writeFileSync(join(source, "Aittcoway_0.4.3_" + suffix), suffix);
    }
    const manifest = createManifest(source, output, "0.4.3");
    assert.equal(verifyRelease(output, "v0.4.3").files.length, 5);
    assert.throws(() => verifyRelease(output, "v0.4.4"), /Tag and manifest/);
    const installer = join(output, "Aittcoway_0.4.3_x64-setup.exe");
    writeFileSync(installer, "corrupt");
    assert.throws(() => verifyRelease(output, "v0.4.3"), /hashes differ/);
    writeFileSync(installer, "x64-setup.exe");
    assert.equal(Object.keys(manifest.platforms).length, 3);
    for (const [platform, entry] of Object.entries(manifest.platforms)) {
      assert.equal(entry.signature, undefined);
      assert.match(entry.sha256, /^[a-f0-9]{64}$/);
      assert.ok(entry.size > 0);
      const url = packageUrl(entry, "0.4.3", "https://apiapi.work");
      assert.ok(
        url.pathname.endsWith(platform.startsWith("darwin") ? ".dmg" : ".exe"),
      );
      if (platform.startsWith("darwin"))
        assert.ok(entry.url.endsWith(".app.tar.gz"));
    }
    assert.equal(
      readFileSync(join(output, "SHA256SUMS"), "utf8").trim().split("\n")
        .length,
      5,
    );
    assert.ok(!readdirSync(output).some((name) => name.endsWith(".sig")));
    writeFileSync(join(source, "unexpected.exe"), "x");
    assert.throws(
      () => createManifest(source, output, "0.4.3"),
      /exactly the three platforms/,
    );
  } finally {
    rmSync(source, { recursive: true, force: true });
    rmSync(output, { recursive: true, force: true });
  }
});
test("refuses download links to a foreign origin or version directory", () => {
  assert.throws(() =>
    packageUrl(
      { url: "https://example.com/x.exe" },
      "0.4.3",
      "https://apiapi.work",
    ),
  );
  assert.throws(() =>
    packageUrl(
      { url: "https://apiapi.work/aittcoway/releases/0.4.1/x.exe" },
      "0.4.3",
      "https://apiapi.work",
    ),
  );
});
