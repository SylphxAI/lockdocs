//! lockdocs core: read lockfiles, find each dependency's installed sources,
//! extract API reference and prose, and answer queries with BM25 under a
//! token budget. Public release-tag docs enrich first-use queries by default;
//! opt-out and offline controls keep installed/cached answers local.

pub mod bm25;
pub mod budget_kernel;
pub mod cache;
mod digest;
#[doc(hidden)]
pub use digest::sha256;
pub mod semantic;
// Preserve the public module names without retaining local implementations.
pub use semantic as embed;
pub mod extract;
pub mod fetch;
pub mod index;
pub mod locate;
pub mod lockfile;
pub mod markdown;
pub mod npm_api;
pub mod private;
pub mod project;
pub mod query;
pub use mcp_kit::search as tokenize;
pub mod upgrade;
pub mod upstream;

use serde::{Deserialize, Serialize};
use std::fmt;

/// Package ecosystems lockdocs understands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Eco {
    Npm,
    PyPI,
    Cargo,
    Go,
}

impl Eco {
    pub fn as_str(self) -> &'static str {
        match self {
            Eco::Npm => "npm",
            Eco::PyPI => "pypi",
            Eco::Cargo => "cargo",
            Eco::Go => "go",
        }
    }
    pub fn parse(s: &str) -> Option<Eco> {
        Some(match s.to_ascii_lowercase().as_str() {
            "npm" | "node" | "js" | "ts" => Eco::Npm,
            "pypi" | "pip" | "py" | "python" => Eco::PyPI,
            "cargo" | "crates" | "crate" | "rust" | "rs" => Eco::Cargo,
            "go" | "golang" => Eco::Go,
            _ => return None,
        })
    }
    pub fn all() -> [Eco; 4] {
        [Eco::Npm, Eco::PyPI, Eco::Cargo, Eco::Go]
    }
}

impl fmt::Display for Eco {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// A resolved dependency: an exact version from a lockfile or an install.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Dep {
    pub eco: Eco,
    pub name: String,
    pub version: String,
    /// Declared by the project itself (not only transitive).
    pub direct: bool,
    /// Where the version came from, e.g. `package-lock.json` or `node_modules`.
    pub from: String,
}

impl Dep {
    pub fn id(&self) -> String {
        format!("{}@{}", self.name, self.version)
    }
}

/// Normalize a package name for comparison within an ecosystem.
pub fn norm_name(eco: Eco, name: &str) -> String {
    match eco {
        // PEP 503
        Eco::PyPI => {
            let mut out = String::with_capacity(name.len());
            let mut dash = false;
            for c in name.chars() {
                if c == '-' || c == '_' || c == '.' {
                    if !dash {
                        out.push('-');
                    }
                    dash = true;
                } else {
                    out.push(c.to_ascii_lowercase());
                    dash = false;
                }
            }
            out
        }
        Eco::Cargo => name.replace('_', "-").to_ascii_lowercase(),
        Eco::Npm => name.to_ascii_lowercase(),
        Eco::Go => name.to_string(),
    }
}

/// Conservative token estimate used for budgets: 3 characters per token,
/// which keeps answers within budget under o200k/cl100k tokenizers for
/// code-heavy text (the benchmark measures with a real tokenizer).
pub fn est_tokens(s: &str) -> usize {
    s.chars().count().div_ceil(3)
}
