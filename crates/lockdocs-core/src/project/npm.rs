//! npm v3 direct edges belong to importers, not to the top-level install.
#![forbid(unsafe_code)]

#[path = "slot.sx"]
mod kernel;

use crate::{locate::Source, Dep, Eco};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

const SECTIONS: [&str; 4] = ["dependencies", "optionalDependencies", "devDependencies", "peerDependencies"];

struct Edge {
    importer: String,
    consumer: Option<String>,
    section: &'static str,
    spec: String,
    slot: String,
}

pub(crate) struct Workspace {
    root: PathBuf,
    edges: BTreeMap<String, Vec<Edge>>,
}

fn component(s: &str) -> bool {
    !s.is_empty() && !s.ends_with(['.', ' ']) && !s.contains(['\\', ':']) && !s.chars().any(char::is_control) && !s.eq_ignore_ascii_case("node_modules")
}

fn package(s: &str) -> bool {
    let part = |p: &str| component(p) && p.bytes().all(|b| b.is_ascii_alphanumeric() || b"._~-".contains(&b));
    s.len() <= 214
        && match s.strip_prefix('@') {
            None => part(s),
            Some(rest) => rest.split_once('/').is_some_and(|(scope, name)| part(scope) && part(name)),
        }
}

// Only lock keys are candidates. Never expand patterns by walking the checkout.
fn matches(pattern: &str, path: &str) -> bool {
    let parts: Vec<_> = path.split('/').collect();
    let mut matched = vec![false; parts.len() + 1];
    matched[0] = true;
    for pat in pattern.trim_start_matches("./").trim_end_matches('/').split('/') {
        if pat == "**" {
            for i in 0..parts.len() {
                matched[i + 1] |= matched[i] && !parts[i].starts_with('.');
            }
        } else {
            for i in (0..parts.len()).rev() {
                let p = parts[i];
                matched[i + 1] = matched[i]
                    && (pat == p
                        || pat
                            .split_once('*')
                            .is_some_and(|(a, b)| (!p.starts_with('.') || a.starts_with('.')) && p.strip_prefix(a).is_some_and(|s| s.ends_with(b))));
            }
            matched[0] = false;
        }
    }
    matched[parts.len()]
}

fn member(pkg: &Value, path: &str) -> bool {
    let w = &pkg["workspaces"];
    let Some(patterns) = w.as_array().or_else(|| w["packages"].as_array()) else {
        return false;
    };
    if patterns.len() > 2048 {
        return false;
    }
    let mut included = false;
    for pat in patterns.iter().filter_map(Value::as_str) {
        // Do not treat unsupported exclusions as permission to read a member.
        if pat.len() > 1024
            || (pat.starts_with('!') && (pat.contains(['?', '[', '{', '(', '\\']) || pat.split('/').any(|p| p != "**" && p.matches('*').count() > 1)))
        {
            return false;
        }
        if matches(pat.trim_start_matches('!'), path) {
            included = !pat.starts_with('!');
        }
    }
    included
}

// Distinguish an absent candidate from a blocked component. In particular a
// broken link, permission error or non-directory must never mean 'ascend'.
fn directory(root: &Path, rel: &str) -> Result<Option<PathBuf>, ()> {
    let mut path = root.to_owned();
    if !rel.is_empty() {
        for part in rel.split('/') {
            path.push(part);
            match path.symlink_metadata() {
                Ok(m) if m.is_dir() => (),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
                _ => return Err(()),
            }
        }
    }
    Ok(Some(path))
}

fn manifest(dir: &Path) -> Option<Value> {
    let p = dir.join("package.json");
    let m = p.symlink_metadata().ok()?;
    if !m.is_file() || m.len() > 2 * 1024 * 1024 {
        return None;
    }
    serde_json::from_slice(&std::fs::read(p).ok()?).ok()
}

fn slots<'a>(importer: &'a str, name: &'a str) -> impl Iterator<Item = String> + 'a {
    std::iter::successors(Some(importer), |s| (!s.is_empty()).then(|| s.rsplit_once('/').map_or("", |(p, _)| p))).map(move |p| {
        if p.is_empty() {
            format!("node_modules/{name}")
        } else {
            format!("{p}/node_modules/{name}")
        }
    })
}

