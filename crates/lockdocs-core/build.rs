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

#[path = "src/digest.rs"]
mod digest;

fn sha256_hex(data: &[u8]) -> String {
    digest::sha256(data).iter().map(|v| format!("{v:02x}")).collect()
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
