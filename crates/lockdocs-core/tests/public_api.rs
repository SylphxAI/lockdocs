//! Offline, package-independent multi-entrypoint regressions. No real package
//! names or versions are involved in the resolver policy.
use lockdocs_core::query::{Engine, Options};
use serde_json::{json, Value};
use std::path::Path;
use tempfile::TempDir;

fn write(dir: &Path, file: &str, text: &str) {
    let path = dir.join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

const IMPORTS: &str = include_str!("npm-imports.json");
fn files(root: &Path, map: &Value) {
    for (path, text) in map.as_object().unwrap() {
        write(root, path, text.as_str().unwrap());
    }
}
fn fixture() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let data: Value = serde_json::from_str(IMPORTS).unwrap();
    for (name, value) in data["root"].as_object().unwrap() {
        write(root, name, &value.to_string());
    }
    files(&root.join("node_modules/@sample/forms"), &data["package"]);
    dir
}
fn engine(root: &Path) -> Engine {
    Engine::new(
        root,
        Options {
            fetch: false,
            upstream: false,
            private: false,
        },
    )
}

// Run each transcript on a fresh install. Reloads also verify the disk index.
#[test]
fn npm_imports() {
    let data: Value = serde_json::from_str(IMPORTS).unwrap();
    for (name, steps) in data["cases"].as_object().unwrap() {
        let dir = fixture();
        let root = dir.path();
        let pkg = root.join("node_modules/@sample/forms");
        let mut live = engine(root);
        for step in steps.as_array().unwrap() {
            eprintln!("{name}: {step}");
            if let Some(map) = step.get("write") {
                files(&pkg, map);
                continue;
            }
            if let Some(map) = step.get("replace") {
                std::fs::remove_dir_all(&pkg).unwrap();
                files(&pkg, map);
                files(&root.join("node_modules/@types/sample__forms"), &step["types"]);
                continue;
            }
            if let Some(pin) = step["pin"].as_str() {
                write(root, "package-lock.json", &data["root"]["package-lock.json"].to_string().replace("1.2.3", pin));
                live = engine(root);
                continue;
            }
            if let Some(tree) = step.get("install").or_else(|| step.get("edit")) {
                files(root, tree);
                if step.get("install").is_some() {
                    live = engine(root);
                }
                continue;
            }
            if let Some(member) = step["cwd"].as_str() {
                check(&engine(&root.join(member)), step);
                continue;
            }
            check(&live, step);
            if step["reload"] == true {
                check(&engine(root), step);
            }
        }
    }
}
fn check(e: &Engine, step: &Value) {
    let pkg = step["package"].as_str();
    let result = match step["api"].as_str() {
        Some(q) => e.api(q, pkg, 1200),
        None => e.docs(pkg, step["docs"].as_str().unwrap(), step["tokens"].as_u64().unwrap_or(4000) as usize),
    };
    if let Some(msg) = step["error"].as_str() {
        assert!(result.err().unwrap().contains(msg));
        return;
    }
    let a = result.unwrap();
    let hits = || a.json["hits"].as_array().unwrap();
    for (key, v) in step.as_object().unwrap() {
        let s = || v.as_str().unwrap();
        match key.as_str() {
            "cwd" | "package" | "api" | "docs" | "tokens" | "reload" => (),
            "absent" => assert!(a.json.get(s()).is_none()),
            "not_exact" => assert_ne!(a.json["status"], "exact"),
            "signature_contains" => assert!(a.json["signature"].as_str().unwrap().contains(s())),
            "applicability_contains" => assert!(a.json["applicability"].to_string().contains(s())),
            "hits" => assert_eq!(hits().len() as u64, v.as_u64().unwrap()),
            "first" => assert_eq!(&hits()[0]["path"], v),
            "files" => {
                assert!(!hits().is_empty());
                for h in hits() {
                    let path = h["file"].as_str().unwrap();
                    assert!(path == s() || s().ends_with('/') && path.starts_with(s()));
                }
            }
            "modes" => {
                for (heading, modes) in v.as_object().unwrap() {
                    let hit = hits().iter().find(|h| h["path"].as_str().unwrap().ends_with(heading)).unwrap();
                    assert_eq!(&hit["guide_modes"], modes);
                }
            }
            "contains" | "excludes" | "first_contains" | "first_excludes" => {
                let text = if key.starts_with("first_") {
                    a.text.split("\n### ").nth(1).unwrap()
                } else {
                    &a.text
                };
                for phrase in v.as_array().unwrap() {
                    assert_eq!(text.contains(phrase.as_str().unwrap()), key.ends_with("contains"), "{text}");
                }
            }
            _ => assert_eq!(a.json.get(key), Some(v), "{}", a.text),
        }
    }
}
#[test]
fn mirrored_declaration_files_do_not_change_the_selected_documentation_corpus() {
    use lockdocs_core::{index, locate::Source, Dep, Eco};
    let dir = fixture();
    let pkg = dir.path().join("node_modules/@sample/forms");
    // Alternate identities stay available to API resolution, without
    // multiplying the root import's BM25/embedding candidate population.
    let src = Source {
        dir: pkg.clone(),
        version: "1.2.3".into(),
        label: "local".into(),
        fetched: false,
        files: None,
        metadata: None,
    };
    let dep = Dep {
        eco: Eco::Npm,
        name: "@sample/forms".into(),
        version: "1.2.3".into(),
        direct: true,
        from: "package-lock.json".into(),
    };
    let before = index::build(&dep, &src, dir.path(), None);
    write(&pkg, "next/types.d.cts", &std::fs::read_to_string(pkg.join("next/types.d.ts")).unwrap());
    let after = index::build(&dep, &src, dir.path(), None);
    let selected = |idx: &index::PackageIndex| {
        idx.docs_indices(None)
            .iter()
            .map(|&i| serde_json::to_value(&idx.entries[i]).unwrap())
            .collect::<Vec<_>>()
    };
    assert_eq!(selected(&before), selected(&after));
    assert!(after.npm_api.as_ref().unwrap().entries.len() > before.npm_api.as_ref().unwrap().entries.len());
}

