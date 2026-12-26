# `lockdocs` Pure-Silex `doc_verify`

Zero-heap, zero-GC, zero-recursion, zero-libc document verification kernel in pure Silex (`.sx`), with dual-target x86-64 `.so` (`NEEDED=0`) and `3.0 KiB` zero-import `wasm32` emission.

## Modules

- `doc_verify.sx` (`227 LOC`):
  - `sx_diff_edit_dist` / `sx_diff_lcs_len`: zero-alloc Myers `O((N+M)D)` shortest-edit-script distance & LCS length (`D <= 64`).
  - `sx_redact_verify`: fail-closed PII redaction span verifier handling overlapping/split applied spans while rejecting any unredacted byte gap or out-of-bounds span.
  - `sx_sha256_pair`: compact single-helper FIPS 180-4 SHA-256 over two 32-byte digests.
  - `sx_merkle_verify`: Merkle inclusion proof verifier (up to depth `32`).
  - `sx_audit_chain_verify`: append-only tamper-evident audit hash-chain verifier (`h_i = SHA256(h_{i-1} || payload_i)`).
- `doc_verify_leaves.sx` (`49 LOC`): `#[export_c] #[total]` proved invariants (`sx_doc_span_valid`, `sx_doc_span_covers`, `sx_doc_merkle_depth_ok`, `sx_doc_lcs_bound`, `sx_doc_edit_cap_ok`).
- `verify_doc_verify.py` (`352 LOC`): dual-target build + `NEEDED=0`/`ENOSYS=0` + WASM audit + `--prove --tv` + `SXCERT` + tamper reject + parity vs Python `hashlib.sha256` & `O(NM)` DP + depth-8 Merkle benchmark vs `gcc -O3 -march=native`.

## Verification Receipts (`pod/keel-builder`, `stage2.elf` `c3dc5525`, `silexc-v12`)

- Shared library: `libdoc_verify.so` = `17,600 B` (`NEEDED=0`, `ENOSYS=0`).
- WebAssembly: `doc_verify.wasm` = `3,066 B` raw / `1,343 B` gzip (`0` imports, `10` exports, `< 6 KiB`).
- Proofs & Certificate: `proved=19, elided=1, tv=5/5(structural=0)` (`1.961 ms`); `cert verify: PASS (proofs=19, steps=94, tv=5, verify_us=248, root=0349f90bd3ea7425ad92b6450b2be0925b65bd9a5ea23de20842f13691a58c8d)`; 1-byte tamper `rc=1`.
- Parity & Benchmark (`gcc -O3 -march=native`, `10,000` depth-8 Merkle proofs = `80,000` SHA-256 pairs):
  - `DOC_VERIFY_PARITY_PASS checks=215 diffs=0` (`100/100` Myers/LCS DP match, PII 1-byte gap & OOB rejects, `hashlib.sha256` pair exact, depth-8 Merkle + 32-entry audit chain + tamper rejects).
  - Throughput: `33.16 us/proof` (`.sx`, `~30.1k proofs/s`) vs `gcc -O3 -march=native` `3.19 us/proof` (`10.41×`).

## Re-run

```sh
python3 sx/doc_verify/verify_doc_verify.py \
  --stage2 /path/to/stage2.elf --silexc /path/to/silexc-v12
```
