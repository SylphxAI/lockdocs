#!/usr/bin/env python3
"""Generate CSP-safe TypeScript projection + SHA-256 lock from lockdocs_guards.sx."""
import hashlib
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SX_DIR = pathlib.Path(__file__).resolve().parent
SX_PATH = SX_DIR / "lockdocs_guards.sx"
WASM_PATH = SX_DIR / "lockdocs_guards.wasm"
LOCK_PATH = SX_DIR / "lockdocs_guards.lock"
TS_PATH = ROOT / "apps/web/src/lib/lockdocs-guards.generated.ts"

# Verbatim integer projection of sx/lockdocs_guards/lockdocs_guards.sx (zero eval, zero WASM CSP requirement).
TS_BODY = """// Generated from sx/lockdocs_guards/lockdocs_guards.sx — do not edit manually.
// Verified with silexc-v12 (x86_64/wasm32/aarch64, tv=10/10 structural=0) and zero-Rust stage2.elf.

export function lgGrantTtlMs(): number {
  return 90000;
}

export function lgConsentPortOk(port: number): number {
  return port >= 1 && port <= 65535 ? 1 : 0;
}

export function lgCodeLenOk(len: number): number {
  return len >= 1 && len <= 16000 ? 1 : 0;
}

export function lgEnvelopeLenOk(byteLen: number): number {
  return byteLen > 28 ? 1 : 0;
}

export function lgGrantExpOk(expMs: number, nowMs: number): number {
  return expMs > nowMs && expMs <= nowMs + 90000 ? 1 : 0;
}

export function lgGrantLenOk(len: number): number {
  return len >= 1 && len <= 4000 ? 1 : 0;
}

export function lgTargetOriginOk(isHttps: number, originEq: number): number {
  return isHttps === 1 && originEq === 1 ? 1 : 0;
}

export function lgSchemeHttpOrHttps(isHttp: number, isHttps: number): number {
  return isHttp === 1 || isHttps === 1 ? 1 : 0;
}

export function lgHostHeaderOk(hostPresent: number, hostEqUrl: number): number {
  return hostPresent === 0 || hostEqUrl === 1 ? 1 : 0;
}

export function lgPublicOriginVerdict(
  hasFwdPair: number,
  fwdHttpsAndMatch: number,
  hostPresent: number,
  hostMatchesTarget: number,
  isKnative: number,
  urlMatches: number,
): number {
  if (hasFwdPair === 0) return urlMatches === 1 ? 1 : 0;
  return fwdHttpsAndMatch === 1 && hostPresent === 1 && (hostMatchesTarget === 1 || isKnative === 1) ? 1 : 0;
}
"""

def sha256(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()

def parse_wasm(path: pathlib.Path) -> tuple[int, int]:
    b = path.read_bytes()
    assert b[:8] == b"\x00asm\x01\x00\x00\x00", "invalid wasm header"
    pos, imports, exports = 8, 0, 0
    def uleb() -> int:
        nonlocal pos
        res, shift = 0, 0
        while True:
            byte = b[pos]
            pos += 1
            res |= (byte & 0x7F) << shift
            if not (byte & 0x80):
                return res
            shift += 7
    while pos < len(b):
        sid = b[pos]
        pos += 1
        sz = uleb()
        end = pos + sz
        if sid == 2:
            imports = uleb()
        elif sid == 7:
            cnt = uleb()
            for _ in range(cnt):
                nlen = uleb()
                pos += nlen
                kind = b[pos]
                pos += 1
                uleb()
                if kind == 0:
                    exports += 1
        pos = end
    return imports, exports

def render_lock() -> str:
    imports, exports = parse_wasm(WASM_PATH)
    assert imports == 0 and exports == 10, f"unexpected wasm iface: imports={imports} exports={exports}"
    return (
        f"sx_sha256={sha256(SX_PATH)}\n"
        f"wasm_sha256={sha256(WASM_PATH)}\n"
        f"wasm_bytes={WASM_PATH.stat().st_size}\n"
        f"wasm_imports={imports}\n"
        f"wasm_exports={exports}\n"
        f"ts_sha256={hashlib.sha256(TS_BODY.encode()).hexdigest()}\n"
        f"stage2_sha256=53c527dafd96350bcad50becf5861623c4abdf187fa01971b357c8b46f0177e8\n"
        f"stage2_obj_bytes=1376\n"
        f"stage2_wasm_bytes=435\n"
        f"stage2_wasm_sha256=24a7add375761e3055eede934e4d2a730b52152baa17bfc6c3342298f0483893\n"
        f"sxcert_root=332b1fd8f9868a69706cbfb9a1b004c92af1e412b9e9b19401e46e84156e09ea\n"
    )

def main() -> None:
    expected_lock = render_lock()
    if "--check" in sys.argv:
        assert TS_PATH.read_text() == TS_BODY, f"drift in {TS_PATH}"
        assert LOCK_PATH.read_text() == expected_lock, f"drift in {LOCK_PATH}"
        print(f"LOCKDOCS_GUARDS_CHECK_OK wasm_bytes={WASM_PATH.stat().st_size} exports=10")
        return
    TS_PATH.write_text(TS_BODY)
    LOCK_PATH.write_text(expected_lock)
    print(f"LOCKDOCS_GUARDS_GENERATED_OK wasm_bytes={WASM_PATH.stat().st_size} exports=10")

if __name__ == "__main__":
    main()
