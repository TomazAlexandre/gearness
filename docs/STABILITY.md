# Stability and versioning

From 1.0.0, `gearness` follows [semantic versioning](https://semver.org). Within a major version:

## What is stable

| Surface | Promise |
| --- | --- |
| **Commands and documented flags** | Names and meanings do not change. New commands and flags may be added in minor releases. |
| **Exit codes** | `0` success. `1` a gate or check failed (for example `doctor --ci` below the minimum score, an eval pass rate below the minimum, an out-of-date badge, or a path the guard would refuse in `guard check`). `2` usage, configuration or unexpected error. The agent hook `guard --host` is the one exception: whatever it is sent, it exits `0` and answers on stdout, so a fault in `gearness` can never block an agent (a missing or unknown `--host` is a usage error, exit `2`). |
| **`harness.yaml`** | `version: 1` keeps working. Fields are not removed and do not change meaning; new fields are optional. |
| **Programmatic API** | The exports listed in `scripts/api-surface.json` and their types. CI compares the published package against that file, so a removed export cannot ship by accident. |
| **Agent hook output** | What `gearness guard` prints for each host follows that host's documented hook contract. It changes only if the host changes it. |

## What is not covered

- The wording and layout of human-readable output. Use `--json` where you need to parse results.
- **Experimental features**, which are labeled as such in the README: the Cursor and Codex hooks until they are validated in the real agents, and the opt-in `guard --shell`, which is heuristic by nature.
- Adding a new rule or a new check. New findings can lower a score; rule ids themselves are not renamed or removed within a major version.

## Node.js support

`gearness` supports the Node.js versions that are in upstream LTS support when a release is made. Dropping a version that has reached end of life is announced in the changelog and happens in a minor release.

## Deprecation

Anything slated for removal is marked as deprecated in the changelog (and, for commands and flags, with a warning) for at least one minor release before it is removed in the next major.

## Agent hook validation

| Host | Status | How it is checked |
| --- | --- | --- |
| Claude Code | **Verified in the real agent.** Headless run (`claude -p`, Claude Code 2.1.325, Windows, model haiku): a Write to a protected file, a Bash redirection into a protected folder and `sed -i` on a protected file are refused; a write to an unprotected file goes through. The end-of-turn check (`Stop` hook, a protected file written by a script) is a scenario of the same script, not yet confirmed in a real run. | `npm run e2e:claude` (manual: it needs an API key or a Claude login) |
| Cursor | Experimental | Payload-level tests only. Not yet confirmed inside Cursor. Reports welcome: open an "Agent hook report" issue. |
| Codex | Experimental | Payload-level tests only. A project hook runs only after the project is trusted and the hook is reviewed in `/hooks`. Reports welcome: open an "Agent hook report" issue. |

Run `npm run e2e:claude` before a release that changes `guard` or `install`.
