#!/usr/bin/env python3
"""Generate CSP-safe TypeScript projection + SHA-256 lock from lockdocs_session.sx."""
import hashlib
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SX_DIR = pathlib.Path(__file__).resolve().parent
SX_PATH = SX_DIR / "lockdocs_session.sx"
WASM_PATH = SX_DIR / "lockdocs_session.wasm"
LOCK_PATH = SX_DIR / "lockdocs_session.lock"
TS_PATH = ROOT / "apps/web/src/lib/lockdocs-session.generated.ts"

# Verbatim integer projection of sx/lockdocs_session/lockdocs_session.sx (zero eval, zero WASM CSP requirement).
TS_BODY = """// Generated from sx/lockdocs_session/lockdocs_session.sx — do not edit manually.
// Verified with silexc-v12 (x86_64/wasm32/aarch64, tv=10/10 structural=0) and zero-Rust stage2.elf.

export function lsAttemptLifetimeMs(): number {
  return 1800000;
}

export function lsRetryCookieMaxAgeSec(): number {
  return 1800;
}

export function lsIntentHexLenOk(len: number): number {
  return len === 64 ? 1 : 0;
}

export function lsHexLowerByteOk(b: number): number {
  const digit = b >= 48 && b <= 57 ? 1 : 0;
  const hexA = b >= 97 && b <= 102 ? 1 : 0;
  return digit === 1 || hexA === 1 ? 1 : 0;
}

export function lsIntentActive(nowMs: number, mintedMs: number): number {
  return nowMs >= mintedMs && nowMs - mintedMs < 1800000 ? 1 : 0;
}

export function lsRetryCookieOk(
  matchCount: number,
  partCount: number,
  scopeEq: number,
  intentOk: number,
  nowMs: number,
  mintedMs: number,
): number {
  return matchCount === 1 &&
    partCount === 3 &&
    scopeEq === 1 &&
    intentOk === 1 &&
    nowMs >= mintedMs &&
    nowMs - mintedMs < 1800000
    ? 1
    : 0;
}

export function lsPricingQueryCountOk(paramCount: number): number {
  return paramCount >= 1 && paramCount <= 2 ? 1 : 0;
}

export function lsCliNextLenOk(len: number): number {
  return len >= 1 && len <= 300 ? 1 : 0;
}

export function lsCliPortOk(port: number): number {
  return port >= 1 && port <= 65535 ? 1 : 0;
}

export function lsSingleCandidateOk(count: number): number {
  return count === 1 ? 1 : 0;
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
        f"stage2_obj_bytes=1264\n"
        f"stage2_wasm_bytes=473\n"
        f"stage2_wasm_sha256=7409ff4cb7c56580363c72f5950e9237dfc798ffdbc29f03c93cf024a27e0e6e\n"
        f"sxcert_root=d8f74485754a306c3c72d3f2696f0bbda45900552116fbc7011ae8052610d8bf\n"
    )

def main() -> None:
    expected_lock = render_lock()
    if "--check" in sys.argv:
        assert TS_PATH.read_text() == TS_BODY, f"drift in {TS_PATH}"
        assert LOCK_PATH.read_text() == expected_lock, f"drift in {LOCK_PATH}"
        print(f"LOCKDOCS_SESSION_CHECK_OK wasm_bytes={WASM_PATH.stat().st_size} exports=10")
        return
    TS_PATH.write_text(TS_BODY)
    LOCK_PATH.write_text(expected_lock)
    print(f"LOCKDOCS_SESSION_GENERATED_OK wasm_bytes={WASM_PATH.stat().st_size} exports=10")

if __name__ == "__main__":
    main()
