import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** End to end: the real CLI, a real harness.yaml, real stdin. This is what an agent host actually runs. */
const CLI = fileURLToPath(new URL("../cli.js", import.meta.url));

const HARNESS = "version: 1\nproject:\n  name: e2e\nprotected:\n  - package-lock.json\n  - dist/**\n";

function repo(yaml: string | null = HARNESS): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "guard-e2e-")));
  if (yaml !== null) fs.writeFileSync(path.join(root, "harness.yaml"), yaml);
  return root;
}
function cleanup(...dirs: string[]): void {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
function run(cwd: string, args: string[], input = ""): { stdout: string; stderr: string; status: number | null } {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, input, encoding: "utf8" });
  return { stdout: r.stdout, stderr: r.stderr, status: r.status };
}
const write = (file: string) => JSON.stringify({ tool_name: "Write", tool_input: { file_path: file } });

// ---- The hook, as each agent host runs it ----------------------------------------------------------------------------

test("claude hook denies an edit to a protected file and exits 0", () => {
  const root = repo();
  try {
    const r = run(root, ["guard", "--host", "claude"], write(path.join(root, "package-lock.json")));
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny");
  } finally {
    cleanup(root);
  }
});

test("claude hook stays silent for an unprotected file", () => {
  const root = repo();
  try {
    const r = run(root, ["guard", "--host", "claude"], write(path.join(root, "src", "index.ts")));
    assert.deepEqual([r.status, r.stdout], [0, ""]);
  } finally {
    cleanup(root);
  }
});

test("cursor hook answers JSON in both cases", () => {
  const root = repo();
  try {
    const deny = run(root, ["guard", "--host", "cursor"], write(path.join(root, "dist", "app.js")));
    assert.equal(JSON.parse(deny.stdout).permission, "deny");
    const allow = run(root, ["guard", "--host", "cursor"], write(path.join(root, "README.md")));
    assert.equal(JSON.parse(allow.stdout).permission, "allow");
  } finally {
    cleanup(root);
  }
});

test("codex hook denies an apply_patch that touches a protected file", () => {
  const root = repo();
  try {
    const payload = JSON.stringify({ tool_name: "apply_patch", cwd: root, tool_input: { command: "*** Begin Patch\n*** Update File: package-lock.json\n@@\n-a\n+b\n*** End Patch" } });
    const r = run(root, ["guard", "--host", "codex"], payload);
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny");
  } finally {
    cleanup(root);
  }
});

test("the macOS scenario: process cwd is the real path, the payload path goes through a symlink", (t) => {
  const root = repo();
  const link = `${root}-link`;
  try {
    fs.symlinkSync(root, link, "junction");
  } catch {
    cleanup(root);
    t.skip("cannot create symlinks on this machine");
    return;
  }
  try {
    const r = run(root, ["guard", "--host", "claude"], write(path.join(link, "package-lock.json")));
    assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny");
  } finally {
    fs.rmSync(link, { force: true });
    cleanup(root);
  }
});

test("a broken harness.yaml, garbage stdin or no stdin never block the agent", () => {
  const broken = repo("version: 2\nproject: {}\n");
  const none = repo(null);
  try {
    for (const [cwd, input] of [[broken, write(path.join(broken, "package-lock.json"))], [none, write(path.join(none, "package-lock.json"))], [broken, "{{ not json"], [broken, ""]] as const) {
      const r = run(cwd, ["guard", "--host", "claude"], input);
      assert.deepEqual([r.status, r.stdout], [0, ""], input.slice(0, 20));
    }
  } finally {
    cleanup(broken, none);
  }
});

test("--host is required and validated", () => {
  const root = repo();
  try {
    assert.equal(run(root, ["guard"]).status, 2);
    assert.equal(run(root, ["guard", "--host", "nope"]).status, 2);
  } finally {
    cleanup(root);
  }
});

// ---- gearness guard check --------------------------------------------------------------------------------------------

test("guard check: exit 1 and BLOCKED for a protected path, 0 for the rest", () => {
  const root = repo();
  try {
    const bad = run(root, ["guard", "check", "package-lock.json", "src/a.ts"]);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /BLOCKED\s+package-lock\.json\s+matches protected glob "package-lock\.json"/);
    assert.match(bad.stdout, /allowed\s+src\/a\.ts/);
    const ok = run(root, ["guard", "check", "src/a.ts"]);
    assert.equal(ok.status, 0);
  } finally {
    cleanup(root);
  }
});

test("guard check resolves paths against the folder you run it from", () => {
  const root = repo();
  try {
    fs.mkdirSync(path.join(root, "dist"));
    const r = run(path.join(root, "dist"), ["guard", "check", "bundle.js"]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /dist\/bundle\.js|bundle\.js/);
  } finally {
    cleanup(root);
  }
});

test("guard check --json is machine readable", () => {
  const root = repo();
  try {
    const r = run(root, ["guard", "check", "dist/x.js", "/definitely/elsewhere.txt", "--json"]);
    assert.equal(r.status, 1);
    const body = JSON.parse(r.stdout);
    assert.deepEqual(body.protected, ["package-lock.json", "dist/**"]);
    assert.equal(body.results[0].status, "protected");
    assert.equal(body.results[0].glob, "dist/**");
    assert.equal(body.results[1].status, "outside");
  } finally {
    cleanup(root);
  }
});

test("guard check: usage errors exit 2", () => {
  const root = repo();
  const none = repo(null);
  try {
    assert.equal(run(root, ["guard", "check"]).status, 2);
    const r = run(none, ["guard", "check", "a.txt"]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /harness\.yaml/);
  } finally {
    cleanup(root, none);
  }
});
