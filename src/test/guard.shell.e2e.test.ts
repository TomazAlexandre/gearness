import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** End to end for the opt-in shell guard: the real CLI, a real harness.yaml, real stdin and a real .claude/settings.json. */
const CLI = fileURLToPath(new URL("../cli.js", import.meta.url));
const HARNESS = "version: 1\nproject:\n  name: e2e\nprotected:\n  - package-lock.json\n  - dist/**\n";

function repo(yaml = HARNESS): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "guard-shell-")));
  fs.writeFileSync(path.join(root, "harness.yaml"), yaml);
  return root;
}
function run(cwd: string, args: string[], input = ""): { stdout: string; stderr: string; status: number | null } {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, input, encoding: "utf8" });
  return { stdout: r.stdout, stderr: r.stderr, status: r.status };
}
const bash = (cwd: string, command: string) => JSON.stringify({ tool_name: "Bash", cwd, tool_input: { command } });
const settings = (root: string) => JSON.parse(fs.readFileSync(path.join(root, ".claude", "settings.json"), "utf8"));
const preToolUse = (root: string): { matcher: string; hooks: { command: string }[] }[] => settings(root).hooks?.PreToolUse ?? [];

// ---- The hook ---------------------------------------------------------------------------------------------------------

test("guard --shell denies a shell write to a protected file, still exiting 0", () => {
  const root = repo();
  try {
    for (const cmd of ["rm package-lock.json", "sed -i s/a/b/ package-lock.json", "echo x > dist/app.js", "bash -c 'rm package-lock.json'"]) {
      const r = run(root, ["guard", "--host", "claude", "--shell"], bash(root, cmd));
      assert.equal(r.status, 0, cmd);
      assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny", cmd);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("without --shell the same commands pass: the feature is opt-in", () => {
  const root = repo();
  try {
    const r = run(root, ["guard", "--host", "claude"], bash(root, "rm package-lock.json"));
    assert.deepEqual([r.status, r.stdout], [0, ""]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("guard --shell stays silent for ordinary commands", () => {
  const root = repo();
  try {
    for (const cmd of ["npm test", "npm install", "git status", "cat package-lock.json", "echo x > src/a.ts"]) {
      const r = run(root, ["guard", "--host", "claude", "--shell"], bash(root, cmd));
      assert.deepEqual([r.status, r.stdout], [0, ""], cmd);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("guard --shell on cursor answers JSON for shell calls", () => {
  const root = repo();
  try {
    const payload = JSON.stringify({ tool_name: "Shell", workspace_roots: [root], tool_input: { command: "rm dist/app.js" } });
    assert.equal(JSON.parse(run(root, ["guard", "--host", "cursor", "--shell"], payload).stdout).permission, "deny");
    const ok = JSON.stringify({ tool_name: "Shell", workspace_roots: [root], tool_input: { command: "ls" } });
    assert.equal(JSON.parse(run(root, ["guard", "--host", "cursor", "--shell"], ok).stdout).permission, "allow");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("--shell does not change how edit tools are judged", () => {
  const root = repo();
  try {
    const payload = JSON.stringify({ tool_name: "Write", tool_input: { file_path: path.join(root, "package-lock.json") } });
    const r = run(root, ["guard", "--host", "claude", "--shell"], payload);
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ---- Installing it ----------------------------------------------------------------------------------------------------

test("install without --guard-shell registers edit tools only", () => {
  const root = repo();
  try {
    assert.equal(run(root, ["install", "--only", "claude"]).status, 0);
    const [group] = preToolUse(root);
    assert.ok(group);
    assert.ok(!/Bash/.test(group.matcher));
    assert.ok(!/--shell/.test(group.hooks[0]?.command ?? ""));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("install --guard-shell adds the shell tools and --shell to the hook command", () => {
  const root = repo();
  try {
    assert.equal(run(root, ["install", "--only", "claude", "--guard-shell"]).status, 0);
    const groups = preToolUse(root);
    assert.equal(groups.length, 1);
    assert.match(groups[0]?.matcher ?? "", /Edit\|MultiEdit\|Write\|NotebookEdit\|Bash\|PowerShell/);
    assert.match(groups[0]?.hooks[0]?.command ?? "", /guard --host claude --shell/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("install --guard-shell is idempotent and --uninstall removes it", () => {
  const root = repo();
  try {
    run(root, ["install", "--only", "claude", "--guard-shell"]);
    const again = run(root, ["install", "--only", "claude", "--guard-shell"]);
    assert.match(again.stdout, /unchanged/);
    assert.equal(preToolUse(root).length, 1);
    run(root, ["install", "--only", "claude", "--uninstall"]);
    const file = path.join(root, ".claude", "settings.json");
    const left = fs.existsSync(file) ? JSON.stringify(settings(root)) : "";
    assert.ok(!/guard --host/.test(left));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("install --guard-shell does nothing extra when the harness protects nothing", () => {
  const root = repo("version: 1\nproject:\n  name: e2e\n");
  try {
    run(root, ["install", "--only", "claude", "--guard-shell"]);
    assert.equal(preToolUse(root).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ---- guard check --command --------------------------------------------------------------------------------------------

test("guard check --command shows which written files the guard would refuse", () => {
  const root = repo();
  try {
    const r = run(root, ["guard", "check", "--command", "sed -i s/a/b/ package-lock.json && echo x > src/a.ts"]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /BLOCKED\s+package-lock\.json/);
    assert.match(r.stdout, /allowed\s+src[\\/]a\.ts/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("guard check --command with nothing to write exits 0 and says so", () => {
  const root = repo();
  try {
    const r = run(root, ["guard", "check", "--command", "npm test"]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /No file writes detected/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