impl Workspace {
    pub(super) fn load(root: &Path, cwd: &Path, lock: &Value, deps: &mut Vec<Dep>, from: &str) -> Option<Self> {
        let pkgs = lock.get("packages")?.as_object()?;
        let base = pkgs.get("")?;
        if lock["lockfileVersion"] != 3 || base.get("workspaces").is_none() {
            return None;
        }
        let scope = cwd.strip_prefix(root).ok()?.to_str()?.replace('\\', "/");
        let mut ws = Self {
            root: root.to_owned(),
            edges: BTreeMap::new(),
        };
        let mut direct = Vec::new();
        for (path, importer) in pkgs {
            if !scope.is_empty() && path != &scope {
                continue;
            }
            if !path.is_empty() && (path.len() > 1024 || path.split('/').count() > 32 || !path.split('/').all(component) || !member(base, path)) {
                continue;
            }
            let mut seen = HashSet::new();
            for section in SECTIONS {
                let Some(map) = importer[section].as_object() else { continue };
                for (name, spec) in map {
                    if !package(name) || !seen.insert(name) {
                        continue;
                    }
                    let Some(spec) = spec.as_str() else { continue };
                    let Some((slot, pin)) = slots(path, name).find_map(|s| pkgs.get(&s).map(|p| (s, p))) else {
                        continue;
                    };
                    let Some(v) = pin["version"].as_str() else { continue };
                    if pin["link"] == true || pin["name"].as_str().is_some_and(|n| n != name) {
                        continue;
                    }
                    if v.is_empty() || v.len() > 256 || !v.bytes().all(|b| b.is_ascii_alphanumeric() || b".-+".contains(&b)) {
                        continue;
                    }
                    let git = pin["resolved"].as_str().is_some_and(crate::lockfile::git_url) || crate::lockfile::git_url(v);
                    let dep = Dep {
                        eco: Eco::Npm,
                        name: name.clone(),
                        version: v.into(),
                        direct: true,
                        from: if git { format!("{from} (git)") } else { from.into() },
                    };
                    ws.edges.entry(dep.id()).or_default().push(Edge {
                        importer: path.clone(),
                        consumer: importer["name"].as_str().filter(|n| n.len() <= 214).map(String::from),
                        section,
                        spec: spec.into(),
                        slot,
                    });
                    direct.push(dep);
                }
            }
        }
        if scope.is_empty() {
            for d in deps.iter_mut() {
                d.direct = false;
            }
            direct.append(deps);
        }
        *deps = direct;
        Some(ws)
    }

    fn consumer(&self, edge: &Edge, name: &str, version: &str) -> Option<String> {
        let root = manifest(&self.root)?;
        let path = &edge.importer;
        let pkg = if path.is_empty() {
            root
        } else {
            if !member(&root, path) {
                return None;
            }
            manifest(&directory(&self.root, path).ok()??)?
        };
        let actual = pkg["name"].as_str();
        if edge.consumer.as_deref().is_some_and(|n| Some(n) != actual) || pkg[edge.section][name] != edge.spec {
            return None;
        }
        // Exact numeric requirements must also agree with the selected pin.
        if edge.spec.split('.').count() == 3 && edge.spec.split('.').all(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())) && edge.spec != version {
            return None;
        }
        let label = if path.is_empty() { "." } else { path };
        Some(actual.filter(|s| package(s)).map_or_else(|| label.to_string(), |s| format!("{s} ({label})")))
    }

    pub(crate) fn consumers(&self, d: &Dep) -> Vec<String> {
        self.edges
            .get(&d.id())
            .into_iter()
            .flatten()
            .take(32)
            .map(|e| self.consumer(e, &d.name, &d.version).unwrap_or_else(|| format!("{} (unverified)", e.importer)))
            .collect()
    }

    fn installed(&self, d: &Dep, path: &str, slot: &str) -> Option<Source> {
        for label in slots(path, &d.name) {
            let dir = directory(&self.root, &label).ok()?;
            let locked = label == slot;
            let exact = locked
                && dir
                    .as_deref()
                    .and_then(manifest)
                    .is_some_and(|p| p["name"] == d.name && p["version"] == d.version);
            match kernel::slot(locked.into(), dir.is_some().into(), exact.into()) {
                0 => continue,
                1 => {
                    return Some(Source {
                        dir: dir?,
                        label,
                        version: d.version.clone(),
                        fetched: false,
                        metadata: None,
                        files: None,
                    })
                }
                _ => return None,
            }
        }
        None
    }

    pub(crate) fn source(&self, d: &Dep) -> Result<(Source, Option<String>), String> {
        if d.direct {
            if let Some(edges) = self.edges.get(&d.id()) {
                for edge in edges.iter().take(32) {
                    if let Some(label) = self.consumer(edge, &d.name, &d.version) {
                        if let Some(src) = self.installed(d, &edge.importer, &edge.slot) {
                            return Ok((src, Some(format!("Direct workspace consumer: {label}"))));
                        }
                    }
                }
            }
        } else if package(&d.name) {
            if let Some(src) = self.installed(d, "", &format!("node_modules/{}", d.name)) {
                return Ok((src, None));
            }
        }
        Err(format!("{} unavailable: missing installation or workspace manifest/lock drift", d.id()))
    }
}
