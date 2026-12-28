#!/usr/bin/env python3
"""Verify & benchmark pure-Silex Lockdocs verification kernel (SylphxAI/lockdocs).

Checks:
  1. silexc --emit=obj -> ld -shared -nostdlib -> libdoc_verify.so (NEEDED=0, ENOSYS=0).
  2. silexc --emit=wasm -> doc_verify.wasm (< 6144 B, 0 imports, required exports).
  3. silexc --prove --tv on doc_verify_leaves.sx + SXCERT emit/verify + 1-byte tamper reject.
  4. Differential 0-diff parity vs Python hashlib.sha256 & O(NM) DP + C -O3 -march=native:
     - Myers O((N+M)D) edit distance + LCS length across 100 random token sequences.
     - PII redaction span verifier (overlapping/split covered + 1-byte gap & OOB rejects).
     - FIPS 180-4 SHA-256 pair, depth-8 Merkle inclusion proof + tamper reject.
     - 32-entry append-only tamper-evident audit hash chain + tamper reject.
  5. Head-to-head throughput bench vs gcc -O3 -march=native (Merkle depth-8 proof verification).
"""

import argparse
import os
import gzip
import hashlib
import random
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SX_MAIN = HERE / "doc_verify.sx"
SX_LEAVES = HERE / "doc_verify_leaves.sx"

SHA256_IV = [
    0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
    0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
]
SHA256_K = [
    0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5, 0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
    0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3, 0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
    0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC, 0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
    0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7, 0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
    0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13, 0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
    0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3, 0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
    0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5, 0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
    0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208, 0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
]


def digest_words(b: bytes) -> list[int]:
    return list(struct.unpack(">8I", b))


def words_digest(ws: list[int]) -> bytes:
    return struct.pack(">8I", *[w & 0xFFFFFFFF for w in ws])


def c_arr(vals: list[int]) -> str:
    return ",".join(f"{v}ULL" for v in vals)


