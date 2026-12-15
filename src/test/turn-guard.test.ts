import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { runGuard } from "../guard.js";
import { init } from "../init.js";
import { install } from "../install.js";
import { gitWrites, shellWrites } from "../shell-guard.js";
import { lockfileWithManifest } from "../turn-guard.js";
import { NEEDS_GIT, NODE_PKG, read, TEST_ENV, tmpRepo, write } from "./helpers.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = path.join(ROOT, "dist", "cli.js");
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, stdio: "ignore" });

/** A committed repo whose harness protects package-lock.json and src/generated/**. */
function repo(language?: "pt-BR"): string {
  const dir = tmpRepo({ "package.json": NODE_PKG, "package-lock.json": '{"lock":1}\n', "src/generated/api.ts": "export const v = 1;\n" });
  init(dir, language ? { language } : {});
  write(dir, "harness.yaml", read(dir, "harness.yaml").replace("boundaries:", 'protected:\n  - package-lock.json\n  - "src/generated/**"\nboundaries:'));
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "init");
  return dir;
}
const hook = (dir: string, event: string, extra: Record<string, unknown> = {}, session = "s1") =>
  runGuard("claude", JSON.stringify({ hook_event_name: event, session_id: session, cwd: dir, ...extra }), dir);

describe("shell guard: git commands", () => {
  it("catches content taken from another ref, git mv and git rm; lets a restore to the committed version through", () => {
    const w = (cmd: string) => shellWrites(cmd, "/r").map((p) => path.relative("/r", p).split(path.sep).join("/"));
    assert.deepEqual(w("git checkout main -- package-lock.json"), ["package-lock.json"]);
    assert.deepEqual(w("git checkout main package-lock.json"), ["package-lock.json"]);
    assert.deepEqual(w("git restore --source=HEAD~2 package-lock.json"), ["package-lock.json"]);
    assert.deepEqual(w("git restore -s main package-lock.json"), ["package-lock.json"]);
    assert.deepEqual(w("git -C sub checkout main -- a.json"), ["sub/a.json"]);
    assert.deepEqual(w("git mv package-lock.json old.json"), ["package-lock.json", "old.json"]);
    assert.deepEqual(w("git rm package-lock.json"), ["package-lock.json"]);
    for (const ok of ["git checkout -- package-lock.json", "git restore package-lock.json", "git checkout main", "git checkout -b feat", "git restore --staged --source=main package-lock.json", "git rm --cached package-lock.json", "git status"])
      assert.deepEqual(w(ok), [], ok);
    assert.deepEqual(gitWrites(["status"]), { dir: ".", files: [] });
  });
});

