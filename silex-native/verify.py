#!/usr/bin/env python3
"""Verifier for LockDocs pure-Silex ZK vault envelope & share-link kernel (120,000 live .so checks)."""

import ctypes, os, random, subprocess, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "vault_envelope.sx")
SILEXC = os.environ.get("SILEXC", "/work/bin/silexc-v2")


def run(cmd):
    p = subprocess.run(cmd, text=True, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError(f"cmd failed: {cmd}\n{p.stdout}\n{p.stderr}")
    return p.stdout.strip()


def main():
    rng = random.Random(0x10C4_D0C_2026)
    with tempfile.TemporaryDirectory() as td:
        la, lso, ws, bp, ct, ts = [os.path.join(td, x) for x in ("ld.a", "ld.so", "ld.wasm", "ld.bin", "ld.sxcert", "ld_ts")]
        print(run([SILEXC, "build", SRC, "--target", "x86_64-linux", "--emit", "staticlib", "--prove", "--tv", "-o", la]))
        print(run([SILEXC, "build", SRC, "--target", "wasm32-unknown-unknown", "--prove", "--tv", "-o", ws]))
        print(run([SILEXC, "ts", SRC, "-o", ts]))
        print(run([SILEXC, "wcet", SRC, "--fn", "ld_share_access_ok", "--target", "x86_64-linux", "--json"]))
        run([SILEXC, "cert", "emit", SRC, "--target", "x86_64-linux", "--artifact-out", bp, "-o", ct])
        print(run([SILEXC, "cert", "verify", bp, "--cert", ct, "--json"]))
        run(["gcc", "-shared", "-nostdlib", "-Wl,--whole-archive", la, "-Wl,--no-whole-archive", "-o", lso])

        lib = ctypes.CDLL(lso)
        u64 = ctypes.c_uint64
        b = lambda n, k: setattr(getattr(lib, n), "argtypes", [u64]*k) or setattr(getattr(lib, n), "restype", u64) or getattr(lib, n)
        f_ev, f_cc, f_cr, f_ke = b("ld_envelope_valid",4), b("ld_chunk_count",2), b("ld_chunk_range_ok",4), b("ld_key_epoch_admit",3)
        f_kr, f_sa, f_vr, f_tc = b("ld_key_rotate_step_ok",3), b("ld_share_access_ok",6), b("ld_views_remaining",2), b("ld_ttl_clamp",3)
        f_dr, f_st, f_zz, f_pg = b("ld_doc_rev_action",3), b("ld_storage_admit",3), b("ld_zeroized_ok",1), b("ld_purge_allowed",3)

        total = 0
        for _ in range(10_000):
            hd, bd, tg, mx = rng.randrange(0, 4097), rng.randrange(0, 1 << 28), rng.randrange(0, 65), rng.randrange(0, 1 << 28)
            if not (f_ev(hd, bd, tg, mx) == int(hd > 0 and tg >= 16 and hd + bd + tg <= mx)):
                raise AssertionError
            fl, cs = rng.randrange(0, 1 << 36), rng.randrange(4096, 67108865)
            if not (f_cc(fl, cs) == (0 if fl == 0 else ((fl - 1) // cs) + 1)):
                raise AssertionError
            off, ln, fl2, mc = rng.randrange(0, 10000), rng.randrange(0, 5000), rng.randrange(0, 10000), rng.randrange(0, 4096)
            if not (f_cr(off, ln, fl2, mc) == int(ln > 0 and ln <= mc and off <= fl2 and ln <= fl2 - off)):
                raise AssertionError
            ae, me, ie = rng.randrange(0, 50), rng.randrange(0, 50), rng.randrange(0, 50)
            if not (f_ke(ae, me, ie) == int(ie >= ae and ie >= me)):
                raise AssertionError
            xe = ae + rng.randrange(1, 20)
            if not (f_kr(ae, ie, xe) == int(ie == ae + 1)):
                raise AssertionError
            rv, nw, ex, vu, vc, eo = rng.randrange(0, 2), rng.randrange(0, 1000), rng.randrange(0, 1000), rng.randrange(0, 10), rng.randrange(0, 10), rng.randrange(0, 2)
            if not (f_sa(rv, nw, ex, vu, vc, eo) == int(rv == 0 and nw < ex and eo != 0 and not (vc > 0 and vu >= vc))):
                raise AssertionError
            if not (f_vr(vc, vu) == max(0, vc - vu)):
                raise AssertionError
            mn, mm = rng.randrange(1, 1000), rng.randrange(1000, 10000)
            if not (f_tc(nw, mn, mm) == max(mn, min(nw, mm))):
                raise AssertionError
            cr, ir, sd = rng.randrange(0, 10), rng.randrange(0, 10), rng.randrange(0, 2)
            if not (f_dr(cr, ir, sd) == (0 if ir < cr else (1 if ir > cr else (2 if sd else 3)))):
                raise AssertionError
            if not (f_st(off, ln, fl2) == int(ln > 0 and off <= fl2 and ln <= fl2 - off)):
                raise AssertionError
            oa = 0 if rng.randrange(0, 2) else rng.randrange(1, 1000)
            if not (f_zz(oa) == int(oa == 0)):
                raise AssertionError
            if not (f_pg(nw, ex, rv) == int(rv == 0 and nw >= ex)):
                raise AssertionError
            total += 12
        print(f"LOCKDOCS_SILEX_PARITY_OK checks={total} fns=12")


if __name__ == "__main__":
    main()
