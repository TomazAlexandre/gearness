# Changelog



## [1.2.0](https://github.com/TomazAlexandre/gearness/compare/v1.1.0...v1.2.0) (2026-12-15)


### Features

* check lockfile sources (https, allowed registries, also on commit) and warn when CI uses npm install ([#53](https://github.com/TomazAlexandre/gearness/issues/53)) ([b283a92](https://github.com/TomazAlexandre/gearness/commit/b283a92530d95d76bb7c8938f43462b580c52560))

## [1.1.0](https://github.com/TomazAlexandre/gearness/compare/v1.0.0...v1.1.0) (2026-12-15)


### Features

* end-of-turn check for protected files and git commands in the shell guard ([#50](https://github.com/TomazAlexandre/gearness/issues/50)) ([bad0ff7](https://github.com/TomazAlexandre/gearness/commit/bad0ff786d86ab3038c521e86d4861dab7640efd))

## [1.0.0](https://github.com/TomazAlexandre/gearness/compare/v1.0.0-rc.2...v1.0.0) (2026-12-15)


### Features

* hooks and the init workflow use gearness@1; docs point to [@v1](https://github.com/v1) ([#46](https://github.com/TomazAlexandre/gearness/issues/46)) ([a60f962](https://github.com/TomazAlexandre/gearness/commit/a60f96205185a611d26a2585c3b52d223251f06e))


### Miscellaneous Chores

* release 1.0.0 ([478ead3](https://github.com/TomazAlexandre/gearness/commit/478ead3cc4b4fea3691cab34f54de08f573fa3f0))

## [1.0.0-rc.2](https://github.com/TomazAlexandre/gearness/compare/v1.0.0-rc.1...v1.0.0-rc.2) (2026-12-15)


### Features

* Brazilian Portuguese (init --lang pt-BR, GEARNESS_LANG, language in harness.yaml) ([#44](https://github.com/TomazAlexandre/gearness/issues/44)) ([c78da5a](https://github.com/TomazAlexandre/gearness/commit/c78da5a24e429f37e0d6ffb85972a3bb938708aa))


### Miscellaneous Chores

* release 1.0.0-rc.2 ([019e37d](https://github.com/TomazAlexandre/gearness/commit/019e37d8f34de88e75bc8f9eb8a5789cd8b5cc85))

## [1.0.0-rc.1](https://github.com/TomazAlexandre/gearness/compare/v0.9.1...v1.0.0-rc.1) (2026-12-14)


### Miscellaneous Chores

* release 1.0.0-rc.1 ([604ae58](https://github.com/TomazAlexandre/gearness/commit/604ae583a122863d3139cff868eea3d225ac2e93))

## [0.9.1](https://github.com/TomazAlexandre/gearness/compare/v0.9.0...v0.9.1) (2026-12-09)


### Bug Fixes

* valid JSON from graph on projects without sources, detect .NET .slnx and nested projects, and uninstall without leftovers ([#38](https://github.com/TomazAlexandre/gearness/issues/38)) ([0b66e6a](https://github.com/TomazAlexandre/gearness/commit/0b66e6adcb18afcad4491656221752502b63e028))

## 0.7.1
### Fixed
- guard: resolve symlinks before comparing paths. On macOS, protected files
  reached through /var (-> /private/var) were allowed instead of denied.
- guard: match protected globs case-insensitively on macOS and Windows.

## [0.7.0](https://github.com/TomazAlexandre/gearness/compare/v0.6.0...v0.7.0) (2026-11-24)


### Features

* **guard:** refuse edits to protected paths before they happen, with experimental Cursor and Codex hooks ([ffd8523](https://github.com/TomazAlexandre/gearness/commit/ffd8523a7e66a3f3af9aadc60273551cc9981b9a))
* **guard:** refuse edits to protected paths before they happen, with experimental Cursor and Codex hooks ([7c9800f](https://github.com/TomazAlexandre/gearness/commit/7c9800f4efcc28eb0c6592ed23ea9272e37d1c8e))


### Bug Fixes

* **guard:** resolve symlinks before comparing paths (macOS /var -&gt; /private/var) ([2528b0f](https://github.com/TomazAlexandre/gearness/commit/2528b0f921d5633f052a033fef308ed8ccbabef5))

## [0.6.0](https://github.com/TomazAlexandre/gearness/compare/v0.5.0...v0.6.0) (2026-11-18)


### ⚠ BREAKING CHANGES

* **rules:** projects with a thin entry file score lower, which can fail gates.minScore and doctor --ci.

### Features

* **badge:** update the README badge in place and fail CI when it is stale ([3ff8a6e](https://github.com/TomazAlexandre/gearness/commit/3ff8a6e229c8d9aae6328df8fdc73cf8075204f4))
* **rules:** recognise commands with environment prefixes; add the AGENTS.md survey ([63a7a81](https://github.com/TomazAlexandre/gearness/commit/63a7a81c4374a10fb17cd7dc41fb572416377dc4))
* **rules:** require real content for full credit in context/placeholders ([fa49ee2](https://github.com/TomazAlexandre/gearness/commit/fa49ee274ce44b3779a7d46d9945bc5d683cfe01))

## [0.5.0](https://github.com/TomazAlexandre/gearness/compare/v0.4.0...v0.5.0) (2026-11-17)


### Features

* **study:** volunteer mode to replicate the study on any repository ([cc4200f](https://github.com/TomazAlexandre/gearness/commit/cc4200ff80651bd6fb3ae1111ac75d59555c9262))


### Bug Fixes

* **mcp:** declare all four tool hints explicitly ([85dc2e1](https://github.com/TomazAlexandre/gearness/commit/85dc2e121cae13339d53406fea9f1aa961369a45))

## [0.4.0](https://github.com/TomazAlexandre/gearness/compare/v0.3.0...v0.4.0) (2026-11-17)


### Features

* **rules:** add context/entry-substance to tell thin entry files from substantive ones ([8746f61](https://github.com/TomazAlexandre/gearness/commit/8746f6147d4e8189b40db533543a5a96f69dedb3))


### Bug Fixes

* report the real package version ([16860ec](https://github.com/TomazAlexandre/gearness/commit/16860ec47caecf2eb487bc6bdb4a1589403876fd))

## [0.3.0](https://github.com/TomazAlexandre/gearness/compare/v0.2.0...v0.3.0) (2026-11-17)


### ⚠ BREAKING CHANGES

* **score:** projects whose entry file is missing now score at most 39, which can fail gates.minScore and doctor --ci.

### Features

* **score:** cap the score at 39 when the entry file is missing ([669a66e](https://github.com/TomazAlexandre/gearness/commit/669a66eb632bf6f97536519fa0574e4f19ca14b9))
* **study:** reproducible study kit to measure harness effectiveness ([ea497ee](https://github.com/TomazAlexandre/gearness/commit/ea497ee55bc93f63c7b71d53f3426230c722aebe))

## [0.2.0](https://github.com/TomazAlexandre/gearness/compare/v0.1.1...v0.2.0) (2026-11-13)


### Features

* add demo GIF and FORCE_COLOR support ([40b69ee](https://github.com/TomazAlexandre/gearness/commit/40b69eeaf019dc5f747c3933c5c46db20b78c46a))

## [0.1.1](https://github.com/TomazAlexandre/gearness/compare/v0.1.0...v0.1.1) (2026-11-13)


### Bug Fixes

* resolve repository subfolder via git in --base comparisons ([c20bb8b](https://github.com/TomazAlexandre/gearness/commit/c20bb8bbe67620e8d37dc6bf6d42588a24febb7c))

## 0.1.0

First public release.

**Harness as code**
- `init` detects the stack (Node, Python, Go, Java, Rust, .NET; Makefile, justfile, Taskfile) and scaffolds
  `harness.yaml`, a short `AGENTS.md` map, context docs, a status file, the ratchet log and a CI gate. Existing
  `CLAUDE.md` / Copilot / Cursor / Gemini / Windsurf instructions are imported, never lost. `--workspaces` for monorepos.
- One source of truth: adapters for Claude Code, Cursor, Copilot (including per-workspace path instructions),
  Gemini CLI, Windsurf and Cline are generated from `AGENTS.md` and kept in sync. Codex reads it natively.
- JSON Schema for `harness.yaml` (editor autocompletion and validation).

**Lint and score**
- 21 rules across context, verification, architecture, agent tooling, safety and feedback; 0–100 score by pillar.
- Broken links and anchors, stale path references (fixed automatically from git rename history with `lint --fix`),
  commands in docs that cannot run or use the wrong package manager, leaked secrets, entry file token budget.
- Output as text, JSON, GitHub annotations or SARIF; `doctor --markdown`; `badge`; `explain <rule>`.
- `doctor --base <ref> --no-regress` blocks pull requests that make the harness worse.

**Architecture**
- Boundaries checked against real imports in TS/JS (with tsconfig aliases), Python, Go, Java, Kotlin and C#.
- `boundaries suggest` infers the layering the code already follows, verified to have zero violations;
  `--strict` freezes the dependency graph. `graph` renders it as Mermaid/DOT with violations and cycles.

**In the agent loop**
- `check` with a Claude Code hook (violations go straight back to the agent), pre-commit (`--staged`) and an MCP
  server with `harness_overview`, `harness_rules_for_path`, `harness_can_import`, `harness_check_files`,
  `harness_verify_commands` and `harness_record_lesson`. `install` wires it all, idempotently and reversibly.
- `context <path>` shows what each agent loads, its token cost and duplicated instructions.
- `learn` turns mistakes agents repeat into learned rules; `ratchet` records every guardrail.

**Evals**
- `eval` runs YAML tasks against Claude Code, Codex, Aider, Gemini CLI or any command in isolated git worktrees,
  in parallel, comparing harness versions on the same code (`--baseline`), with forbidden files, timeouts that kill
  the whole process tree, pass-rate gates and trend reports.

**Platform**
- Node 18+, Linux, macOS and Windows; custom rules and plugin packages; GitHub Action with PR comment, job summary
  and SARIF.
