#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ -L formal || -L formal/credentials ]]; then exit 1; fi
cd formal/credentials
if [[ -n $(find . -type l -print -quit) ]]; then exit 1; fi
# Byte-exact allowlist also rejects duplicate manifest keys and dependency overrides.
sha256sum -c <<'HASH'
ee50389be88b60a29b408a5a35733f6b72f62aa256890ce6036c5075dbb35a38  lake-manifest.json
245f379ce06e78af1a69593648ef7a1759338428e5043575db7079b384334b4f  lakefile.toml
HASH
grep -Fxq 'leanprover/lean4:v4.37.1' lean-toolchain
lean --version | grep -F 'version 4.37.1,'
python3 - <<'PY'
import re, subprocess
from pathlib import Path

# Small closed source set. Disallow strings and block comments altogether in Policy.
files = {str(f) for f in Path('.').rglob('*.lean') if '.lake' not in f.parts}
if files != {'Policy.lean', 'Main.lean'}:
    raise SystemExit(f'unexpected Lean files: {files}')
policy = Path('Policy.lean').read_text()
main = Path('Main.lean').read_text()
if any(x in policy for x in ('"', '/-', '«', '»', '#', '@', '`')):
    raise SystemExit('unsupported proof syntax')
for src in (policy, main):
    if re.search(r'\b(sorry|sorryAx|admit|axiom|unsafe|implemented_by|extern|partial|native_decide|dbg_trace|opaque|meta|macro|elab|syntax|run_cmd|initialize|builtin_initialize|set_option)\b|#eval', src):
        raise SystemExit('unsupported Lean construct')
if re.search(r'\b(Lean|Lake|IO|Main)\b', policy) or re.findall(r'\bimport\s+(\S+)', policy) != ['Std']:
    raise SystemExit('Policy may only import Std')
if re.search(r'\b(theorem|lemma)\b', main):
    raise SystemExit('proofs belong in Policy')
names = re.findall(r'\b(?:theorem|lemma)\s+(\w+)', policy)
if sorted(names) != ['confined', 'denied', 'longest']:
    raise SystemExit(f'unexpected declarations: {names}')
subprocess.run(['lake', 'build', 'credential-oracle'], check=True)
probe = 'import Policy\n' + ''.join(f'#print axioms {n}\n' for n in names)
log = subprocess.check_output(['lake', 'env', 'lean', '--stdin'], input=probe, text=True)
print(log, end='')
for line in log.splitlines():
    m = re.fullmatch(r"'(\w+)' (?:depends on axioms: \[(.*)\]|does not depend on any axioms)", line)
    if not m or m[1] not in names or (m[2] and set(m[2].split(', ')) - {'propext','Classical.choice','Quot.sound'}):
        raise SystemExit(f'unexpected audit output: {line}')
    names.remove(m[1])
if names:
    raise SystemExit(f'missing axiom reports: {names}')
PY
cargo test --locked -p lockdocs-core --features lean-oracle --test lean_differential -- --nocapture
