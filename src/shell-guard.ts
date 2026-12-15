import path from "node:path";

/**
 * Which files would this shell command write, delete or move? Used by `gearness guard --shell` so an agent cannot get
 * around a `protected` path with `sed -i`, `echo > file` or `rm` when the Edit tool is refused.
 *
 * This is a seatbelt against the common ways an agent reaches for the shell, NOT a sandbox. It is deliberately
 * conservative: it reports a path only when a known command or a redirection clearly targets it. What it cannot see
 * (a script that writes files, `xargs rm`, `find -delete`, unexpanded globs like `*.json`, `$VARIABLES`) is not reported:
 * the end-of-turn check (turn-guard.ts) catches those after the fact, through git.
 * Every path returned is absolute, resolved against `baseDir` and any `cd` earlier in the same command.
 */

interface Unit {
  words: string[];
  redirects: string[];
}

const MAX_DEPTH = 4;

/** Commands whose every non-flag argument is a file they change or remove. */
const ALL_ARGS = new Set([
  "rm", "unlink", "shred", "rmdir", "mv", "tee", "truncate",
  "remove-item", "ri", "del", "erase", "rd", "move-item", "mi", "move", "rename-item", "ren", "rni",
  "set-content", "sc", "add-content", "ac", "clear-content", "clc", "out-file", "new-item", "ni",
]);
/** Commands whose last non-flag argument is the destination they write. */
const LAST_ARG = new Set(["cp", "ln", "install", "rsync", "copy-item", "copy", "cpi"]);
/** Commands that only write their file arguments when an in-place flag is present. */
const IN_PLACE = new Set(["sed", "gsed", "perl"]);
/** Prefixes that run another command: `sudo rm x` is judged as `rm x`. */
const WRAPPERS = new Set(["sudo", "doas", "command", "builtin", "exec", "nohup", "time", "env", "nice"]);
const WRAPPER_VALUE_FLAGS = new Set(["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const POWERSHELLS = new Set(["pwsh", "powershell"]);
const CD = new Set(["cd", "pushd", "chdir", "set-location", "sl"]);

/** Drops the bodies of heredocs: they are data (`cat > f <<EOF ... EOF`), not commands. */
function stripHeredocs(src: string): string {
  const lines = src.split("\n");
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    kept.push(line);
    const m = /(?<!<)<<(?!<)-?\s*(["']?)([A-Za-z_][A-Za-z0-9_]*)\1/.exec(line);
    if (m) {
      const tag = m[2];
      i++;
      while (i < lines.length && (lines[i] ?? "").trim() !== tag) i++;
    }
  }
  return kept.join("\n");
}

/** Splits a shell string into simple commands. Redirection targets are pulled out of the words as it goes. */
function tokenize(src: string): Unit[] {
  const units: Unit[] = [];
  let unit: Unit = { words: [], redirects: [] };
  let cur = "";
  let has = false;
  let redirectNext = false;
  let skipNext = false;

  const endWord = (): void => {
    if (!has) return;
    if (skipNext) skipNext = false;
    else if (redirectNext) {
      unit.redirects.push(cur);
      redirectNext = false;
    } else unit.words.push(cur);
    cur = "";
    has = false;
  };
  const endUnit = (): void => {
    endWord();
    redirectNext = false;
    skipNext = false;
    if (unit.words.length || unit.redirects.length) units.push(unit);
    unit = { words: [], redirects: [] };
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i] ?? "";
    if (ch === "'") {
      const j = src.indexOf("'", i + 1);
      const end = j < 0 ? src.length : j;
      cur += src.slice(i + 1, end);
      has = true;
      i = end;
    } else if (ch === '"') {
      let j = i + 1;
      for (; j < src.length && src[j] !== '"'; j++) {
        const next = src[j + 1];
        if (src[j] === "\\" && next !== undefined && '"\\$`'.includes(next)) {
          cur += next;
          j++;
        } else cur += src[j] ?? "";
      }
      has = true;
      i = j;
    } else if (ch === "\\") {
      const next = src[i + 1];
      if (next === "\n") i++;
      else if (next !== undefined && " \t\"'\\$;&|<>()`".includes(next)) {
        cur += next;
        has = true;
        i++;
      } else {
        // A backslash in front of anything else is kept: it is a Windows path separator (dist\app.js).
        cur += ch;
        has = true;
      }
    } else if (ch === " " || ch === "\t" || ch === "\r") {
      endWord();
    } else if (ch === "\n" || ch === ";" || ch === "(" || ch === ")" || ch === "`") {
      endUnit();
    } else if (ch === "&" && src[i + 1] === ">") {
      endWord();
      i += src[i + 2] === ">" ? 2 : 1;
      redirectNext = true;
    } else if (ch === "&" || ch === "|") {
      endUnit();
      if (src[i + 1] === ch || src[i + 1] === "&") i++;
    } else if (ch === ">") {
      if (has && /^\d+$/.test(cur)) {
        cur = "";
        has = false;
      } else endWord();
      let j = i + 1;
      if (src[j] === ">" || src[j] === "|") j++;
      if (src[j] === "&" && /[\d-]/.test(src[j + 1] ?? "")) {
        i = j + 1; // 2>&1: a file descriptor, not a file
        continue;
      }
      redirectNext = true;
      i = j - 1;
    } else if (ch === "<") {
      if (has && /^\d+$/.test(cur)) {
        cur = "";
        has = false;
      } else endWord();
      while (src[i + 1] === "<") i++;
      skipNext = true;
    } else {
      cur += ch;
      has = true;
    }
  }
  endUnit();
  return units;
}

const baseName = (w: string): string => (w.split(/[\\/]/).pop() ?? w).toLowerCase().replace(/\.exe$/, "");
const isFlag = (a: string): boolean => a.length > 1 && a.startsWith("-");

/** Arguments that are not flags, honoring `--`. */
function positional(args: string[]): string[] {
  const out: string[] = [];
  let ended = false;
  for (const a of args) {
    if (!ended && a === "--") ended = true;
    else if (ended || !isFlag(a)) out.push(a);
  }
  return out;
}

/** Removes leading `VAR=value`, `sudo`, `env`, `time`... so the real command is first. */
function unwrap(words: string[]): string[] {
  let w = words.slice();
  for (let guard = 0; guard < 12 && w.length; guard++) {
    const first = w[0] ?? "";
    if (first === "{" || first === "!") w = w.slice(1);
    else if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(first)) w = w.slice(1);
    else if (WRAPPERS.has(baseName(first))) {
      w = w.slice(1);
      while (w.length) {
        const a = w[0] ?? "";
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) w = w.slice(1);
        else if (isFlag(a)) w = WRAPPER_VALUE_FLAGS.has(a) ? w.slice(2) : w.slice(1);
        else break;
      }
    } else break;
  }
  return w;
}