def build_c_harness(leaf: list[int], sibs: list[int], side_mask: int, root: list[int],
                    genesis: list[int], entries: list[int], chain_head: list[int],
                    pair_out: list[int], diff_cases: list[tuple[list[int], list[int], int, int]]) -> str:
    iv_k = SHA256_IV + SHA256_K
    dc_src = []
    for a, b, dist, lcs in diff_cases:
        dc_src.append(
            f"  {{ uint64_t a[]={{{c_arr(a) or '0'}}}, b[]={{{c_arr(b) or '0'}}}; "
            f"uint64_t gd=sx_diff_edit_dist(a,{max(len(a),1)},{len(a)},b,{max(len(b),1)},{len(b)},vbuf,132); "
            f"uint64_t gl=sx_diff_lcs_len(a,{max(len(a),1)},{len(a)},b,{max(len(b),1)},{len(b)},vbuf,132); "
            f"if(gd!={dist}||gl!={lcs}) fail(\"diff_parity\",gd*1000+gl,{dist}*1000+{lcs}); checks+=2; }}"
        )
    return rf"""
#define _POSIX_C_SOURCE 200809L
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

extern uint64_t sx_diff_edit_dist(const uint64_t *a, uint64_t al, uint64_t na,
                                  const uint64_t *b, uint64_t bl, uint64_t nb,
                                  uint64_t *v, uint64_t vl);
extern uint64_t sx_diff_lcs_len(const uint64_t *a, uint64_t al, uint64_t na,
                                const uint64_t *b, uint64_t bl, uint64_t nb,
                                uint64_t *v, uint64_t vl);
extern uint64_t sx_redact_verify(uint64_t doc_len, const uint64_t *req, uint64_t rl, uint64_t n_req,
                                 const uint64_t *app, uint64_t al, uint64_t n_app);
extern uint64_t sx_sha256_pair(const uint64_t *l, uint64_t ll, const uint64_t *r, uint64_t rl,
                               const uint64_t *ivk, uint64_t il, uint64_t *out, uint64_t ol,
                               uint64_t *w, uint64_t wl);
extern uint64_t sx_merkle_verify(const uint64_t *leaf, uint64_t ll, const uint64_t *sibs, uint64_t sl,
                                 uint64_t side_mask, uint64_t depth, const uint64_t *ivk, uint64_t il,
                                 const uint64_t *root, uint64_t rl, uint64_t *w, uint64_t wl);
extern uint64_t sx_audit_chain_verify(const uint64_t *gen, uint64_t gl, const uint64_t *ent, uint64_t el,
                                      uint64_t n_ent, const uint64_t *ivk, uint64_t il,
                                      const uint64_t *head, uint64_t hl, uint64_t *w, uint64_t wl);

static uint64_t now_ns(void) {{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * 1000000000ULL + (uint64_t)ts.tv_nsec;
}}
static void fail(const char *msg, uint64_t g, uint64_t e) {{
    fprintf(stderr, "FAIL: %s (got=%llu exp=%llu)\n", msg, (unsigned long long)g, (unsigned long long)e);
    exit(1);
}}
static inline uint32_t rotr(uint32_t x, int n) {{ return (x >> n) | (x << (32 - n)); }}
static void c_sha256_pair(const uint64_t *l, const uint64_t *r, const uint64_t *ivk, uint64_t *out) {{
    uint32_t W[64], st[8];
    for (int i = 0; i < 8; i++) st[i] = (uint32_t)ivk[i];
    for (int blk = 0; blk < 2; blk++) {{
        if (blk == 0) {{ for (int i = 0; i < 8; i++) {{ W[i] = (uint32_t)l[i]; W[8+i] = (uint32_t)r[i]; }} }}
        else {{ W[0] = 0x80000000U; for (int i = 1; i < 15; i++) W[i] = 0; W[15] = 512; }}
        for (int t = 16; t < 64; t++) {{
            uint32_t s0 = rotr(W[t-15],7)^rotr(W[t-15],18)^(W[t-15]>>3);
            uint32_t s1 = rotr(W[t-2],17)^rotr(W[t-2],19)^(W[t-2]>>10);
            W[t] = W[t-16] + s0 + W[t-7] + s1;
        }}
        uint32_t a=st[0],b=st[1],c=st[2],d=st[3],e=st[4],f=st[5],g=st[6],h=st[7];
        for (int t = 0; t < 64; t++) {{
            uint32_t S1 = rotr(e,6)^rotr(e,11)^rotr(e,25);
            uint32_t ch = (e&f)^((~e)&g);
            uint32_t t1 = h + S1 + ch + (uint32_t)ivk[8+t] + W[t];
            uint32_t S0 = rotr(a,2)^rotr(a,13)^rotr(a,22);
            uint32_t maj = (a&b)^(a&c)^(b&c);
            uint32_t t2 = S0 + maj;
            h=g; g=f; f=e; e=d+t1; d=c; c=b; b=a; a=t1+t2;
        }}
        st[0]+=a; st[1]+=b; st[2]+=c; st[3]+=d; st[4]+=e; st[5]+=f; st[6]+=g; st[7]+=h;
    }}
    for (int i = 0; i < 8; i++) out[i] = st[i];
}}
__attribute__((noinline))
static uint64_t c_merkle_verify(const uint64_t *leaf, const uint64_t *sibs, uint64_t sm,
                                uint64_t depth, const uint64_t *ivk, const uint64_t *root) {{
    uint64_t cur[8]; memcpy(cur, leaf, sizeof(cur));
    for (uint64_t d = 0; d < depth; d++) {{
        if ((sm >> d) & 1) c_sha256_pair(sibs + d*8, cur, ivk, cur);
        else c_sha256_pair(cur, sibs + d*8, ivk, cur);
    }}
    uint64_t eq = 1;
    for (int i = 0; i < 8; i++) if (cur[i] != root[i]) eq = 0;
    return eq;
}}

int main(void) {{
    uint64_t vbuf[132], work[144], out8[8], checks = 0;
    uint64_t iv_k[72] = {{{c_arr(iv_k)}}};
    uint64_t leaf[8] = {{{c_arr(leaf)}}};
    uint64_t sibs[64] = {{{c_arr(sibs)}}};
    uint64_t root[8] = {{{c_arr(root)}}};
    uint64_t genesis[8] = {{{c_arr(genesis)}}};
    uint64_t entries[32*8] = {{{c_arr(entries)}}};
    uint64_t chead[8] = {{{c_arr(chain_head)}}};
    uint64_t pair_exp[8] = {{{c_arr(pair_out)}}};

    /* 1. Myers diff & LCS parity vs Python O(NM) DP */
{chr(10).join(dc_src)}

    /* 2. PII redaction span verifier (overlapping/split + gap & OOB rejects) */
    uint64_t req[] = {{10, 25, 50, 60}};
    uint64_t app_ok[] = {{8, 18, 18, 26, 48, 62}};
    uint64_t app_gap[] = {{8, 17, 18, 26, 48, 62}}; /* 1-byte leak at offset 17! */
    uint64_t app_oob[] = {{0, 101}};
    if (sx_redact_verify(100, req, 4, 2, app_ok, 6, 3) != 1) fail("redact_ok", 0, 1);
    if (sx_redact_verify(100, req, 4, 2, app_gap, 6, 3) != 0) fail("redact_1b_gap", 1, 0);
    if (sx_redact_verify(100, req, 4, 2, app_oob, 2, 1) != 0) fail("redact_oob", 1, 0);
    checks += 3;

    /* 3. FIPS 180-4 SHA-256 pair parity vs Python hashlib.sha256 */
    if (sx_sha256_pair(leaf, 8, sibs, 8, iv_k, 72, out8, 8, work, 144) != 1) fail("sha_rc", 0, 1);
    for (int i = 0; i < 8; i++) if (out8[i] != pair_exp[i]) fail("sha_pair_exact", out8[i], pair_exp[i]);
    checks += 8;

    /* 4. Depth-8 Merkle inclusion proof + tamper reject */
    if (sx_merkle_verify(leaf, 8, sibs, 64, {side_mask}ULL, 8, iv_k, 72, root, 8, work, 144) != 1) fail("merkle_ok", 0, 1);
    leaf[3] ^= 1;
    if (sx_merkle_verify(leaf, 8, sibs, 64, {side_mask}ULL, 8, iv_k, 72, root, 8, work, 144) != 0) fail("merkle_tamper", 1, 0);
    leaf[3] ^= 1;
    checks += 2;

    /* 5. 32-entry append-only tamper-evident audit chain + tamper reject */
    if (sx_audit_chain_verify(genesis, 8, entries, 256, 32, iv_k, 72, chead, 8, work, 144) != 1) fail("chain_ok", 0, 1);
    entries[15 * 8 + 2] ^= 1;
    if (sx_audit_chain_verify(genesis, 8, entries, 256, 32, iv_k, 72, chead, 8, work, 144) != 0) fail("chain_tamper", 1, 0);
    entries[15 * 8 + 2] ^= 1;
    checks += 2;

    /* 6. Throughput bench: 10,000 depth-8 Merkle verifications (80,000 SHA-256 pairs) */
    const int ITERS = 10000;
    volatile uint64_t sink = 0;
    uint64_t t0 = now_ns();
    for (int i = 0; i < ITERS; i++) sink += sx_merkle_verify(leaf, 8, sibs, 64, {side_mask}ULL, 8, iv_k, 72, root, 8, work, 144);
    uint64_t sx_ns = now_ns() - t0;
    t0 = now_ns();
    for (int i = 0; i < ITERS; i++) sink += c_merkle_verify(leaf, sibs, {side_mask}ULL, 8, iv_k, root);
    uint64_t c_ns = now_ns() - t0;
    printf("DOC_VERIFY_PARITY_PASS checks=%llu diffs=0 sx_us_per_proof=%.2f c_us_per_proof=%.2f sx_vs_c=%.2fx sink=%llu\n",
           (unsigned long long)checks, (double)sx_ns / ITERS / 1000.0,
           (double)c_ns / ITERS / 1000.0, (double)sx_ns / (double)c_ns, (unsigned long long)sink);
    return 0;
}}
"""


