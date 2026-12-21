//! Compare each request's selected synthetic credential ID, including denial.
use lockdocs_core::private::{Auth, Credential, Creds, Origin, Url};

use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

fn text(out: &mut Vec<u32>, s: &str) {
    out.push(s.chars().count() as u32);
    out.extend(s.chars().map(u32::from));
}

fn site(out: &mut Vec<u32>, o: &Origin) {
    text(out, &o.scheme);
    text(out, &o.host);
    out.push(o.port.into());
}

#[test]
fn credential_selection() {
    let mut child = Command::new(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../formal/credentials/.lake/build/bin/credential-oracle"
    ))
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .spawn()
    .expect("build credential-oracle first");
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    let mut count = 0;
    let mut check = |url: &str, entries: Vec<(&str, Option<&str>)>| {
        let u = Url::parse(url).unwrap();
        let mut creds = Creds::default();
        let mut wire = Vec::new();
        site(&mut wire, &u.origin());
        text(&mut wire, &u.path);
        wire.push(entries.len() as u32);
        for (tag, (address, scope)) in entries.into_iter().enumerate() {
            let origin = Url::parse(address).unwrap().origin();
            site(&mut wire, &origin);
            text(&mut wire, scope.unwrap_or_default());
            wire.push(tag as u32);
            creds.push(Credential {
                origin,
                path_prefix: scope.map(str::to_owned),
                auth: Auth::Raw(tag.to_string()),
            });
        }
        let request = serde_json::to_string(&wire).unwrap();
        writeln!(input, "{request}").unwrap();
        let mut line = String::new();
        assert_ne!(output.read_line(&mut line).unwrap(), 0);
        let actual = creds.for_url(&u).map(|a| a.header().parse::<usize>().unwrap());
        assert_eq!(
            serde_json::to_string(&actual).unwrap(),
            line.trim_end(),
            "case {count}: {url} grants={creds:?} (Rust vs Lean)"
        );
        count += 1;
    };
    let base = "https://npm.corp.example/";
    let sites = [
        base,
        "https://npm.corp.example:8443/",
        "http://npm.corp.example/",
        "https://evil.example/",
        "https://npm.corp.example.evil.example/",
        "http://npm.corp.example:443/",
        "https://NPM.corp.example:443/",
        "https://[::1]:65535/",
    ];
    for url in sites {
        check(url, vec![(base, None)]);
    }
    check(base, vec![]);
    check(base, vec![(base, None), (base, Some(""))]);
    check(
        "https://npm.corp.example/猫/a",
        vec![(base, Some("/猫")), (base, Some("/猫")), (base, Some("/"))],
    );
    let paths = ["/", "/a", "/ab", "/a/", "/a/b", "/a?x=1", "/%2F", "/../a", "/猫/a", "/a#x"];
    let scopes = [
        None,
        Some(""),
        Some("/"),
        Some("/a"),
        Some("/a/"),
        Some("/a?"),
        Some("/%2F"),
        Some("/猫"),
        Some("/../"),
    ];
    let mut seed = 0xcafe_babe_0123_4567u64;
    let mut pick = |limit: usize| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % limit as u64) as usize
    };
    for _ in 0..10_000 {
        let host = sites[pick(sites.len())];
        let url = format!("{}{}", host.trim_end_matches('/'), paths[pick(paths.len())]);
        let mut entries = Vec::new();
        for _ in 0..pick(12) {
            let address = if pick(2) == 0 { host } else { sites[pick(sites.len())] };
            entries.push((address, scopes[pick(scopes.len())]));
        }
        check(&url, entries);
    }
    drop(input);
    assert!(child.wait().unwrap().success());
    let mut trailing = String::new();
    assert_eq!(output.read_line(&mut trailing).unwrap(), 0);
    assert_eq!(count, 10_011);
    eprintln!("{count} credential decisions matched");
}
