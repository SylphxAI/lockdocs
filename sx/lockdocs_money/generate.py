#!/usr/bin/env python3
"""Verify or regenerate LockDocs' single-source Silex money/origin guard artifacts."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
DIR = Path(__file__).resolve().parent
SX_PATH = DIR / "lockdocs_money.sx"
WASM_PATH = DIR / "lockdocs_money.wasm"
LOCK_PATH = DIR / "lockdocs_money.lock"
TS_PATH = ROOT / "apps/web/src/lib/lockdocs-money.generated.ts"

EXPORTS = (
    "lm_parent_seg_byte_ok",
    "lm_currency_dec_div",
    "lm_terms_len_ok",
    "lm_seats_valid",
    "lm_token_len_ok",
    "lm_page_token_len_ok",
    "lm_entitlement_status",
    "lm_https_origin_char_bad",
)

TS_SOURCE = """// Generated from sx/lockdocs_money/lockdocs_money.sx — do not edit by hand.
// CSP-safe exact TypeScript projection (zero dependencies, zero runtime wasm eval).
// Verify: python3 sx/lockdocs_money/generate.py --check

export function lmParentSegByteOk(b: number): boolean {
  return (
    (b >= 48 && b <= 57) ||
    (b >= 65 && b <= 90) ||
    (b >= 97 && b <= 122) ||
    b === 95 ||
    b === 45
  );
}

export function lmIsParentSegment(value: string, minLen = 1, maxLen = 128): boolean {
  if (value.length < minLen || value.length > maxLen) return false;
  for (let i = 0; i < value.length; i++) {
    if (!lmParentSegByteOk(value.charCodeAt(i))) return false;
  }
  return true;
}

export function lmIsMoneyParent(parent: string): boolean {
  const parts = parent.split("/");
  return (
    parts.length === 6 &&
    parts[0] === "orgs" &&
    parts[2] === "projects" &&
    parts[4] === "envs" &&
    lmIsParentSegment(parts[1], 1, 256) &&
    lmIsParentSegment(parts[3], 1, 256) &&
    lmIsParentSegment(parts[5], 1, 256)
  );
}

export function lmCurrencyDecDiv(code: 0 | 1 | 2): 1 | 100 | 1000 {
  if (code === 1) return 1;
  if (code === 2) return 1000;
  return 100;
}

export function lmTermsLenOk(termsLen: number, verLen: number): boolean {
  return termsLen >= 1 && termsLen <= 1200 && verLen >= 1 && verLen <= 64;
}

export function lmSeatsValid(seats: number): boolean {
  return Number.isSafeInteger(seats) && seats >= 1;
}

export function lmTokenLenOk(len: number): boolean {
  return len >= 1 && len <= 16384;
}

export function lmPageTokenLenOk(len: number): boolean {
  return len <= 2048;
}

export function lmEntitlementStatus(
  ok: boolean,
  subMatch: boolean,
  boolOk: boolean,
  entitled: boolean,
): 0 | 1 | 2 {
  if (!ok || !subMatch || !boolOk) return 0;
  return entitled ? 2 : 1;
}

export function lmHttpsOriginCharBad(b: number): boolean {
  return b <= 32 || b === 35 || b === 37 || b === 47 || b === 63 || b === 64 || b === 92;
}

export function lmHttpsOriginShapeOk(value: string): boolean {
  if (!value.startsWith("https://")) return false;
  const end = value.endsWith("/") ? value.length - 1 : value.length;
  if (end <= 8) return false;
  for (let i = 8; i < end; i++) {
    if (lmHttpsOriginCharBad(value.charCodeAt(i))) return false;
  }
  return true;
}
"""


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def parse_lock(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in text.splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def main() -> None:
    if "--check" in sys.argv[1:]:
        assert TS_PATH.read_text() == TS_SOURCE, "TS drift"
        lock = parse_lock(LOCK_PATH.read_text())
        assert lock["sx_sha256"] == sha256(SX_PATH)
        assert lock["wasm_sha256"] == sha256(WASM_PATH)
        assert lock["ts_sha256"] == sha256(TS_PATH)
        assert lock["wasm_bytes"] == str(WASM_PATH.stat().st_size)
        assert lock["exports"] == ",".join(EXPORTS)
        wasm = WASM_PATH.read_bytes()
        assert wasm[:8] == b"\x00asm\x01\x00\x00\x00" and len(wasm) <= 1536
        print(f"LM_CHECK_OK wasm_bytes={len(wasm)} exports={len(EXPORTS)}")
        return
    silexc, stage2 = os.environ["SILEXC"], os.environ["STAGE2"]
    TS_PATH.write_text(TS_SOURCE)
    tmp = DIR / ".v12.tmp.wasm"
    try:
        p = subprocess.run(
            [silexc, "build", str(SX_PATH), "--target", "wasm32-unknown-unknown", "--prove", "--tv", "-o", str(tmp)],
            check=True, capture_output=True, text=True,
        )
        msg = (p.stdout + p.stderr).strip()
        assert f"tv={len(EXPORTS)}/{len(EXPORTS)}(structural=0)" in msg, msg
        v12_b = tmp.stat().st_size
    finally:
        tmp.unlink(missing_ok=True)
    subprocess.run(
        [stage2, "build", str(SX_PATH), "--target", "wasm32", "-o", str(WASM_PATH)],
        env={"PATH": "/usr/bin:/bin"}, check=True, capture_output=True, text=True,
    )
    wb = WASM_PATH.stat().st_size
    assert wb <= 1536, f"wasm too large: {wb}"
    LOCK_PATH.write_text("\n".join([
        "# Single-source lock for sx/lockdocs_money/lockdocs_money.sx",
        f"sx_sha256={sha256(SX_PATH)}",
        f"wasm_sha256={sha256(WASM_PATH)}",
        f"wasm_bytes={wb}",
        "wasm_compiler=stage2.elf",
        f"v12_wasm_bytes={v12_b}",
        f"ts_sha256={sha256(TS_PATH)}",
        f"exports={','.join(EXPORTS)}",
        f"proof=tv={len(EXPORTS)}/{len(EXPORTS)}(structural=0)",
        "",
    ]))
    print(f"LM_GEN_OK s2_wasm={wb} v12_wasm={v12_b} {msg}")


if __name__ == "__main__":
    main()
