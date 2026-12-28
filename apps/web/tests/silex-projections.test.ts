import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as guards from "../src/lib/lockdocs-guards";
import * as media from "../src/lib/lockdocs-media-guards";
import * as money from "../src/lib/lockdocs-money";
import * as session from "../src/lib/lockdocs-session";

// Exercise the shared u64 / JS safe integer domain. String parsing and invalid
// JS inputs belong to the web adapters, not the integer kernels.
const bits = [0, 1];
const bytes = Array.from({ length: 256 }, (_, i) => i);
const lengths = [...bytes, ...[300, 1200, 2048, 4000, 16000, 16384, 65535, 400000]
  .flatMap(n => [n - 1, n, n + 1]), Number.MAX_SAFE_INTEGER];
const epoch = 1_700_000_000_000;
const times = [0, epoch, ...[0, 90000, 1800000].flatMap(n => [epoch + n - 1, epoch + n + 1, epoch + n])];

type Scalar = number | boolean;
function* inputs([domain, ...rest]: Scalar[][]): Generator<Scalar[]> {
  if (!domain) { yield []; return; }
  for (const tail of inputs(rest)) for (const x of domain) yield [x, ...tail];
}

function domains(name: string, arity: number): Scalar[][] {
  switch (name) {
    case "lm_currency_dec_div": return [[0, 1, 2]];
    case "ldm_ads_id_ok": return [lengths, [false, true]];
    case "ldm_ads_consent_ok": case "lm_entitlement_status": return Array(arity).fill([false, true]);
    case "ldm_label_len_ok": case "lm_terms_len_ok": return [lengths, lengths];
    case "lg_grant_exp_ok": case "ls_intent_active": return [times, times];
    case "ls_retry_cookie_ok": return [[0, 1, 2], [0, 1, 2, 3, 4], bits, bits, times, times];
    default: return arity === 1 ? [lengths] : Array(arity).fill(bits);
  }
}

const kernels = [
  ["guards", guards, 10, 1160],
  ["media_guards", media, 7, 1023],
  ["money", money, 8, 1536],
  ["session", session, 10, 1099],
] as const;

for (const [suffix, projection, count, budget] of kernels) {
  const name = `lockdocs_${suffix}`;
  test(`${name}: web projection agrees with all ${count} Silex exports`, () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url));
    const base = `../../../sx/${name}/${name}`;
    const lock = new Map(read(`${base}.lock`).toString().trim().split("\n")
      .filter(line => !line.startsWith("#")).map(line => {
        const i = line.indexOf("=");
        return [line.slice(0, i), line.slice(i + 1)] as const;
      }));
    const wasm = read(`${base}.wasm`);
    const ts = read(`../src/lib/${name.replaceAll("_", "-")}.ts`);
    for (const [kind, data] of Object.entries({ sx: read(`${base}.sx`), wasm, ts })) {
      assert.equal(createHash("sha256").update(data).digest("hex"), lock.get(`${kind}_sha256`), kind);
    }
    assert.equal(String(wasm.length), lock.get("wasm_bytes"));
    assert.ok(wasm.length <= budget);
    const module = new WebAssembly.Module(wasm);
    assert.deepEqual(WebAssembly.Module.imports(module), []);
    const instance = new WebAssembly.Instance(module);
    const names = WebAssembly.Module.exports(module).filter(e => e.kind === "function").map(e => e.name);
    assert.equal(names.length, count);
    if (suffix === "money" || suffix === "media_guards") {
      assert.equal(lock.get("wasm_compiler"), "stage2.elf");
      assert.ok(Number(lock.get("v12_wasm_bytes")) > 0);
      assert.equal(names.join(","), lock.get("exports"));
      assert.equal(lock.get("proof"), `tv=${count}/${count}(structural=0)`);
    } else {
      assert.equal(lock.get("wasm_imports"), "0");
      assert.equal(lock.get("wasm_exports"), String(count));
      assert.ok(Number(lock.get("stage2_obj_bytes")) > 0);
      assert.ok(Number(lock.get("stage2_wasm_bytes")) > 0);
      for (const key of ["stage2_sha256", "stage2_wasm_sha256", "sxcert_root"]) {
        assert.match(lock.get(key) ?? "", /^[a-f0-9]{64}$/);
      }
    }
    for (const symbol of names) {
      const reference = instance.exports[symbol];
      const key = symbol.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
      const web = Reflect.get(projection, key);
      assert.ok(typeof reference === "function" && typeof web === "function", symbol);
      assert.equal(web.length, reference.length, symbol);
      for (const args of inputs(domains(symbol, reference.length))) {
        assert.equal(BigInt(web(...args)), reference(...args.map(BigInt)), `${symbol}(${args})`);
      }
    }
  });
}
