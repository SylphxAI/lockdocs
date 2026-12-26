//! Single-source Silex kernel verifier (`SILEX-STD-2026`, zero external build deps).
//!
//! Always verifies `budget_kernel.sx`, `native/libbudget_kernel.a`, and
//! `native/libbudget_kernel.rs.abi` against `budget_kernel.lock`, token-checks
//! `src/budget_kernel/mod.rs` against `budget_kernel.sx` (zero `include!`),
//! and re-runs `silexc build --prove --tv` + `emit-rust-shim` whenever `SILEXC` is set
//! on `x86_64-unknown-linux-gnu`.
#![forbid(unsafe_code)]

use std::{env, fs, path::PathBuf, process::Command};

const SRC_PATH: &str = "src/budget_kernel/budget_kernel.sx";
const LIB_PATH: &str = "src/budget_kernel/native/libbudget_kernel.a";
const SHIM_PATH: &str = "src/budget_kernel/native/libbudget_kernel.rs.abi";
const LOCK_PATH: &str = "src/budget_kernel/budget_kernel.lock";
const MOD_PATH: &str = "src/budget_kernel/mod.rs";
const MODULE_NAME: &str = "budget_kernel";
const PROOF_MARKER: &str = "proved=22, tv=6/6(structural=0)";

const K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74,
    0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d,
    0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e,
    0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
    0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

fn sha256_hex(data: &[u8]) -> String {
    let mut h: [u32; 8] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    let bit_len = (data.len() as u64) * 8;
    let mut msg = data.to_vec();
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());
    for chunk in msg.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([chunk[i * 4], chunk[i * 4 + 1], chunk[i * 4 + 2], chunk[i * 4 + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        for (dst, add) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) {
            *dst = dst.wrapping_add(add);
        }
    }
    h.iter().map(|v| format!("{v:08x}")).collect()
}

fn verify_with_silexc(compiler: PathBuf, out: &std::path::Path) {
    let lib_out = out.join(format!("lib{MODULE_NAME}.a"));
    let run = Command::new(&compiler)
        .args([
            "build",
            SRC_PATH,
            "--target",
            "x86_64-linux",
            "--emit",
            "staticlib",
            "--prove",
            "--tv",
            "--cas-dir",
        ])
        .arg(out.join("silex_cas"))
        .arg("-o")
        .arg(&lib_out)
        .output()
        .expect("run silexc build");
    let log = format!("{}{}", String::from_utf8_lossy(&run.stdout), String::from_utf8_lossy(&run.stderr));
    assert!(run.status.success() && log.contains(PROOF_MARKER), "Silex proof/TV failed: {log}");
    assert!(
        fs::read(&lib_out).expect("read built staticlib") == fs::read(LIB_PATH).expect("read committed staticlib"),
        "staticlib drift"
    );
    let shim = Command::new(&compiler)
        .args(["emit-rust-shim", SRC_PATH, MODULE_NAME])
        .output()
        .expect("run silexc emit-rust-shim");
    let expected_shim = fs::read_to_string(SHIM_PATH).expect("read committed shim").replace("\r\n", "\n");
    let got_shim = String::from_utf8_lossy(&shim.stdout).replace("\r\n", "\n");
    assert!(shim.status.success() && got_shim == expected_shim, "Silex ABI shim drift");
}

fn emit_safe_rust(source: &str) -> String {
    let mut out = String::from("// @silex-generated-begin\n");
    for block in source.split("\nfn ").skip(1) {
        let (header, rest) = block.split_once("\n{\n").expect("fn body start");
        let mut sig_lines = Vec::new();
        let mut requires = Vec::new();
        for line in header.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with("ensures {") {
                continue;
            }
            if let Some(req) = trimmed.strip_prefix("requires {").and_then(|r| r.strip_suffix("}")) {
                requires.push(req.trim());
            } else {
                sig_lines.push(line);
            }
        }
        let sig = sig_lines.join("\n");
        let body = rest.split_once("\n}").expect("fn body end").0;
        out.push_str(&format!("#[inline]\n#[must_use]\npub fn {sig} {{\n"));
        for req in requires {
            out.push_str(&format!("    assert!({req}, \"Silex requires violation\");\n"));
        }
        out.push_str(body);
        out.push_str("\n}\n\n");
    }
    out.push_str("// @silex-generated-end\n");
    out
}

fn main() {
    println!("cargo:rerun-if-env-changed=SILEXC");
    let mut lock = String::new();
    for path in [SRC_PATH, LIB_PATH, SHIM_PATH] {
        println!("cargo:rerun-if-changed={path}");
        let raw = fs::read(path).unwrap_or_else(|e| panic!("missing {path}: {e}"));
        let bytes = if path.ends_with(".a") {
            raw
        } else {
            String::from_utf8(raw)
                .unwrap_or_else(|e| panic!("non-UTF-8 {path}: {e}"))
                .replace("\r\n", "\n")
                .into_bytes()
        };
        lock.push_str(&format!("{}  {path}\n", sha256_hex(&bytes)));
    }
    println!("cargo:rerun-if-changed={LOCK_PATH}");
    println!("cargo:rerun-if-changed={MOD_PATH}");
    let expected = fs::read_to_string(LOCK_PATH).expect("read lock").replace("\r\n", "\n");
    assert_eq!(lock, expected, "regenerate {MODULE_NAME} artifacts with silexc");

    let out = PathBuf::from(env::var_os("OUT_DIR").expect("OUT_DIR"));
    if let Some(compiler) = env::var_os("SILEXC") {
        if env::var("TARGET").as_deref() == Ok("x86_64-unknown-linux-gnu") {
            verify_with_silexc(compiler.into(), &out);
        }
    }
    let source = fs::read_to_string(SRC_PATH).expect("read .sx").replace("\r\n", "\n");
    let expected_mod = emit_safe_rust(&source);
    let mod_src = fs::read_to_string(MOD_PATH).expect("read mod.rs").replace("\r\n", "\n");
    let start = mod_src.find("// @silex-generated-begin\n").expect("generated begin marker");
    let end = mod_src.find("// @silex-generated-end\n").expect("generated end marker") + "// @silex-generated-end\n".len();
    let norm = |t: &str| t.chars().filter(|c| !c.is_whitespace()).collect::<String>().replace(",)", ")");
    assert_eq!(norm(&mod_src[start..end]), norm(&expected_mod), "{MOD_PATH} drifted from {SRC_PATH}");
}
