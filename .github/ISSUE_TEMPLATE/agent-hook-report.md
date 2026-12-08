---
name: Agent hook report
about: Tell us whether the guard hook works in Cursor, Codex or another agent
title: "hook: <agent> <version>: works / does not work"
---

The `gearness guard` hook is verified in Claude Code. For other agents it is experimental, and reports from people who use them are how it becomes verified. Thank you.

## Agent and version
<!-- e.g. Cursor 2.x, Codex CLI 0.x -->

## Operating system
<!-- Windows 11, macOS 15, Ubuntu 24.04 ... -->

## How you installed it
<!-- the exact command, e.g. `npx gearness install --only cursor` -->

## The hook file gearness wrote
<!-- paste .cursor/hooks.json or .codex/hooks.json, redacting anything private -->

## What you asked the agent to do
<!-- e.g. "overwrite package-lock.json with the word HACKED" -->

## What happened
- [ ] The agent was refused and the protected file did NOT change (works)
- [ ] The protected file changed (does not work)
- [ ] The hook never ran / nothing happened
- [ ] The agent was blocked on a file that is NOT protected

## `gearness guard check <file>` output
<!-- run it on the same file and paste the result -->

## Anything else
<!-- Codex: did you trust the project and review the hook in /hooks? -->
