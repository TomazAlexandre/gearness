import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { HarnessConfig } from "./config.js";
import { protectedMatch } from "./guard.js";

/**
 * End-of-turn check for `protected` paths. The pre-edit guard judges what a tool call SAYS it will write; a script
 * (`node -e`, `python -c`, a build step) can write a protected file without saying so. This check looks at what
 * actually changed, through git, so it catches every way of writing:
 *
 *   turn start (Claude Code UserPromptSubmit, or the first guarded tool call of the session): remember which protected
 *     files git already shows as changed, with a hash of each;
 *   turn end (Claude Code Stop): any protected file whose content differs from that snapshot changed during the turn.
 *
 * A lockfile that changed together with its manifest (`npm install x` rewrites package-lock.json AND package.json) is
 * legitimate and never reported. Files git ignores (build output) and repositories without git are out of scope.
 */

/** Lockfiles a package manager rewrites, and the manifest whose change makes that legitimate. */
export const LOCKFILES: Record<string, string[]> = {
  "package-lock.json": ["package.json"],
  "npm-shrinkwrap.json": ["package.json"],
  "yarn.lock": ["package.json"],
  "pnpm-lock.yaml": ["package.json", "pnpm-workspace.yaml"],
  "bun.lock": ["package.json"],
  "bun.lockb": ["package.json"],
  "poetry.lock": ["pyproject.toml"],
  "uv.lock": ["pyproject.toml"],
  "Pipfile.lock": ["Pipfile"],
  "Cargo.lock": ["Cargo.toml"],
  "go.sum": ["go.mod"],
  "composer.lock": ["composer.json"],
  "Gemfile.lock": ["Gemfile"],
};

/** A lockfile changed together with its manifest (in the same folder) in `changed`. */
export function lockfileWithManifest(rel: string, changed: Set<string>): boolean {
  const manifests = LOCKFILES[path.posix.basename(rel)];
  if (!manifests) return false;
  const dir = path.posix.dirname(rel);
  return manifests.some((m) => changed.has(dir === "." ? m : `${dir}/${m}`));
}

/** Files git shows as changed (modified, added, deleted, renamed, untracked and not ignored), relative to `root`. null: no git. */
export function gitChangedFiles(root: string): string[] | null {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    const out = execFileSync("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all"], { cwd: root, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }).toString();
    const entries = out.split("\0");
    const files: string[] = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i] ?? "";
      if (e.length < 4) continue;
      files.push(e.slice(3));
      if (e[0] === "R" || e[0] === "C") i++; // the next entry is the original path of a rename or copy
    }
    const realRoot = fs.realpathSync.native(root);
    return files
      .map((f) => path.relative(realRoot, path.join(fs.realpathSync.native(top), f)).split(path.sep).join("/"))
      .filter((f) => f && !f.startsWith("../") && f !== ".." && !path.isAbsolute(f));
  } catch {
    return null;
  }
}

const hashOf = (abs: string): string => {
  try {
    return createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
  } catch {
    return "missing";
  }
};

/** Protected files git shows as changed, with a hash of their current content. */
export function protectedState(root: string, config: HarnessConfig, changed: string[]): Record<string, string> {
  const state: Record<string, string> = {};
  for (const rel of changed) if (protectedMatch(config, rel)) state[rel] = hashOf(path.join(root, rel));
  return state;
}

const STATE_DIR = path.join(os.tmpdir(), "gearness-turns");
const stateFile = (root: string, session: string) =>
  path.join(STATE_DIR, `${createHash("sha256").update(`${path.resolve(root)}\0${session}`).digest("hex").slice(0, 32)}.json`);

/** Turn start: remembers the protected files that are already changed. `onlyIfMissing`: keep an existing snapshot. */
export function startTurn(root: string, config: HarnessConfig, session: string, onlyIfMissing = false): void {
  if (!config.protected.length) return;
  const file = stateFile(root, session);
  if (onlyIfMissing && fs.existsSync(file)) return;
  const changed = gitChangedFiles(root);
  if (changed === null) return;
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(protectedState(root, config, changed)));
    // Old snapshots of finished sessions: best effort, a week is plenty.
    const week = Date.now() - 7 * 86_400_000;
    for (const f of fs.readdirSync(STATE_DIR)) {
      const p = path.join(STATE_DIR, f);
      if (fs.statSync(p).mtimeMs < week) fs.rmSync(p, { force: true });
    }
  } catch {
    /* a snapshot problem must never stop an agent */
  }
}

/** Turn end: protected files that changed since the snapshot. No snapshot (or no git) → nothing can be attributed. */
export function endTurn(root: string, config: HarnessConfig, session: string): { file: string; glob: string }[] {
  if (!config.protected.length) return [];
  let before: Record<string, string>;
  try {
    before = JSON.parse(fs.readFileSync(stateFile(root, session), "utf8"));
  } catch {
    return [];
  }
  const changed = gitChangedFiles(root);
  if (changed === null) return [];
  const all = new Set(changed);
  const now = protectedState(root, config, changed);
  return Object.entries(now)
    .filter(([rel, hash]) => before[rel] !== hash && !lockfileWithManifest(rel, all))
    .map(([rel]) => ({ file: rel, glob: protectedMatch(config, rel)! }));
}
