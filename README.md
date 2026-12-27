<div align="center">

# lockdocs

**Exact-version library docs from your lockfile — local, offline, no rate limits.**

Reads your lockfile. Answers from the docs and type declarations of the exact version you installed.<br>
npm · PyPI · crates.io · Go. MCP server + CLI in one Rust binary. No account, no API key. MIT.

[Lockdocs Pro](https://lockdocs.sylphx.com/pricing?utm_source=github&utm_medium=readme&utm_content=hero_pro) adds private package docs (npm, PyPI, Cargo, Go, GitHub Enterprise, GitLab, Bitbucket) and `lockdocs upgrade` impact reports for US$120/year.

```bash
npx -y @sylphx/lockdocs setup
```

[![npm](https://mark.sylphx.com/npm/v/@sylphx/lockdocs?color=7c9cff&label=npm)](https://www.npmjs.com/package/@sylphx/lockdocs)
[![npm downloads](https://mark.sylphx.com/npm/dm/@sylphx/lockdocs?color=7c9cff&label=downloads)](https://www.npmjs.com/package/@sylphx/lockdocs)
[![CI](https://github.com/SylphxAI/lockdocs/actions/workflows/ci.yml/badge.svg)](https://github.com/SylphxAI/lockdocs/actions/workflows/ci.yml)
[![MCP Registry](https://mark.sylphx.com/badge/MCP%20Registry-io.github.SylphxAI%2Flockdocs-42d6a4)](https://registry.modelcontextprotocol.io/v0/servers?search=lockdocs)
[![Glama MCP Server Quality Score](https://glama.ai/mcp/servers/SylphxAI/lockdocs/badges/score.svg)](https://glama.ai/mcp/servers/SylphxAI/lockdocs)
[![License: MIT](https://mark.sylphx.com/badge/license-MIT-ffb454)](https://github.com/SylphxAI/lockdocs/blob/main/LICENSE) <!-- repomap:agent-ready -->[![agent-ready 94/100](https://mark.sylphx.com/badge/agent--ready-94%2F100-brightgreen)](https://github.com/SylphxAI/repomap#agent-readiness-score)<!-- /repomap:agent-ready -->

[Docs](https://lockdocs.sylphx.com/?utm_source=github&utm_medium=readme&utm_content=nav) · [Playground](https://lockdocs.sylphx.com/playground?utm_source=github&utm_medium=readme&utm_content=nav) · [Pro, US$120/yr](https://lockdocs.sylphx.com/pricing?utm_source=github&utm_medium=readme&utm_content=nav) · [Quickstart](https://github.com/SylphxAI/lockdocs#quickstart) · [Tools](https://github.com/SylphxAI/lockdocs#what-your-agent-gets) · [Benchmarks](https://github.com/SylphxAI/lockdocs#benchmarks) · [Compare](https://github.com/SylphxAI/lockdocs#how-it-compares) · [How it works](https://github.com/SylphxAI/lockdocs#how-it-works)

<img src="https://raw.githubusercontent.com/SylphxAI/lockdocs/main/docs/public/img/demo.gif" alt="lockdocs demo: the same question in a Next.js 14 and a Next.js 15 project, then pydantic 1.10.18 answers BaseModel.dict() and pydantic 2.9.2 answers model_dump(), each cited to the installed file and line" width="100%">

<sub>A real terminal: one question, two installs. pydantic 1.10.18 answers `BaseModel.dict()` (`pydantic/main.py:427`), pydantic 2.9.2 answers `model_dump()` (`pydantic/main.py:352`). It opens with Next.js 14 vs 15 `cookies()`.</sub>

</div>

## See it work

Ask for the exact signature of `BaseModel.model_dump` in a project that pins pydantic 2.9.2 (the run in the demo above):

```text
$ lockdocs api BaseModel.model_dump --tokens 300
pydantic@2.9.2 · pypi · .venv/lib/python3.12/site-packages · pinned in uv.lock

### pydantic.main.BaseModel.model_dump (method) — pydantic@2.9.2 pydantic/main.py:352
def model_dump(self, *, mode: Literal['json', 'python'] | str = 'python', include: IncEx | None = None, …) -> dict[str, Any]
Usage docs: https://docs.pydantic.dev/2.9/concepts/serialization/#modelmodel_dump

Generate a dictionary representation of the model, optionally specifying which fields to include or exclude.
```

The same call in a pydantic 1 project answers that pydantic 1.10.18 has no `model_dump`, and shows the closest documentation instead.

## Quickstart

```bash
npx -y @sylphx/lockdocs setup     # add lockdocs to Claude Code, Codex, Cursor, VS Code, Claude Desktop, Windsurf, Gemini CLI
```

That's it. Using Claude Code only? `claude mcp add lockdocs -- npx -y @sylphx/lockdocs mcp`. `setup` detects the clients you have, writes their MCP config, and prints every change. Run it again and nothing changes. Then ask your agent something like *"Use lockdocs: how do I reject unknown keys with the zod we use?"*

Per-client and manual steps are in the [agent setup guide](https://lockdocs.sylphx.com/guide/setup). To confirm that Cursor or Claude Code cites the version in your lockfile, follow [Up-to-date docs for Cursor and Claude Code](https://lockdocs.sylphx.com/guides/up-to-date-docs-for-cursor-and-claude-code).

You can also install or run the CLI from [PyPI](https://pypi.org/project/lockdocs/):

```bash
pip install lockdocs
lockdocs --version
uvx lockdocs --version  # run without installing the CLI globally
```

From a terminal, inside any project:

```bash
npx -y @sylphx/lockdocs zod "reject unknown keys"          # docs for the zod version in your lockfile
npx -y @sylphx/lockdocs api axum::Router::route            # exact signature + doc comment
npx -y @sylphx/lockdocs resolve                            # every pinned version, and whether its docs are here
npx -y @sylphx/lockdocs fetch                              # add upstream docs at each version's git tag
```

After upgrading Lockdocs, rerun `npx -y @sylphx/lockdocs fetch` from your project directory to refresh cached upstream docs. See the [fetch guide](https://lockdocs.sylphx.com/guide/fetch).

<!-- editor-install:start (generated by scripts/editor-install.ts) -->
### Cursor and VS Code, one click

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=lockdocs&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsIkBzeWxwaHgvbG9ja2RvY3MiLCJtY3AiXX0%3D) · [Install in VS Code](https://insiders.vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522lockdocs%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522%2540sylphx%252Flockdocs%2522%252C%2522mcp%2522%255D%257D)

Requires Node 18+. Confirm the install in your editor, open your project, and enable the server. Both links run `npx -y @sylphx/lockdocs mcp` locally; no API key is needed.

For VS Code from a terminal:

```bash
code --add-mcp '{"name":"lockdocs","command":"npx","args":["-y","@sylphx/lockdocs","mcp"]}'
```

Or add the server to `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "lockdocs": {
      "command": "npx",
      "args": [
        "-y",
        "@sylphx/lockdocs",
        "mcp"
      ]
    }
  }
}
```

For `.vscode/mcp.json`, use the VS Code `servers` format:

```json
{
  "servers": {
    "lockdocs": {
      "type": "stdio",
      "command": "npx",
      "args": [
        "-y",
        "@sylphx/lockdocs",
        "mcp"
      ]
    }
  }
}
```
<!-- editor-install:end -->

<details>
<summary>Manual MCP config</summary>

```json
{
  "mcpServers": {
    "lockdocs": { "command": "npx", "args": ["-y", "@sylphx/lockdocs", "mcp"] }
  }
}
```

Claude Code: `claude mcp add lockdocs -- npx -y @sylphx/lockdocs mcp`
Claude Code plugin: `/plugin marketplace add SylphxAI/lockdocs`, then `/plugin install lockdocs@lockdocs`
Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.lockdocs]
command = "npx"
args = ["-y", "@sylphx/lockdocs", "mcp"]
```

With npm v3 lockfiles, run from the workspace root to look up a direct dependency by name. Lockdocs checks the consuming manifest and the nearest installed copy against the lock. If members pin different versions, choose one with `package@version` or run from the member directory.

The server answers for the client's workspace root (or its working directory, or `LOCKDOCS_ROOT`). Every tool also takes `root`.
</details>

## Why

Your agent writes code against the library version it remembers, not the one you installed. So it calls `.dict()` on a pydantic 2 model, `cookies()` without `await` on Next.js 15, and `/:id` routes on axum 0.8. Hosted doc servers help, but they guess the version from the prompt, cap free usage, and cannot see your private packages.

lockdocs takes the version question off the table:

- **Exact version, zero config.** It reads `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, `Cargo.lock`, `uv.lock`, `poetry.lock`, `Pipfile.lock`, `requirements*.txt` and `go.mod`. No library IDs, no "use v14" in the prompt.
- **Docs that ship with the code.** READMEs, changelogs and `docs/` folders, plus the API reference in the package itself: `.d.ts` declarations with JSDoc, Python docstrings and stubs, rustdoc comments, Go doc comments. If it is installed, it is documented, including your private and internal packages.
- **Offline and unlimited after caching.** Package files are read from `node_modules`, your virtualenv, `~/.cargo/registry` and the Go module cache. The optional model downloads once (129 MB, kept as 32 MB). Use `--offline` (or `LOCKDOCS_OFFLINE=1`) to prohibit all downloads; `LOCKDOCS_EMBED=0` disables only the model. No account or hosted query quota. First-use upstream requests reveal the public repository and version being fetched, not your question or project files.
- **Upstream docs on first use.** Packages like Next.js, Django and FastAPI ship no docs. Queries automatically add public GitHub docs at the immutable commit resolved from your pinned release tag, anonymously and with bounded downloads. `--no-fetch` or `LOCKDOCS_FETCH=0` opts out; cached docs still work offline. Failures are reported alongside local answers, never replaced with latest-version docs.
- **Meaning, not just words.** Hybrid retrieval: BM25 fused with a small local embedding model (downloaded once, 32 MB on disk), plus API redirects from deprecation notes ("use `model_validate` instead").
- **Small, cited answers.** Packed into a token budget (1,200 by default), every section cited as `package@version path:line`.

## What your agent gets

Three tools, cheap enough to call before every unfamiliar API:

| Tool | Ask it | Returns |
|---|---|---|
| `resolve` | "Which zod do we use?" | Pinned versions from every lockfile, direct vs transitive, and where their docs are (or what to install) |
| `docs` | "How do I reject unknown keys?" (optionally `package: "zod"`) | The most relevant README, changelog and API sections of the installed version, within budget, each cited `zod@4.1.5 v4/classic/schemas.d.ts:453` |
| `api` | `z.object`, `tokio::spawn`, `BaseModel.model_dump`, `gin.Context.JSON` | The exact signature and doc comment, overloads, members of a class/interface/struct/trait, and other matches |

Arguments and responses for each tool: [MCP tools reference](https://lockdocs.sylphx.com/reference/tools).

## Ecosystems

| Ecosystem | Versions from | Docs read from | API reference |
|---|---|---|---|
| npm | `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml` (v5-v9), `yarn.lock` (v1 and Berry), `bun.lock`; else `package.json` + `node_modules` | `node_modules` (including pnpm's `.pnpm` store and monorepo roots), Yarn PnP zip cache (`.yarn/cache`, global Berry cache) | `.d.ts`/`.d.mts`/`.d.cts` with JSDoc; `@types/*` when the package ships none; JSDoc'd JS otherwise |
| PyPI | `uv.lock`, `poetry.lock`, `pdm.lock`, `Pipfile.lock`, `requirements*.txt`; else the virtualenv | `.venv`, `venv`, `$VIRTUAL_ENV`, `$CONDA_PREFIX`, then the system interpreter | Docstrings and signatures from `.py`, `.pyi` stubs; README from the wheel's METADATA |
| crates.io | `Cargo.lock` | `~/.cargo/registry/src` (or `$CARGO_HOME`), git dependencies from `~/.cargo/git/checkouts`, `vendor/` | Public items with rustdoc (`///`, `//!`), including items declared inside macros such as tokio's `cfg_rt!` |
| Go | `go.mod` (with `replace`) | `$GOMODCACHE`/`~/go/pkg/mod`, `vendor/` | Exported funcs, methods, types, interface methods with doc comments; package docs |

Legacy copies bundled inside a package (`zod/v3` inside zod 4, `pydantic/v1` inside pydantic 2) rank below the current API.

### Upstream docs on first use

The first `docs` or `api` query adds the selected dependencies' public release-tag docs once: it finds the GitHub repository in the package's own metadata and the git tag of your pinned version, resolves that tag to an immutable commit, and downloads only its docs folders (Markdown, MDX, reStructuredText, docs examples). It does not use ambient GitHub credentials or download major-version website docs by default. Previously opted-in docs-site caches are preserved and their provenance stays visible. `lockdocs fetch` remains available to prewarm docs and explicitly add major-version docs sites. Answers then cite `next@15.1.0 upstream:docs/01-app/.../cookies.mdx:12`. See [Upstream docs and fetching](https://lockdocs.sylphx.com/guide/fetch?utm_source=github&utm_medium=readme&utm_content=fetch_guide).

### Not installed? Fetch the exact version (opt-in)

Registry package downloads remain opt-in; default upstream enrichment uses installed package metadata (plus the one-time embedding model download). If a pinned package is not installed (a fresh clone, CI, a lockfile you are reviewing), it says so and tells you how to install it. Pass `--fetch` (or set `LOCKDOCS_FETCH=1`, or `lockdocs setup --fetch`) to let it download exactly that version from the registry (npm tarball, PyPI wheel or sdist, crates.io `.crate`, Go module proxy zip) into its cache. Fetched answers say `fetched from registry.npmjs.org`. You can also ask for a version you do not use: `lockdocs npm:zod@4.1.5 "strict object" --fetch`.

## Benchmarks

<!-- bench:start -->
105 questions whose correct answer depends on the version, over 15 libraries (zod, Next.js, React Router, pydantic, axum, tokio, Tailwind CSS, ESLint, Prisma, React, Vite, Express, SQLAlchemy, Django, FastAPI), each asked in a real project with that version installed. An answer passes when it contains the version-correct API and none of the other version's. Same questions and grader against Context7's anonymous API, on a GitHub-hosted runner ([run](https://github.com/SylphxAI/lockdocs/actions/runs/36804076600)):

| | correct | older majors | newer majors | tokio | held-out | median tokens | median latency |
|---|---|---|---|---|---|---|---|
| lockdocs, default first use | 70/105 | 28/45 | 38/55 | 4/5 | 10/18 | 894 | 185 ms |
| lockdocs + `lockdocs fetch` | 96/105 | 38/45 | 53/55 | 5/5 | 16/18 | 880 | 58 ms |
| Context7 (anonymous) | 77/105 | 19/45 | 53/55 | 5/5 | 15/18 | 908 | 2,583 ms |
<!-- bench:end -->

- **Where versions matter most, lockdocs wins by 2x** (38/45 vs 19/45 on older majors). Context7 often answers with the newest API (pydantic 1 questions get pydantic 2 answers).
- **Tied on the newest majors (53/55 each) and on tokio (5/5 each); ahead on held-out questions (16/18 vs 15/18)**, which were written before the ranking changes they measure and not used for tuning.
- **Faster, fewer tokens, no quota.** Median 58 ms per question after `lockdocs fetch` (185 ms on first use), a fresh CLI process each time. Context7's hosted API took a median 2,583 ms in the earlier runs its reused answers come from.

Method, questions, per-question results and scripts: [benchmark page](https://lockdocs.sylphx.com/benchmarks?utm_source=github&utm_medium=readme&utm_content=benchmarks_section) and [`bench/`](https://github.com/SylphxAI/lockdocs/tree/main/bench).

The same 105 questions are also asked through [Sylphx Search](https://sylphx.com) — our platform's web search, whose technical-documentation vertical is the hosted index for docs that never ship inside a package — with `bench/cloud.py`. Local and cloud answer one corpus with one grader, so lockdocs and Sylphx Search are one index format and one ranking rather than two products.

## How it compares

| | **lockdocs** | Context7 | docs-mcp-server | Ref |
|---|---|---|---|---|
| Where docs come from | Your installed packages | Hosted index of public repos and sites | Sites and repos you scrape into a local index | Hosted index |
| Which version | Exact, from your lockfile | Chosen by library ID or prompt; a few indexed versions per library | The version you scraped | Mostly latest |
| Per-library setup | None | None | Scrape each library (and version) | None |
| Private / internal packages | Yes, if installed | Paid plans | Yes, if you scrape them | Private GitHub repos and PDFs you connect (plan limits) |
| API reference from types and doc comments | `.d.ts`, docstrings, rustdoc, Go doc | Doc snippets | Doc pages | Doc pages |
| Works offline | Yes | No | After scraping | No |
| Limits | None | Anonymous `ratelimit-limit: 200` (observed); free key 1,000 calls/month | None | 200 free credits once, then from $19/month |
| Account / API key | No | Optional | Optional (embeddings) | Yes |
| License | MIT | MIT client, hosted service | MIT | Proprietary |

Context7 knows many sites and guides that never ship inside a package, so for a question whose answer lives only on a docs website, it can do better. lockdocs is for the other case: when the version matters, when you are offline or rate-limited, and when the package is yours. They combine well.

[Lockdocs vs Context7](https://lockdocs.sylphx.com/compare) compares the two feature by feature and cites the Context7 README revision it checked. To see the difference in your own Next.js project, run the `cookies` lookup in [Context7 alternative for exact-version docs](https://lockdocs.sylphx.com/context7-alternative).

## How it works

1. **Resolve.** Parse every lockfile in the project (and monorepo roots above it) into exact `(ecosystem, name, version)` triples, marking direct dependencies.
2. **Locate.** Find each package's files on disk and check the installed version against the lockfile. Drift is reported, never hidden.
3. **Extract.** Split READMEs, changelogs and doc folders into heading-scoped sections; parse `.d.ts`, Python, Rust and Go sources with tree-sitter into symbols with signatures, doc comments and qualified paths (`z.object`, `tokio::task::spawn`, `pydantic.main.BaseModel.model_dump`).
4. **Index and cache.** BM25 (identifier-aware tokenizer, light stemming, a small programming synonym table) plus one embedding per entry from a static model2vec model, cached on disk by package, version and source, so each version is indexed once, ever.
5. **Answer.** Fuse keyword and embedding scores, apply docs signals and deprecation redirects, then pack results into the token budget with citations.

Typical costs on a GitHub-hosted runner: indexing every declaration in Next.js 15 (7,700 symbols) takes about 0.4 s, zod 4 about 0.05 s, once per version; a query then takes 5-20 ms.

## CLI

```text
lockdocs <package> [question]   Docs for the version this project pins (no question: overview)
lockdocs resolve [filter]       Pinned versions and where their docs are
lockdocs docs <question>        Search all direct dependencies (--pkg to focus)
lockdocs api <symbol>           Exact signature + doc comment
lockdocs fetch [package...]     Once: upstream docs at each version's tag, missing packages, the model
lockdocs index [package]        Build indexes ahead of time
lockdocs cache [clean]          Show or delete the cache
lockdocs upgrade <pkg> <ver>    Pro: API changes from the pinned version to <ver>, with your call sites
lockdocs login [--no-browser]   Connect the CLI to your Pro account
lockdocs setup                  Configure MCP clients (--client a,b --dry-run --remove --fetch)
lockdocs mcp                    MCP server on stdio

Options: -C/--root <dir>, --pkg <package>, --tokens <n>, --fetch, --no-fetch, --offline, --json
```

Prebuilt binaries for macOS (arm64, x64), Linux glibc (x64, arm64) and Windows x64 ship through npm; each [GitHub release](https://github.com/SylphxAI/lockdocs/releases) has them too. From source: `cargo install --git https://github.com/SylphxAI/lockdocs lockdocs`.

## Pro

Everything above is free, under MIT. Pro adds two things for teams. Private sources: lockdocs reads your internal packages and docs from the private npm, PyPI, Cargo and Go registries and the GitHub Enterprise, GitLab and Bitbucket hosts you already use, with the credentials your `.npmrc`, uv, pip, Cargo, Go and git already hold, each sent only to its own host, inside the same `resolve`, `docs` and `api` tools and `lockdocs fetch`. And the upgrade report (`lockdocs upgrade next 15.0.0`, or `upgrade_to` in the `docs` tool): which APIs you call were removed, renamed or deprecated between your pinned version and the target, with your call sites.

[Get Lockdocs Pro for US$120/year](https://lockdocs.sylphx.com/pricing?utm_source=github&utm_medium=readme&utm_content=pro_section). Once Pro is active, connect your terminal by signing in with the same account and approving the CLI in your browser:

```sh
lockdocs login
```

Use `--no-browser` to print the approval URL instead of opening it automatically. The CLI saves your licence locally and checks it offline. In CI, you can provide a valid Pro licence token through the `LOCKDOCS_LICENCE_TOKEN` secret environment variable.

## Privacy

lockdocs reads files on your machine and answers over stdio. Network use: the embedding model once from huggingface.co (pinned revision, SHA-256 checked; `LOCKDOCS_EMBED=0` or `--offline` skips it), and anonymous GitHub requests (git tag lookup and one `codeload.github.com` tarball, not the rate-limited REST API; a repository whose archive is too large or whose download fails is read file by file through the REST API instead) for public docs at the resolved release commit on first query. `--fetch` / `lockdocs fetch` also access public registries and major-version docs-site repositories; only these explicit fetches may use `GITHUB_TOKEN` / `GH_TOKEN`, and only on api.github.com (never on git, codeload or raw downloads; private repositories are not supported). Upstream requests disclose the repository, version and file paths, not your question, lockfile or project files. `--no-fetch` / `LOCKDOCS_FETCH=0` disables query package/docs downloads; `--offline` / `LOCKDOCS_OFFLINE=1` prohibits all downloads. The cache lives in your OS cache directory (`LOCKDOCS_CACHE` overrides it).

## Open-source README visuals

The **AI-friendliness badge** above is generated locally by
[repomap's agent-readiness score](https://github.com/SylphxAI/repomap#agent-readiness-score).
Run `npx -y @sylphx/repomap score` in your repository to get the checks, suggested
fixes and a badge snippet. The score is a heuristic, not a security audit or a
certification. Scoring does not upload your source; only publish a score for a
private repository if you intend to make that score public.

**GitHub data cards** are served by the open-source
[Mark](https://github.com/SylphxAI/readme-mark#github-stats--live-cached-no-token)
service. Here is this public repository's card:

[![lockdocs GitHub repository card](https://mark.sylphx.com/api/pin.svg?username=SylphxAI&repo=lockdocs)](https://github.com/SylphxAI/lockdocs)

```markdown
[![lockdocs GitHub repository card](https://mark.sylphx.com/api/pin.svg?username=SylphxAI&repo=lockdocs)](https://github.com/SylphxAI/lockdocs)
```

Replace `username` and `repo` with your public repository. No user token is
needed. See Mark's [card options and self-hosting instructions](https://github.com/SylphxAI/readme-mark#readme).

## Also from Sylphx

Built by [Sylphx](https://sylphx.com).

<!-- generated:also-from -->
- [**Anymd**](https://github.com/SylphxAI/anymd): Local-first MCP server that converts PDFs, Office documents and other files to Markdown.
- [**Repomap**](https://github.com/SylphxAI/repomap): Local-first MCP server for navigating a codebase: symbol search, call paths and change impact.
- [**skills**](https://github.com/SylphxAI/skills): Battle-tested agent skills for Claude Code and Codex, installed in one command.
- [**readme-mark**](https://github.com/SylphxAI/readme-mark): Beautiful README images from one URL: banners, badges, icons and stats cards.

More from Sylphx: https://sylphx.com/open-source
<!-- /generated:also-from -->

- [**Sylphx apps**](https://sylphx.com/apps): Apps and tools from Sylphx.

## Star history

[![Star History Chart](https://api.star-history.com/svg?repos=SylphxAI/lockdocs&type=Date)](https://star-history.com/#SylphxAI/lockdocs&Date)

## Support

Questions, a bug, or a team rollout? Email [hi@sylphx.com](mailto:hi@sylphx.com) or [open an issue](https://github.com/SylphxAI/lockdocs/issues).

---

MIT licence. © Sylphx Limited, registered in England and Wales, company no. 16438428. Registered office: 128 City Road, London EC1V 2NX, United Kingdom. Email [hi@sylphx.com](mailto:hi@sylphx.com). [Privacy](https://sylphx.com/legal/privacy) · [Terms](https://sylphx.com/legal/terms) · [sylphx.com](https://sylphx.com)