function inPlaceFlag(tool: string, args: string[]): boolean {
  return args.some((a) => {
    if (a === "--in-place" || a.startsWith("--in-place=")) return true;
    if (!isFlag(a) || a.startsWith("--")) return false;
    if (tool === "perl" && /^-[MmIxdCVAh]/.test(a)) return false;
    return /^-[A-Za-z]*i/.test(a);
  });
}

/**
 * The files an in-place `sed`/`perl` edits: its positional arguments minus the script. The script is the value of
 * -e/-f/-E, or, when there is none of those, the first positional argument.
 */
function editedByInPlace(args: string[]): string[] {
  const files: string[] = [];
  let scriptSeen = false;
  let ended = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (!ended && a === "--") ended = true;
    else if (!ended && isFlag(a)) {
      if (/^-[A-Za-z]*[efE]$/.test(a) || a === "--expression" || a === "--file") {
        scriptSeen = true;
        i++; // its value is the script, not a file
      } else if (a.startsWith("--expression=") || a.startsWith("--file=")) scriptSeen = true;
    } else files.push(a);
  }
  return scriptSeen ? files : files.slice(1);
}

function walk(command: string, startDir: string, depth: number, out: string[]): void {
  if (depth > MAX_DEPTH) return;
  let dir = startDir;
  const add = (p: string | undefined): void => {
    if (!p || /[$\0]/.test(p) || p.startsWith("~")) return;
    out.push(path.resolve(dir, p));
  };

  for (const unit of tokenize(stripHeredocs(command))) {
    for (const r of unit.redirects) add(r);
    const words = unwrap(unit.words);
    const first = words[0];
    if (first === undefined) continue;
    const name = baseName(first);
    const args = words.slice(1);

    if (CD.has(name)) {
      const target = positional(args)[0];
      if (target && !/[$\0]/.test(target) && !target.startsWith("~") && target !== "-") dir = path.resolve(dir, target);
    } else if (SHELLS.has(name) || POWERSHELLS.has(name)) {
      const k = args.findIndex((a) => (SHELLS.has(name) ? /^-[a-z]*c$/.test(a) : /^-c(ommand)?$/i.test(a)));
      const script = k >= 0 ? args.slice(k + 1).join(" ") : undefined;
      if (script) walk(script, dir, depth + 1, out);
    } else if (ALL_ARGS.has(name)) {
      for (const a of positional(args)) add(a);
    } else if (LAST_ARG.has(name)) {
      add(positional(args).pop());
    } else if (IN_PLACE.has(name)) {
      if (inPlaceFlag(name, args)) for (const a of editedByInPlace(args)) add(a);
    } else if (name === "git") {
      const g = gitWrites(args);
      for (const a of g.files) out.push(path.resolve(dir, g.dir, a));
    } else if (name === "dd") {
      for (const a of args) if (a.startsWith("of=")) add(a.slice(3));
    }
  }
}

