//! Continue a public declaration query across installed npm package boundaries.
//! Cache only within this answer: the public package stamp does not cover its dependencies.

#[path = "import.sx"]
mod policy;

use crate::est_tokens;
use crate::extract::{npm_sources, Entry, Kind};
use crate::locate::Source;
use crate::npm_api::{PublicApi, Root};
use crate::query::entries::npm_import_base;
use crate::query::packages::ReadyPkg;
use crate::query::render::{provenance, Pack};
use crate::query::Answer;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

fn read_json(path: &Path) -> Option<Value> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > 32 << 20 {
        return None;
    }
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

struct Install<'a> {
    base: &'a Path,
    packages: &'a Value,
}

impl Install<'_> {
    // Never consult a global package index by name. Use Node's nearest installed
    // slot and require agreement between that exact lock key and its manifest.
    fn locate(&self, from: &str, name: &str) -> Option<Source> {
        if name.is_empty()
            || name
                .split('/')
                .any(|s| s.is_empty() || s.starts_with('.') || !s.bytes().all(|c| c.is_ascii_alphanumeric() || b"@._-".contains(&c)))
        {
            return None;
        }
        let mut parent = from;
        loop {
            let rel = if parent.is_empty() {
                format!("node_modules/{name}")
            } else {
                format!("{parent}/node_modules/{name}")
            };
            let mut dir = self.base.to_owned();
            let mut present = true;
            for part in rel.split('/') {
                dir.push(part);
                match dir.symlink_metadata() {
                    Ok(m) if m.is_dir() => (),
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                        present = false;
                        break;
                    }
                    _ => return None,
                }
            }
            let pin = self.packages.get(&rel);
            let version = pin.and_then(|p| p["version"].as_str());
            let valid = if present {
                let manifest = read_json(&dir.join("package.json"))?;
                manifest["name"] == name
                    && version.is_some()
                    && manifest["version"].as_str() == version
                    && pin.is_some_and(|p| p["link"] != true && (p.get("name").is_none() || p["name"] == name))
            } else {
                false
            };
            match policy::slot(present.into(), pin.is_some().into(), valid.into()) {
                2 => {
                    return Some(Source {
                        dir,
                        files: None,
                        metadata: None,
                        version: version?.into(),
                        label: rel,
                        fetched: false,
                    })
                }
                1 if !parent.is_empty() => parent = parent.rsplit_once("/node_modules/").map_or("", |(p, _)| p),
                _ => return None,
            }
        }
    }
}

fn entrypoint<'a>(api: &'a PublicApi, import: &str) -> Option<&'a Root> {
    let mut ranked = BTreeMap::<u8, Vec<&Root>>::new();
    for r in api.roots.iter().filter(|r| r.import == import) {
        let conditions: Vec<_> = r.conditions.split('/').collect();
        let unsupported = conditions.iter().any(|c| !matches!(*c, "" | "types" | "legacy" | "import" | "default"));
        let rank = policy::edition(
            unsupported.into(),
            conditions.contains(&"import").into(),
            conditions.contains(&"default").into(),
        );
        if rank != 0 {
            ranked.entry(rank).or_default().push(r);
        }
    }
    let (_, roots) = ranked.first_key_value()?;
    roots.iter().all(|r| r.file == roots[0].file).then_some(roots[0])
}

pub(super) fn answer(base: &Path, public: &ReadyPkg, import: Option<&str>, symbol: &str, tokens: usize) -> Option<Answer> {
    let (idx, dep, _) = public;
    let api = idx.npm_api.as_ref()?;
    let import = import.unwrap_or(&idx.name);
    let root = entrypoint(api, import)?;
    let first = api.follow(root, symbol, &api.entries);
    if first.unresolved || first.type_only || first.external.is_empty() || !first.entries.is_empty() || idx.fetched || idx.version != dep.version {
        return None;
    }
    let lock = read_json(&base.join("package-lock.json"))?;
    let install = Install {
        base,
        packages: lock.get("packages")?,
    };
    let src = install.locate("", &idx.name)?;
    if src.label != idx.source || src.version != idx.version {
        return None;
    }
    let mut pending = Vec::new();
    for (spec, path) in first.external {
        pending.push((src.label.clone(), spec, path));
    }
    let mut visited = BTreeSet::new();
    let mut loaded = BTreeMap::new();
    let mut origin = None;
    let mut declarations = BTreeMap::<(u32, usize), Entry>::new();
    while let Some((from, spec, path)) = pending.pop() {
        if visited.len() >= 128 || pending.len() > 512 {
            return None;
        }
        let name = npm_import_base(&spec);
        let target = install.locate(&from, name)?;
        if !visited.insert((target.label.clone(), spec.clone(), path.clone())) {
            continue;
        }
        let graph = loaded
            .entry(target.label.clone())
            .or_insert_with(|| PublicApi::build(name, &target.dir, &npm_sources(&target, None)));
        let route = entrypoint(graph, &spec)?;
        let result = graph.follow(route, &path, &graph.entries);
        if result.unresolved || result.type_only {
            return None;
        }
        for (next, symbol) in result.external {
            pending.push((target.label.clone(), next, symbol));
        }
        for i in result.entries {
            let e = &graph.entries[i];
            let key = (target.label.clone(), format!("{name}@{}", target.version), e.file.clone(), e.path.clone());
            // A diamond may reach one declaration twice. Equal signatures at
            // different locations, on the other hand, are still ambiguous.
            if origin.get_or_insert(key.clone()) != &key {
                return None;
            }
            if matches!(e.kind, Kind::Function) {
                declarations.insert((e.line, i), e.clone());
            }
        }
    }
    let (location, defining, _, _) = origin?;
    if location == src.label {
        return None;
    }
    let (_, best) = declarations.first_key_value()?;
    let mut sources = provenance(std::slice::from_ref(public));
    sources.push(json!({"package": defining, "source": location, "registry_fetched": false}));
    let mut out = Pack::new(tokens);
    out.push_raw(&format!(
        "{} · npm · {} · pinned in {}\nPublic import: `{import}` · symbol `{symbol}`\nDefined by: {defining} · {location}\n",
        idx.id(),
        idx.source,
        dep.from
    ));
    for e in declarations.values() {
        out.push_block(&format!(
            "### {} ({}) — {defining} {}:{}\n```ts\n{}\n```\n",
            e.path,
            e.kind.as_str(),
            e.file,
            e.line,
            e.sig
        ));
    }
    if !best.doc.is_empty() {
        out.push_block(&best.doc);
    }
    Some(Answer {
        text: out.text.clone(),
        json: json!({"status":"exact","package":idx.id(),"defining_package":defining,"provenance":sources,"import":import,"symbol":symbol,
        "kind":best.kind.as_str(),"path":best.path,"signature":best.sig,"file":best.file,"line":best.line,"doc":best.doc,"members":[],"alternatives":[],
        "applicability":[{"import":import,"conditions":root.conditions.trim_start_matches('/'),"entrypoint":root.file,"package":defining,"file":best.file,"line":best.line,"path":best.path}],
        "overloads":declarations.values().skip(1).map(|e|json!({"line":e.line,"signature":e.sig})).collect::<Vec<_>>(),"tokens":est_tokens(&out.text)}),
    })
}
