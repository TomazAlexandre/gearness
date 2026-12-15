import fs from "node:fs";
import path from "node:path";
import { loadConfig, type HarnessConfig } from "./config.js";
import { languageFor, msgIn } from "./i18n.js";
import { shellWrites } from "./shell-guard.js";
import { endTurn, startTurn } from "./turn-guard.js";
import { matchesGlob } from "./util.js";

/**
 * `gearness guard`: runs BEFORE an agent edits a file and refuses edits to paths the harness protects (generated code,
 * lockfiles, vendored code). It works on the path only: what an edit would contain differs between agents, a path does not.
 *
 * Hosts and what they accept (checked against each vendor's hook documentation):
 *   claude  PreToolUse, deny = JSON `hookSpecificOutput.permissionDecision: "deny"`; allow = no output
 *   cursor  preToolUse, deny = JSON `{permission: "deny", ...}`; allow = `{permission: "allow"}`
 *   codex   PreToolUse, same shape as Claude; Codex REJECTS an explicit "allow", so allow = no output
 *
 * Safety rule: this must never block an agent because of a gearness problem. Any error, malformed input or missing
 * configuration answers "allow", and the output is always valid for the host (an invalid JSON answer from a Cursor
 * preToolUse hook blocks every tool call).
 */
export const GUARD_HOSTS = ["claude", "cursor", "codex"] as const;
export type GuardHost = (typeof GUARD_HOSTS)[number];

/** Tools that change files. Reads and shell commands are never refused here. Codex reports every edit as apply_patch. */
const EDIT_TOOLS = /^(edit|multiedit|write|notebookedit|apply_patch|strreplace|str_replace|delete|edit_file)$/i;
const PATH_KEYS = new Set(["file_path", "filePath", "path", "target_file", "targetFile", "notebook_path"]);
/** Tools that run shell commands. Judged only when the guard runs with `--shell` (opt-in). */
const SHELL_TOOLS = /^(bash|shell|powershell|pwsh|local_shell|run_terminal_cmd|run_command|execute_command)$/i;
const PATCH_HEADERS = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+?)\s*$/gm;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Resolves symlinks so paths compare equal (macOS: /var is a link to /private/var). Works for files that do not exist
 * yet by resolving the deepest existing ancestor and re-appending the rest. Never throws.
 */
export function canonical(p: string): string {
  const abs = path.resolve(p);
  const tail: string[] = [];
  let dir = abs;
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(dir), ...tail);
    } catch {
      const up = path.dirname(dir);
      if (up === dir) return abs;
      tail.unshift(path.basename(dir));
      dir = up;
    }
  }
}

/** Files an edit tool call targets: path fields, and the file headers of an apply_patch patch wherever the host nests it. */
export function editedFiles(payload: unknown): string[] {
  const found = new Set<string>();
  const visit = (v: unknown, depth: number): void => {
    if (depth > 6 || v === null || v === undefined) return;
    if (typeof v === "string") {
      for (const m of v.matchAll(PATCH_HEADERS)) if (m[1]) found.add(m[1]);
    } else if (Array.isArray(v)) {
      for (const x of v) visit(x, depth + 1);
    } else if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (PATH_KEYS.has(k) && typeof x === "string") found.add(x);
        else visit(x, depth + 1);
      }
    }
  };
  if (isObj(payload)) visit(payload.tool_input ?? payload.toolInput, 0);
  return [...found];
}

export interface GuardDecision {
  allow: boolean;
  reason?: string;
  blocked: { file: string; glob: string }[];
}

const ALLOW: GuardDecision = { allow: true, blocked: [] };

export interface GuardOptions {
  /** Also judge shell commands (`sed -i`, `> file`, `rm`...). Opt-in: `gearness guard --shell`. */
  shell?: boolean;
}