#[test]
fn fetched_pages_keep_edition_setup_and_equivalent_wrappers_share_prose() {
    use lockdocs_core::{index, locate, upstream, Dep, Eco};

    let dir = fixture();
    let pkg = dir.path().join("node_modules/@sample/forms");
    let data: Value = serde_json::from_str(IMPORTS).unwrap();
    let site = dir.path().join("fetched");
    files(&pkg, &data["fetched"]["package"]);
    files(&site, &data["fetched"]["site"]);
    let dep = Dep {
        eco: Eco::Npm,
        name: "@sample/forms".into(),
        version: "1.2.3".into(),
        direct: true,
        from: "fixture".into(),
    };
    let src = locate::locate(&dep, dir.path()).unwrap();
    let manifest: upstream::Manifest =
        serde_json::from_value(json!({"format":upstream::FORMAT,"repo":"fixture","tag":"v1.2.3","files":4,"bytes":300})).unwrap();
    let idx = index::build(&dep, &src, dir.path(), Some(&(site, manifest)));
    let wanted = |import: &str, phrase: &str| idx.docs_indices(Some(import)).into_iter().any(|i| idx.entries[i].doc.contains(phrase));
    for import in ["@sample/forms", "@sample/forms/v1"] {
        assert!(wanted(import, "Stable override recipe"));
        assert!(wanted(import, "Stable versioned recipe"));
        assert!(!wanted(import, "Modern-only neighboring recipe"));
        assert!(!wanted(import, "Modern versioned recipe"));
    }
    assert!(!wanted("@sample/forms/renamed", "Stable versioned recipe"));
    assert!(wanted("@sample/forms/v2", "Modern-only neighboring recipe"));
    assert!(wanted("@sample/forms/v2", "Modern versioned recipe"));
    assert!(!wanted("@sample/forms/v2", "Stable override recipe"));
    assert!(wanted("@sample/forms/v2", "Shared neutral recipe"));
}
