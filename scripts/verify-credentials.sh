#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d "$RUNNER_TEMP/lean.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
curl -fsSL --retry 3 https://github.com/leanprover/lean4/releases/download/v4.37.1/lean-4.37.1-linux.tar.zst -o lean.zst
echo 'dd354d8f12414de3ca9c53290c70c38f4272bd6d6c9b659da24fd3438873bea1  lean.zst' | sha256sum -c -
tar --zstd -xf lean.zst
mv lean-4.37.1-linux toolchain
export PATH="$tmp/toolchain/bin:$PATH"
cd "$GITHUB_WORKSPACE"
bash formal/credentials/verify.sh

cargo install --locked kani-verifier --version '=0.68.0'
cargo kani setup
cargo kani -p lockdocs-core --lib --exact --harness private::auth::proofs::credential_isolation --output-format terse
git diff --exit-code -- Cargo.lock