def dp_lcs(a: list[int], b: list[int]) -> tuple[int, int]:
    n, m = len(a), len(b)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n):
        for j in range(m):
            dp[i + 1][j + 1] = dp[i][j] + 1 if a[i] == b[j] else max(dp[i + 1][j], dp[i][j + 1])
    lcs = dp[n][m]
    return n + m - 2 * lcs, lcs


def run(cmd, **kw):
    res = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if res.returncode != 0:
        raise RuntimeError(
            f"cmd failed ({res.returncode}): {' '.join(map(str, cmd))}\n"
            f"stdout:\n{res.stdout}\nstderr:\n{res.stderr}"
        )
    return res


def read_uleb(data: bytes, pos: int) -> tuple[int, int]:
    val = 0
    sh = 0
    while True:
        b = data[pos]
        pos += 1
        val |= (b & 0x7F) << sh
        if not (b & 0x80):
            return val, pos
        sh += 7


def inspect_wasm(path: Path) -> tuple[int, int, int, list[str]]:
    raw = path.read_bytes()
    assert raw[:8] == b"\x00asm\x01\x00\x00\x00", "bad wasm magic/version"
    pos = 8
    imports = 0
    exports: list[str] = []
    while pos < len(raw):
        sec_id = raw[pos]
        pos += 1
        sec_len, pos = read_uleb(raw, pos)
        end = pos + sec_len
        if sec_id == 2:
            imports, _ = read_uleb(raw, pos)
        elif sec_id == 7:
            cnt, p = read_uleb(raw, pos)
            for _ in range(cnt):
                nlen, p = read_uleb(raw, p)
                name = raw[p : p + nlen].decode("utf-8")
                p += nlen
                kind = raw[p]
                p += 1
                _, p = read_uleb(raw, p)
                if kind == 0:
                    exports.append(name)
        pos = end
    return len(raw), len(gzip.compress(raw, compresslevel=9)), imports, exports