/** Git global options that take a value (`git -C dir status`). */
const GIT_VALUE_OPTS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"]);

/**
 * Files a git command overwrites, moves or deletes in the working tree, and the directory they are relative to (`-C`).
 * Restoring a file to its committed version (`git checkout -- f`, `git restore f`) is NOT a write here: it is how an
 * agent undoes a change. Taking content from another ref is: `git checkout main -- f`, `git checkout main f`,
 * `git restore --source=main f`. `git mv` and `git rm` (without --cached) count too.
 */
export function gitWrites(args: string[]): { dir: string; files: string[] } {
  let dir = ".";
  let i = 0;
  for (; i < args.length; i++) {
    const a = args[i] ?? "";
    if (a === "-C") dir = path.join(dir, args[++i] ?? "");
    else if (GIT_VALUE_OPTS.has(a)) i++;
    else if (!a.startsWith("-")) break;
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  const dashDash = rest.indexOf("--");
  const before = dashDash >= 0 ? rest.slice(0, dashDash) : rest;
  const after = dashDash >= 0 ? rest.slice(dashDash + 1) : [];
  const opts = before.filter((a) => a.startsWith("-"));
  const posBefore: string[] = [];
  for (let k = 0; k < before.length; k++) {
    const a = before[k] ?? "";
    if (/^-[bB]$|^--orphan$|^-s$|^--source$|^--conflict$|^--pathspec-from-file$/.test(a)) k++; // their value is not a path
    else if (!a.startsWith("-")) posBefore.push(a);
  }
  const files: string[] = [];
  if (sub === "checkout") {
    if (opts.some((o) => /^-[bB]$|^--orphan$/.test(o))) return { dir, files: [] };
    if (dashDash >= 0) {
      if (posBefore.length) files.push(...after); // git checkout <ref> -- <paths>
    } else if (posBefore.length >= 2) files.push(...posBefore.slice(1)); // git checkout <ref> <paths>
  } else if (sub === "restore") {
    const source = before.some((a, k) => a === "-s" || a === "--source" || a.startsWith("--source=") || (/^-[A-Za-z]*s$/.test(a) && k < before.length - 1));
    const stagedOnly = before.some((a) => a === "--staged" || a === "-S") && !before.some((a) => a === "--worktree" || a === "-W");
    if (source && !stagedOnly) files.push(...posBefore, ...after);
  } else if (sub === "mv") {
    files.push(...posBefore, ...after);
  } else if (sub === "rm") {
    if (!before.includes("--cached")) files.push(...posBefore, ...after);
  }
  return { dir, files: files.filter((f) => f && !/[$\0]/.test(f) && !f.startsWith("~") && !f.startsWith(":")) };
}

/** Absolute paths the command would write, delete or move. Never throws. */
export function shellWrites(command: string, baseDir: string): string[] {
  const out: string[] = [];
  try {
    walk(command, path.resolve(baseDir), 0, out);
  } catch {
    /* a parser problem must never block an agent */
  }
  return [...new Set(out)];
}