describe("end-of-turn check", () => {
  it("knows which lockfile goes with which manifest", () => {
    assert.equal(lockfileWithManifest("package-lock.json", new Set(["package.json"])), true);
    assert.equal(lockfileWithManifest("api/poetry.lock", new Set(["api/pyproject.toml"])), true);
    assert.equal(lockfileWithManifest("api/poetry.lock", new Set(["pyproject.toml"])), false);
    assert.equal(lockfileWithManifest("package-lock.json", new Set()), false);
    assert.equal(lockfileWithManifest("src/generated/api.ts", new Set(["package.json"])), false);
  });

  it("blocks once when a script changed a protected file during the turn, and lets go when the agent undoes it", NEEDS_GIT, () => {
    const dir = repo();
    assert.equal(hook(dir, "UserPromptSubmit"), "");
    fs.writeFileSync(path.join(dir, "package-lock.json"), "HACKED");
    const out = JSON.parse(hook(dir, "Stop"));
    assert.equal(out.decision, "block");
    assert.match(out.reason, /package-lock\.json changed during this turn and is protected/);
    assert.equal(hook(dir, "Stop", { stop_hook_active: true }), "", "never blocks twice in a row");
    git(dir, "checkout", "--", "package-lock.json");
    assert.equal(hook(dir, "Stop"), "");
  });

  it("accepts a lockfile that changed with its manifest, and ignores what was already changed before the turn", NEEDS_GIT, () => {
    const dir = repo();
    hook(dir, "UserPromptSubmit");
    write(dir, "package-lock.json", '{"lock":2}\n');
    write(dir, "package.json", JSON.stringify({ name: "demo-app", dependencies: { a: "1" } }));
    assert.equal(hook(dir, "Stop"), "");
    git(dir, "checkout", "--", "package-lock.json", "package.json");

    write(dir, "src/generated/api.ts", "export const v = 2; // a person regenerated it\n");
    hook(dir, "UserPromptSubmit");
    assert.equal(hook(dir, "Stop"), "", "unchanged during the turn");
    write(dir, "src/generated/api.ts", "export const v = 3; // the agent\n");
    assert.match(JSON.parse(hook(dir, "Stop")).reason, /src\/generated\/api\.ts/);
  });

  it("takes the snapshot at the first guarded tool call when UserPromptSubmit never ran, and speaks the harness language", NEEDS_GIT, () => {
    const dir = repo("pt-BR");
    assert.equal(hook(dir, "Stop", {}, "s2"), "", "no snapshot: nothing can be attributed");
    runGuard("claude", JSON.stringify({ hook_event_name: "PreToolUse", session_id: "s2", cwd: dir, tool_name: "Read", tool_input: { file_path: path.join(dir, "x") } }), dir);
    write(dir, "src/generated/api.ts", "changed\n");
    assert.match(JSON.parse(hook(dir, "Stop", {}, "s2")).reason, /mudou durante este turno/);
  });

  it("does nothing without git, without protected paths, or for other hosts", () => {
    const dir = tmpRepo({ "package.json": NODE_PKG, "package-lock.json": "{}\n" });
    init(dir);
    write(dir, "harness.yaml", read(dir, "harness.yaml").replace("boundaries:", "protected:\n  - package-lock.json\nboundaries:"));
    hook(dir, "UserPromptSubmit");
    write(dir, "package-lock.json", "changed\n");
    assert.equal(hook(dir, "Stop"), "");
    assert.equal(runGuard("codex", JSON.stringify({ hook_event_name: "Stop", session_id: "s1", cwd: dir }), dir), "");
  });

  it("install registers the turn hooks only while the harness protects something, and uninstall removes them", NEEDS_GIT, () => {
    const dir = repo();
    install(dir, loadConfig(dir).config!, { only: ["claude"], command: "npx gearness" });
    const hooks = JSON.parse(read(dir, ".claude/settings.json")).hooks;
    assert.deepEqual(Object.keys(hooks).sort(), ["PostToolUse", "PreToolUse", "Stop", "UserPromptSubmit"]);
    assert.equal(hooks.Stop[0].hooks[0].command, "npx gearness guard --host claude");
    assert.equal(hooks.Stop[0].matcher, undefined);
    install(dir, loadConfig(dir).config!, { only: ["claude"], remove: true });
    assert.ok(!fs.existsSync(path.join(dir, ".claude/settings.json")));

    const plain = tmpRepo({ "package.json": NODE_PKG });
    init(plain);
    install(plain, loadConfig(plain).config!, { only: ["claude"], command: "npx gearness" });
    assert.deepEqual(Object.keys(JSON.parse(read(plain, ".claude/settings.json")).hooks), ["PostToolUse"]);
  });
});

describe("pre-commit", () => {
  it("warns about a protected file in the commit, without blocking it, and accepts a lockfile with its manifest", NEEDS_GIT, () => {
    const dir = repo();
    write(dir, "src/generated/api.ts", "changed\n");
    git(dir, "add", "src/generated/api.ts");
    const r = spawnSync("node", [CLI, "check", "--staged", "--cwd", dir], { cwd: dir, env: TEST_ENV });
    assert.equal(r.status, 0);
    assert.match(r.stdout.toString(), /protected file in the commit \(protected: src\/generated\/\*\*\)/);
    git(dir, "reset", "-q");
    write(dir, "package-lock.json", '{"lock":3}\n');
    write(dir, "package.json", JSON.stringify({ name: "demo-app", dependencies: { b: "1" } }));
    git(dir, "add", "package-lock.json", "package.json");
    const ok = spawnSync("node", [CLI, "check", "--staged", "--cwd", dir], { cwd: dir, env: TEST_ENV });
    assert.doesNotMatch(ok.stdout.toString(), /protected file in the commit/);
  });
});