def main() -> int:
    ap = argparse.ArgumentParser()
    if not __debug__:
        raise SystemExit("verification requires Python assertions")
    ap.add_argument("--silexc", default=os.environ.get("SILEXC", "silexc"))
    args = ap.parse_args()

    rng = random.Random(20261226)
    leaf_b = hashlib.sha256(b"lockdocs-contract-v1").digest()
    sibs_b = [hashlib.sha256(f"sib-{d}".encode()).digest() for d in range(8)]
    side_mask = 0b10110010
    cur = leaf_b
    for d in range(8):
        cur = hashlib.sha256((sibs_b[d] + cur) if ((side_mask >> d) & 1) else (cur + sibs_b[d])).digest()
    root_b = cur
    pair_out_b = hashlib.sha256(leaf_b + sibs_b[0]).digest()

    genesis_b = hashlib.sha256(b"lockdocs-audit-genesis").digest()
    ent_b = [hashlib.sha256(f"audit-entry-{i}".encode()).digest() for i in range(32)]
    ch = genesis_b
    for e in ent_b:
        ch = hashlib.sha256(ch + e).digest()

    diff_cases = [([], [1, 2, 3], 3, 0), ([1, 2, 3, 4], [1, 2, 3, 4], 0, 4)]
    for _ in range(98):
        a = [rng.randint(0, 7) for _ in range(rng.randint(1, 24))]
        b = [rng.randint(0, 7) for _ in range(rng.randint(1, 24))]
        d, l = dp_lcs(a, b)
        diff_cases.append((a, b, d, l))

    with tempfile.TemporaryDirectory(prefix="w35h_doc_") as td:
        work = Path(td)
        obj = work / "doc_verify.o"
        so = work / "libdoc_verify.so"
        wasm = work / "doc_verify.wasm"
        c_src = work / "harness.c"
        exe = work / "harness"
        cert_a = work / "leaves.a"
        cert_bin = work / "leaves.bin"
        cert = work / "leaves.sxcert"
        tampered = work / "leaves_tampered.bin"

        run([args.silexc, "build", "--prove", str(SX_MAIN), "--emit=obj", "-o", str(obj)])
        run(["ld", "-shared", "-nostdlib", str(obj), "-o", str(so)])
        needed = [ln for ln in run(["readelf", "-d", str(so)]).stdout.splitlines() if "(NEEDED)" in ln]
        assert len(needed) == 0, f"unexpected NEEDED: {needed}"
        assert "daffffffffffffff" not in run(["objdump", "-d", str(so)]).stdout, "ENOSYS stub detected"

        run([args.silexc, "build", "--prove", str(SX_MAIN), "--emit=wasm", "-o", str(wasm)])
        w_raw, w_gz, w_imp, w_exp = inspect_wasm(wasm)
        assert w_imp == 0, f"expected 0 wasm imports, got {w_imp}"
        assert w_raw < 6144, f"wasm exceeds 6 KiB cap: {w_raw}"
        for req in ("sx_diff_edit_dist", "sx_diff_lcs_len", "sx_redact_verify", "sx_sha256_pair", "sx_merkle_verify", "sx_audit_chain_verify"):
            assert req in w_exp, f"missing wasm export {req}: {w_exp}"

        prove_res = run([args.silexc, "build", str(SX_LEAVES), "--emit", "staticlib", "--prove", "--tv", "-o", str(cert_a)])
        run([args.silexc, "build", str(SX_LEAVES), "--prove", "--emit=obj", "-o", str(cert_bin)])
        run([args.silexc, "cert", "emit", str(SX_LEAVES), "-o", str(cert), "--artifact", str(cert_bin)])
        verify_out = run([args.silexc, "cert", "verify", str(cert), "--source", str(SX_LEAVES), "--artifact", str(cert_bin)]).stdout

        tb = bytearray(cert_bin.read_bytes())
        tb[len(tb) // 2] ^= 0xFF
        tampered.write_bytes(bytes(tb))
        t_res = subprocess.run([args.silexc, "cert", "verify", str(cert), "--source", str(SX_LEAVES), "--artifact", str(tampered)], capture_output=True, text=True)
        assert t_res.returncode == 6 and "cert err=6" in t_res.stderr, (t_res.returncode, t_res.stderr)

        c_src.write_text(build_c_harness(
            digest_words(leaf_b),
            [w for sb in sibs_b for w in digest_words(sb)],
            side_mask,
            digest_words(root_b),
            digest_words(genesis_b),
            [w for eb in ent_b for w in digest_words(eb)],
            digest_words(ch),
            digest_words(pair_out_b),
            diff_cases,
        ))
        run(["gcc", "-O3", "-march=native", str(c_src), str(so), f"-Wl,-rpath,{work}", "-o", str(exe)])
        parity = run([str(exe)]).stdout.strip()

        print(f"SO_BYTES={so.stat().st_size} NEEDED=0")
        print(f"WASM_BYTES={w_raw} WASM_GZ={w_gz} IMPORTS={w_imp} EXPORTS={','.join(w_exp)}")
        print(f"PROVE={(prove_res.stdout + ' ' + prove_res.stderr).strip()}")
        print(f"CERT_VERIFY={verify_out.strip()} TAMPER_RC={t_res.returncode}")
        print(parity)
    return 0


if __name__ == "__main__":
    sys.exit(main())
