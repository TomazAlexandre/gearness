# Stability and versioning

> Draft policy for 1.0. Edit anything here that you do not want to promise before releasing 1.0.0.

From 1.0.0, `gearness` follows [semantic versioning](https://semver.org). Within a major version:

## What is stable

| Surface | Promise |
| --- | --- |
| **Commands and documented flags** | Names and meanings do not change. New commands and flags may be added in minor releases. |
| **Exit codes** | `0` success, `1` findings (for example a failed check or a protected path), `2` usage or configuration error. |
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
