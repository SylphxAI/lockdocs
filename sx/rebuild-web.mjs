// From the repo root: SILEXC=... STAGE2=... node sx/rebuild-web.mjs
// Only these two kernels ship the stage2 binary. Guards and session ship the
// v12 binary and require separate multi-target proof and certificate receipts.
// Edit the CSP-safe web projections in apps/web/src/lib, then run the web tests.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { SILEXC, STAGE2 } = process.env;
assert(SILEXC && STAGE2, "Set SILEXC and STAGE2 to compiler paths");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const tmp = mkdtempSync(join(tmpdir(), "lockdocs-"));
try {
  for (const [name, count, limit] of [["lockdocs_money", 8, 1536], ["lockdocs_media_guards", 7, 1023]]) {
    const base = `sx/${name}/${name}`;
    const source = `${base}.sx`;
    const ts = `apps/web/src/lib/${name.replaceAll("_", "-")}.ts`;
    const v12 = join(tmp, `${name}.v12.wasm`);
    const output = join(tmp, `${name}.wasm`);
    const proof = `tv=${count}/${count}(structural=0)`;
    const result = spawnSync(SILEXC, ["build", source, "--target", "wasm32-unknown-unknown", "--prove", "--tv", "-o", v12], { encoding: "utf8" });
    if (result.error) throw result.error;
    const log = result.stdout + result.stderr;
    assert(result.status === 0 && log.includes(proof), log);
    const stage = spawnSync(STAGE2, ["build", source, "--target", "wasm32", "-o", output], {
      env: { PATH: "/usr/bin:/bin" }, stdio: "inherit",
    });
    if (stage.error) throw stage.error;
    assert.equal(stage.status, 0);
    const wasm = readFileSync(output);
    assert(wasm.length <= limit);
    const module = new WebAssembly.Module(wasm);
    assert.deepEqual(WebAssembly.Module.imports(module), []);
    const names = WebAssembly.Module.exports(module).filter(e => e.kind === "function").map(e => e.name);
    assert.equal(names.length, count);
    const lock = [
      `sx_sha256=${sha(readFileSync(source))}`, `wasm_sha256=${sha(wasm)}`,
      `wasm_bytes=${wasm.length}`, "wasm_compiler=stage2.elf", `v12_wasm_bytes=${readFileSync(v12).length}`,
      `ts_sha256=${sha(readFileSync(ts))}`, `exports=${names.join(",")}`, `proof=${proof}`, "",
    ];
    writeFileSync(`${base}.wasm`, wasm);
    writeFileSync(`${base}.lock`, lock.join("\n"));
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