/** The command line of a shell tool call. Codex sends an argv array: elements with spaces or quotes are re-quoted. */
function shellCommand(payload: Json): string | undefined {
  const input = payload.tool_input ?? payload.toolInput;
  if (!isObj(input)) return undefined;
  const c = input.command ?? input.cmd;
  if (typeof c === "string") return c;
  if (Array.isArray(c) && c.every((x): x is string => typeof x === "string")) {
    return c.map((x) => (/[\s'"$`\\;&|<>()]/.test(x) ? `'${x.replace(/'/g, `'\\''`)}'` : x)).join(" ");
  }
  return undefined;
}

/** Repo-relative POSIX paths for a file: as given (against `root`) and symlink-resolved (against `realRoot`). Outside the repo → none. */
export function relativeCandidates(root: string, realRoot: string, abs: string): string[] {
  const out = new Set<string>();
  const pairs: [string, string][] = [[root, abs], [realRoot, canonical(abs)]];
  for (const [r, a] of pairs) {
    const rel = path.relative(r, a);
    if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) continue;
    out.add(rel.split(path.sep).join("/"));
  }
  return [...out];
}

/** The first `protected` glob that matches a repo-relative POSIX path. macOS and Windows file systems ignore case, so
 * `Package-Lock.json` is the protected `package-lock.json` there. */
export function protectedMatch(config: HarnessConfig, rel: string): string | undefined {
  const fold = process.platform === "win32" || process.platform === "darwin";
  return config.protected.find((g) => matchesGlob(rel, g) || (fold && matchesGlob(rel.toLowerCase(), g.toLowerCase())));
}

export type PathVerdict =
  | { status: "protected"; file: string; glob: string }
  | { status: "allowed"; file: string }
  | { status: "outside" };

/** The single source of truth for "may an agent edit this path?": used by the hook and by `gearness guard check`.
 * The path is judged as given AND with symlinks resolved: either one landing on a protected glob refuses it. */
export function classifyPath(root: string, realRoot: string, config: HarnessConfig, abs: string): PathVerdict {
  const candidates = relativeCandidates(root, realRoot, abs);
  for (const p of candidates) {
    const glob = protectedMatch(config, p);
    if (glob) return { status: "protected", file: p, glob };
  }
  const first = candidates[0];
  return first === undefined ? { status: "outside" } : { status: "allowed", file: first };
}

/** Decides whether a tool call may proceed. Paths outside the repository are never this tool's business. */
export function guardDecision(root: string, config: HarnessConfig, payload: unknown, opts: GuardOptions = {}): GuardDecision {
  if (!isObj(payload) || !config.protected.length) return ALLOW;
  const tool = String(payload.tool_name ?? payload.toolName ?? "");
  const isEdit = EDIT_TOOLS.test(tool);
  const isShell = !isEdit && opts.shell === true && SHELL_TOOLS.test(tool);
  if (!isEdit && !isShell) return ALLOW;
  const roots = payload.workspace_roots;
  const base = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : Array.isArray(roots) && typeof roots[0] === "string" ? roots[0] : root;
  const blocked: GuardDecision["blocked"] = [];
  const realRoot = canonical(root);
  const targets = isShell
    ? shellWrites(shellCommand(payload) ?? "", base)
    : editedFiles(payload).map((f) => (path.isAbsolute(f) ? f : path.resolve(base, f)));
  for (const abs of targets) {
    const v = classifyPath(root, realRoot, config, abs);
    if (v.status === "protected") blocked.push({ file: v.file, glob: v.glob });
  }
  if (!blocked.length) return ALLOW;
  const files = blocked.slice(0, 5).map((b) => b.file);
  const globs = [...new Set(blocked.map((b) => b.glob))].join(", ");
  const many = blocked.length > 1;
  // Only paths and globs, never any content from the edit: Codex can echo a denial's context into the visible transcript.
  // In the harness's language (or the one forced for this run): the agent and the person both read it.
  const lang = languageFor(config);
  const list = `${files.join(", ")}${blocked.length > 5 ? msgIn(lang, " and more") : ""}`;
  const reason = many
    ? msgIn(lang, "gearness: {files} are protected by harness.yaml (protected: {globs}). Do not edit them: change the source it comes from, or ask the user to update `protected` if this really has to change.", { files: list, globs })
    : msgIn(lang, "gearness: {files} is protected by harness.yaml (protected: {globs}). Do not edit it: change the source it comes from, or ask the user to update `protected` if this really has to change.", { files: list, globs });
  return { allow: false, reason, blocked };
}

/** The exact text a host expects on stdout. Empty means "say nothing". */
export function respond(host: GuardHost, d: GuardDecision): string {
  if (host === "cursor") return `${JSON.stringify(d.allow ? { permission: "allow" } : { permission: "deny", user_message: d.reason, agent_message: d.reason })}\n`;
  if (d.allow) return "";
  return `${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: d.reason } })}\n`;
}

/** Nearest folder at or above `start` that holds a harness.yaml. */
export function findRoot(start: string): string | null {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, "harness.yaml"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The text an agent gets when a protected file changed during its turn (end-of-turn check). */
export function turnReason(config: HarnessConfig, changed: { file: string; glob: string }[]): string {
  const lang = languageFor(config);
  const files = `${changed.slice(0, 5).map((c) => c.file).join(", ")}${changed.length > 5 ? msgIn(lang, " and more") : ""}`;
  const globs = [...new Set(changed.map((c) => c.glob))].join(", ");
  return changed.length > 1
    ? msgIn(lang, "gearness: {files} changed during this turn and are protected by harness.yaml (protected: {globs}). Undo those changes (change the source they come from instead), or, if the user asked for them, say so in your answer.", { files, globs })
    : msgIn(lang, "gearness: {files} changed during this turn and is protected by harness.yaml (protected: {globs}). Undo that change (change the source it comes from instead), or, if the user asked for it, say so in your answer.", { files, globs });
}

/**
 * Claude Code turn hooks, on the same `gearness guard --host claude` command: UserPromptSubmit takes the snapshot of
 * protected files, Stop compares. A Stop answer blocks once per turn: when Claude is already continuing because of a
 * stop hook (`stop_hook_active`), it is let go, so a change the agent cannot or should not undo never loops.
 */
function turnHook(host: GuardHost, payload: Json, root: string, config: HarnessConfig): string | undefined {
  const event = String(payload.hook_event_name ?? payload.hookEventName ?? "");
  const session = typeof payload.session_id === "string" && payload.session_id ? payload.session_id : "default";
  if (event === "UserPromptSubmit") {
    startTurn(root, config, session);
    return "";
  }
  if (event === "Stop") {
    if (host !== "claude" || payload.stop_hook_active === true) return "";
    const changed = endTurn(root, config, session);
    return changed.length ? `${JSON.stringify({ decision: "block", reason: turnReason(config, changed) })}\n` : "";
  }
  // Any other hook (a guarded tool call): make sure the turn has a snapshot, even where UserPromptSubmit never ran.
  startTurn(root, config, session, true);
  return undefined;
}

/** Reads a hook payload and returns what to print. Never throws. */
export function runGuard(host: GuardHost, input: string, cwd: string, opts: GuardOptions = {}): string {
  try {
    const payload: unknown = input.trim() ? JSON.parse(input) : {};
    const hinted = isObj(payload) ? payload.cwd ?? (Array.isArray(payload.workspace_roots) ? payload.workspace_roots[0] : undefined) : undefined;
    const root = findRoot(typeof hinted === "string" && hinted ? hinted : cwd) ?? findRoot(cwd);
    const config = root ? loadConfig(root).config : undefined;
    if (root && config && isObj(payload)) {
      const answer = turnHook(host, payload, root, config);
      if (answer !== undefined) return answer;
    }
    return respond(host, root && config ? guardDecision(root, config, payload, opts) : ALLOW);
  } catch {
    return respond(host, ALLOW);
  }
}
