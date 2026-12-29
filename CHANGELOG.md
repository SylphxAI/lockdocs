# Changelog

## 0.7.13

- Ask about an installed npm workspace dependency from the repository root. Answers now identify the direct consumer and use its locked installation, even when a different version is hoisted. Conflicting direct pins are listed instead of choosing one.

## 0.7.12

- Answers now flag cached upstream docs fetched with older rules and show the `lockdocs fetch <pkg>` command to refresh them.

## 0.7.11

- `lockdocs fetch` now includes code examples that docs pull in from other files in the same release, such as FastAPI’s startup guide. After upgrading, run `lockdocs fetch` again to refresh previously fetched docs.

## 0.7.10

- `lockdocs fetch` now selects Express API pages and English guides for the major version pinned in your lockfile. Run it again to refresh previously fetched Express docs.

## 0.7.9

- CLI prompts to upgrade to or renew Pro now link to [Lockdocs pricing](https://lockdocs.sylphx.com/pricing).
- The Pro guide explains single-seat annual pricing and how to connect the CLI with `lockdocs login`.

## 0.7.8

- `lockdocs login` opens the Lockdocs website by default. No environment variable is needed to connect the CLI to your Pro account.

## 0.7.6

- The checkout return page no longer polls for purchase status in the browser.
- Package and MCP Registry metadata now point to `https://lockdocs.sylphx.com`.

## 0.7.5

- **Homebrew and Scoop publish through the release job's identity.** The caller-owned publisher uses the existing Access/Broker path from mcp-kit 0.8.6 and fails visibly when a declared destination cannot be authorized, replacing the old credential-dependent silent skip.
- **Docs respect example imports.** Markdown sections inherit their setup's npm import scope, including across long-section chunks. A section for another API edition and its parent context no longer appear in the selected edition's answers. Unknown or mixed-edition examples are excluded conservatively; shared helpers do not make two editions interchangeable. Index format 16 rebuilds cached sections.
- **Questions can name a public import.** A root docs search narrows to exact public imports named in the question, while an explicit alternate selection takes precedence. Explicit calls such as `cookies()` resolve through that entrypoint before same-named members in referenced types. Legacy package-wide search remains available.

## 0.7.4

- **Legacy npm subpaths remain searchable.** Packages without an `exports` map keep package-wide docs search, and explicit subpaths such as `next/headers` resolve their declaration graphs in both `docs` and `api`. Packages with an `exports` map retain the version and import isolation added in 0.7.3. Index format 15 rebuilds cached package scopes.

## 0.7.3

- **Search follows the selected npm import.** Default offline docs searches use the root declaration graph, so packages bundling multiple API editions no longer mix those editions in one answer. Search another public entrypoint with `--pkg package/subpath`. Declaration aliases and deprecation suggestions stay inside that import graph; mirrored declaration files are deduplicated after selection. Index format 14 rebuilds existing caches.
- **UMD exports resolve correctly.** A declaration’s `export as namespace` global name no longer makes its explicit module exports appear unresolved.
- **Strict validation is discoverable.** Questions about rejecting unknown keys or forbidding extra fields now rank strict validation APIs alongside their declarations. Offline CLI and MCP regressions cover Zod 3.25.76, 4.1.5 and 4.6.7, including exact signatures and explicit alternate imports.

## 0.7.2

- **API answers follow public npm imports.** `api` traces the installed package entrypoint through declaration imports and re-exports before selecting a signature. Same-named internal symbols and alternate editions no longer override the requested public API. Select another public import explicitly with `--pkg package/subpath` (or the MCP `package` argument). Answers include the import, declaration entrypoint and export conditions; unavailable, ambiguous and unresolved exports are reported without an exact signature.
- **Fresh local declarations.** Index format 13 retains declaration provenance and the public export graph separately from the unchanged, deduplicated docs-ranking corpus. Content changes to installed npm declarations, docs or package metadata invalidate both disk and live-process caches, even at the same package version. Offline queries stay local and free, with the same three MCP tools.

## 0.7.1

- **Global CLI options work in either order.** `lockdocs --json resolve`,
  `lockdocs --offline tiny-schema "reject unknown keys"`, and queries with
  `-C` / `--root` before the command now run as CLI queries instead of waiting
  for an MCP initialize request. Command-first queries, explicit `mcp`,
  flags-only MCP launches, and the no-argument non-interactive server remain
  supported. `--offline` still blocks model, package and upstream-doc downloads.

## 0.7.0

- **Live Pro checkout and issuer key.** `lockdocs licence buy --pack 1` now starts the one-seat device checkout at `https://buy.sylphx.com`, and the Pro page links to the same pack. The binary verifies licences against the pinned production Ed25519 public key. This release ships the issuer and checkout changes that landed after 0.6.0. The pack is required by checkout and is now explicit in the instructions and CLI help.

- **lockdocs Pro: private sources.** With a licence, `resolve`, `docs`, `api` and `lockdocs fetch` read packages and upstream docs from the private registries and git hosts you already use, with your own credentials: npm (`.npmrc` scoped registries and tokens, `package-lock.json` resolved URLs), PyPI (uv and pip indexes, `UV_INDEX_*`, credentials in the URL or `~/.netrc`, `uv.lock` registries), Cargo (alternate sparse registries, `credentials.toml`, `CARGO_REGISTRIES_<NAME>_TOKEN`, `Cargo.lock` sources), Go (`GOPROXY`, `GOPRIVATE`, `~/.netrc`, direct git for private modules) and docs at a tag from GitHub, GitHub Enterprise, GitLab, Bitbucket or any https git host (token variables or `git credential fill`). A credential is sent only to the exact scheme, host and port it is configured for: redirects are followed hop by hop and re-checked, and secrets are redacted from every message. Without a licence a request that needs a private source returns the normal `pro_required` answer (CLI exit 3) and sends nothing. New `lockdocs-core::private` module; no new MCP tool and no new config format. Cargo git-index registries and Go modules whose git host nests more than owner/name are not read.
- **A fetched package is cached per resolved source.** A package pinned to a private registry no longer shares a cache directory with the public one of the same `name@version`, so two registries publishing the same version cannot return whichever copy was fetched first; and a public registry that a lockfile recorded wins over a configured private index of the same name, for npm, PyPI and Cargo alike. A PyPI artifact is unpacked by its advertised filename, not its URL, so a wheel served from a signed (`?query=`) or opaque download URL is read as a wheel.
- **First use finds the docs sites too.** The automatic first-use fetch (`docs`/`api` before any `lockdocs fetch`) skipped the separate docs-site repositories, so React 19, Express, tokio and Tailwind answers came from package files only. It now reads them as well: the site archive within the same 64 MB cap, else one REST tree request plus raw files (tailwindcss.com is 190 MB and prisma/docs over 800 MB as archives, but a few hundred files). The REST call follows a redirect to the same API host once, which a renamed repository such as prisma/docs answers. A docs-site failure keeps the package docs and says what was skipped in the manifest note; `lockdocs fetch` retries it. On the benchmark's first-use run (empty isolated cache, no credentials, 97 of 105 questions installable locally) 76 become 88 correct and held-out 13/16 becomes 14/16; the first-use floor in `bench/run.py` is 88/105. `upstream::FORMAT` is 6.
- **Free upgrade preview.** Without a Pro licence, `lockdocs upgrade <pkg> <ver>` (and `docs --upgrade-to`, and the `docs` tool's `upgrade_to`) now answers with a short local preview instead of only "Pro required": how many of the APIs your project calls were removed, renamed, re-signed or deprecated, across how many call sites, plus one sample, then the Pro price and link. The full list stays Pro. The MCP answer still carries `structuredContent.pro_required`, the CLI still exits 3, and the preview reads the same installed, cached or opted-in files as the report (no new downloads).

## 0.6.0

- **Ready for crates.io.** The two crates, `lockdocs-core` and `lockdocs`, carry full package metadata, a small `include` list, and a versioned path dependency, so `cargo publish --dry-run --locked` passes in dependency order. `cargo binstall lockdocs` downloads the matching GitHub release binary. The release workflow publishes them through crates.io trusted publishing (no token) once an owner sets `CRATES_IO_PUBLISH_ENABLED` and the trusted-publisher records exist.
- **Hybrid search is no longer worse than keyword search.** The fusion is now keyword-first: on package files weighted reciprocal rank (90% keyword ranking with all docs boosts, 10% embedding ranking) replaces the min-max score mix that let the embedding outvote exact API-name matches; when upstream docs are indexed the normalized score mix is kept (rank-only fusion buried pages like tokio's select.md, 91 vs 96 of 105 fetched). The embedding is skipped when one entry leads by at least 2x. On the 105-question benchmark (package files, no upstream) hybrid goes from 60 to 64 of 105 against 59 for keyword-only, with the held-out set at 8/18 (was 6/18, keyword 8/18).
- **Hybrid search is as light as keyword search.** A query reads only its own tokens' rows from the model file (positioned reads) instead of loading the 32 MB weight table: median CLI peak RSS 48 MB to 18 MB, median latency 42 ms to 18 ms (keyword-only 12 ms). The full model loads only when an index is built.
- **CI floor.** The benchmark job fails when hybrid scores below keyword-only on the same docs (package-only or prefetched); the package-only hybrid floor rises from 60 to 62.
- **lockdocs Pro: the upgrade report.** `lockdocs upgrade <pkg> <ver>` (also `docs --pkg <pkg> --upgrade-to <ver>` and the `docs` tool's `upgrade_to` argument) lists the APIs your project calls that were removed, renamed, re-signed or deprecated between the pinned version and the target, with call sites and migration-guide sections. It is the paid plan, Pro, US$120 per seat per year, unlocked by an offline-verified licence from the mcp-kit `licence` capability 0.5.0: `lockdocs licence status` and `lockdocs licence activate <token>`, or `LOCKDOCS_LICENCE_TOKEN` in CI. Without a licence the CLI exits 3 and an MCP call returns a normal result with `pro_required`; a licence in its last 30 days adds a renewal line to the report. The issuer key in `crates/lockdocs/src/pro.rs` is a placeholder until it is issued, so no token verifies yet. Everything else stays free under MIT.

## 0.5.0

- **First-use fetch no longer depends on GitHub's REST API quota.** Upstream docs are found with `git ls-remote`-style tag lookups and read from one streamed `codeload.github.com` tarball per repository, filtered to docs paths, instead of the REST tree and per-file requests (60 per hour per IP anonymously; 2 of 10 benchmark projects failed in our clean-quota run, up to 6 of 10 behind a shared IP). Cold-cache, no token: 10/10 on the 10-question version set, no 403, 1-5 GitHub connections per project instead of 2-28. `upstream::FORMAT` is 5. A missing tag error lists the tag names tried. An archive over 150 MB compressed for explicit fetch, or 64 MB for the automatic first-use fetch (or a codeload failure, or too little of the automatic 45 s budget left), falls back to the per-file REST path for that repository only, and the manifest records `via: codeload` or `rest`. Measured (cold cache, no token, 1 s pacing between GitHub connections, same 10-question set): before 8/10 correct, 2 projects hit 403, 152 GitHub connections (34 REST, 118 raw), 145 s total fetch time, 1.8 MB down; after 10/10, 0 403s, 31 connections (17 codeload, none REST or raw), 27 s, 56 MB down. Per package, next 14.2.35 and 15.1.0 download a 42-46 MB tarball in 2.7-5 s and TypeScript 5.6.3 a 32 MB one in 8 s, each over 2 connections, all through codeload. Explicit docs-site fetches also download whole-repository tarballs. `GITHUB_TOKEN`/`GH_TOKEN` stays on api.github.com for explicit fetch only, as in 0.4.0; git, codeload and raw requests carry no credential, so a private repository fails with "private repository: not supported". Caches of format 4 stay usable by automatic and offline queries (an explicit fetch still refreshes them). Trade-off: bytes go up (the tarball holds the whole repository) while connections and quota use go down.

## 0.4.0

- **Useful docs on first use.** `docs` and `api` now automatically add public upstream docs for the requested release, anonymously. The existing fetcher resolves exact `refs/tags/` refs, rejects same-named branches, and peels annotated tags to an immutable commit before downloading bounded docs. Missing registry packages and major-version website docs remain explicit opt-in.
- **Clear network controls.** `--no-fetch` or `LOCKDOCS_FETCH=0` disables query package/docs downloads; `--offline` or `LOCKDOCS_OFFLINE=1` prevents all downloads, including the embedding model. MCP `offline: true` restricts a call to installed/cached package and upstream files. Automatic upstream requests never use ambient GitHub credentials.
- **Honest provenance and failures.** Structured answers include the source, requested version and upstream manifest; ordinary broad text answers retain a budgeted source/fallback summary. Fetch reports preserve their original flat fields alongside richer provenance. Installed-version drift is rejected instead of substituted, and git dependencies use checkout files rather than registry releases or guessed tags.
- **Safe cache enrichment and retry.** Explicit fetching upgrades release-only caches with docs-site enrichment. Later default/offline queries preserve opted-in site docs and provenance. Transient registry lookup or file-download failures do not become permanent empty-doc results or overwrite a compatible complete cache; failures are disclosed and explicit enrichment remains retryable. Legacy format-3 caches are revalidated online and disclosed when read offline.
- **Shared runtime.** Embeddings, identifier tokenization and supported cache-root resolution now use mcp-kit 0.3, alongside the shared MCP server, setup and npm launcher.
- **One-click editor setup.** README and docs offer Cursor and VS Code install links; desktop bundles prompt for the project folder used to resolve the lockfile.
- **Measured defaults.** The benchmark separately measures real first-use behavior from an empty isolated cache without credentials: 70/105. Explicit prefetch remains 96/105 and package-only hybrid 60/105; the prefetch score is not presented as the default score.
- The CLI prints one GitHub star line to stderr after the fifth successful interactive run, once ever (counter in the cache directory). It is silent for the MCP server, with `--json`, in CI, and when stderr is not a terminal; `LOCKDOCS_NO_STAR_HINT=1` turns it off.

## 0.3.0

- **Docs sites follow your major.** For packages whose docs live in a separate website repository, `lockdocs fetch` takes the docs for the pinned major: the default branch when your major is the latest, a `vN` / `N.x` branch when the site keeps one (Tailwind CSS v3, Prisma v6), or the last commit before the next major was released. Pages about a later major are skipped. React keeps the latest-only rule (react.dev documents APIs before they ship). tokio's website (tutorial and topics) is added, and docs sites now work for crates and PyPI packages too.
- **More of the docs are read.** Django's docs (reStructuredText in `.txt` files) were downloaded but not indexed; they are now. Docs pages written as React components (Tailwind's installation guides) are indexed. HTML headings in MDX split sections, and `export const title` names the page.
- **Ranking.** A second BM25 over just the heading (or name) and first sentence keeps a long body from burying what an entry says it is. Question words that name a documented top-level API of the package ("run code *after* the response" in Next.js, which exports `after`) count as identifiers. Generic headings (Parameters, Returns, Examples) take their topic from the heading above; MDX heading ids (`{/*usage*/}`) are dropped; capitalized words in headings stay whole (TypeScript no longer matches "type"). Upgrade guides to an older major than yours and pages titled "(Deprecated)" rank lower unless the question is about changes. Code-only sections are embedded with their code, not their title alone. The stemmer pairs -ation/-ate and -ability/-able, and the synonym table adds parameter/param, JavaScript/JS, TypeScript/TS and database/DB.
- **Answers.** The top result quotes the first paragraph of its page and parent section, with the short list or code block that follows, when they add something (React's "In React 19, forwardRef is no longer necessary" at the top of the page; the `@custom-variant` setup a Tailwind subsection builds on).
- **Fetch.** GitHub API redirects (renamed repositories) keep the token, docs-site errors appear in the fetch note, and `lockdocs fetch` refreshes copies made by older versions.
- **Benchmark:** 105 questions (was 70). 17 questions written as held-out were used to diagnose misses after their first run and joined the main set; 18 new held-out questions, not used for tuning, have their own column. Context7 answers are reused only when the question and its grading are unchanged, and a Context7 library that answers HTTP 404 falls back to the next search result. The pydantic 1 graders reject the v2 idiom `model_config = ConfigDict` instead of `ConfigDict`, which pydantic 1.10 also ships. `bench.yml` takes a `variants` input for weight sweeps.

## 0.2.1

- **MCP server** now runs on [mcp-kit](https://github.com/SylphxAI/mcp-kit), which uses rmcp, the official Rust MCP SDK, instead of lockdocs' own JSON-RPC loop. Tools and answers are unchanged. The server now also handles protocol negotiation across every spec version, cancellation, progress and pagination.
- **Shared parts:** `setup`, the npm launcher and the release workflow now come from mcp-kit, shared with the other Sylphx MCP servers.

## 0.2.0

- **Hybrid retrieval.** BM25 is fused with dense similarity from a small local embedding model (model2vec `potion-retrieval-32M`, distilled from bge-base-en-v1.5, MIT). It is downloaded once (129 MB, SHA-256 verified, stored int8-quantized at 32 MB) on first use; `LOCKDOCS_EMBED=0` or `--offline` keeps lockdocs keyword-only, and any failure falls back to BM25.
- **API redirects.** Deprecation notes ("use `model_validate` instead", "Consider `z.strictObject`") lift the API they point to; doc-comment summaries weigh like headings; name matches count only for words that are rare in the package.
- **Upstream docs at the exact tag.** `lockdocs fetch` downloads, once, the docs folders of each dependency's GitHub repository at the git tag of the pinned version (repository from the package metadata; MDX front matter and includes handled; docs example files inlined), plus missing packages and the embedding model. With `--fetch` / `LOCKDOCS_FETCH=1` / `setup --fetch` this happens automatically on first query. Answers from packages that ship few docs suggest it.
- **Yarn Plug'n'Play** zip caches (project `.yarn/cache` and the global Berry cache) and **Cargo git dependencies** (`~/.cargo/git/checkouts`).
- Default answer budget 1,200 tokens (was 2,000), with a relevance floor that stops at weak matches.
- Benchmark: 70 questions over 14 libraries (added Tailwind, ESLint, Prisma, React, Vite, Express, SQLAlchemy, Django, FastAPI, Next.js 16), three lockdocs configurations against Context7.

## 0.1.0

First release.

- Exact versions from `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml` (v5-v9), `yarn.lock` (v1, Berry), `bun.lock`, `Cargo.lock`, `uv.lock`, `poetry.lock`, `pdm.lock`, `Pipfile.lock`, `requirements*.txt` and `go.mod`, with fallbacks to `node_modules` and the virtualenv.
- Docs from installed packages: READMEs, changelogs, docs folders, and API reference from `.d.ts` + JSDoc (and `@types/*`), Python docstrings and stubs, rustdoc (including items inside `cfg_*!` macros) and Go doc comments.
- BM25 with an identifier-aware tokenizer, stemming and programming synonyms; token-budgeted answers cited `package@version path:line`; per-version on-disk index cache.
- MCP tools `resolve`, `docs`, `api`; CLI parity (`lockdocs <package> "<question>"`); `lockdocs setup` for Claude Code, Codex, Cursor, VS Code, Claude Desktop, Windsurf and Gemini CLI.
- Opt-in `--fetch` of exact versions from npm, PyPI, crates.io and the Go proxy.
- Benchmark of 36 version-sensitive questions against real installs, with Context7 for comparison.
