#!/usr/bin/env python3
"""Verify or regenerate LockDocs media/ads/liveops guard artifacts."""
from __future__ import annotations

import hashlib
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
DIR = Path(__file__).resolve().parent
SX_PATH = DIR / "lockdocs_media_guards.sx"
WASM_PATH = DIR / "lockdocs_media_guards.wasm"
LOCK_PATH = DIR / "lockdocs_media_guards.lock"
TS_PATH = ROOT / "apps/web/src/lib/lockdocs-media-guards.generated.ts"
EXPORTS = (
    "ldm_preview_size_ok",
    "ldm_ads_id_ok",
    "ldm_label_len_ok",
    "ldm_token_byte_ok",
    "ldm_lower_hex_byte_ok",
    "ldm_upper_alpha_byte_ok",
    "ldm_ads_consent_ok",
)
TS_SOURCE = """// Generated from sx/lockdocs_media_guards/lockdocs_media_guards.sx — do not edit by hand.
// Verify: python3 sx/lockdocs_media_guards/generate.py --check

export function ldmPreviewSizeOk(size: number): boolean {
  return size <= 400000;
}

export function ldmAdsIdOk(digits: number, allDigits: boolean): boolean {
  return allDigits && digits >= 6 && digits <= 15;
}

export function ldmIsGoogleAdsId(value: string): boolean {
  if (!value.startsWith("AW-")) return false;
  const rest = value.slice(3);
  for (let i = 0; i < rest.length; i++) {
    const c = rest.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return ldmAdsIdOk(rest.length, true);
}

export function ldmLabelLenOk(len: number, maxLen: number): boolean {
  return len >= 1 && len <= maxLen;
}

export function ldmTokenByteOk(b: number): boolean {
  return (b >= 48 && b <= 57) || (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || b === 95 || b === 45;
}

export function ldmIsToken(value: string, maxLen: number): boolean {
  if (!ldmLabelLenOk(value.length, maxLen)) return false;
  for (let i = 0; i < value.length; i++) {
    if (!ldmTokenByteOk(value.charCodeAt(i))) return false;
  }
  return true;
}

export function ldmLowerHexByteOk(b: number): boolean {
  return (b >= 48 && b <= 57) || (b >= 97 && b <= 102);
}

export function ldmUpperAlphaByteOk(b: number): boolean {
  return b >= 65 && b <= 90;
}

export function ldmAdsConsentOk(adStorage: boolean, adUserData: boolean): boolean {
  return adStorage && adUserData;
}
"""


def sha256(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def main() -> None:
    if "--check" in sys.argv[1:]:
        assert TS_PATH.read_text() == TS_SOURCE
        kv = dict(l.split("=", 1) for l in LOCK_PATH.read_text().splitlines() if l and not l.startswith("#"))
        assert kv["sx_sha256"] == sha256(SX_PATH) and kv["wasm_sha256"] == sha256(WASM_PATH) and kv["ts_sha256"] == sha256(TS_PATH)
        assert kv["wasm_bytes"] == str(WASM_PATH.stat().st_size) and kv["exports"] == ",".join(EXPORTS)
        assert WASM_PATH.read_bytes()[:8] == b"\x00asm\x01\x00\x00\x00" and WASM_PATH.stat().st_size < 1024
        print(f"LDM_CHECK_OK wasm_bytes={WASM_PATH.stat().st_size}")
        return
    TS_PATH.write_text(TS_SOURCE)
    tmp = DIR / ".v12.tmp.wasm"
    try:
        p = subprocess.run([os.environ["SILEXC"], "build", str(SX_PATH), "--target", "wasm32-unknown-unknown", "--prove", "--tv", "-o", str(tmp)], check=True, capture_output=True, text=True)
        msg = (p.stdout + p.stderr).strip()
        assert f"tv={len(EXPORTS)}/{len(EXPORTS)}(structural=0)" in msg, msg
        v12_b = tmp.stat().st_size
    finally:
        tmp.unlink(missing_ok=True)
    subprocess.run([os.environ["STAGE2"], "build", str(SX_PATH), "--target", "wasm32", "-o", str(WASM_PATH)], env={"PATH": "/usr/bin:/bin"}, check=True)
    wb = WASM_PATH.stat().st_size
    assert wb < 1024, wb
    LOCK_PATH.write_text(f"sx_sha256={sha256(SX_PATH)}\nwasm_sha256={sha256(WASM_PATH)}\nwasm_bytes={wb}\nv12_wasm_bytes={v12_b}\nts_sha256={sha256(TS_PATH)}\nexports={','.join(EXPORTS)}\nproof=tv={len(EXPORTS)}/{len(EXPORTS)}(structural=0)\n")
    print(f"LDM_GEN_OK s2={wb} v12={v12_b} {msg}")


if __name__ == "__main__":
    main()
