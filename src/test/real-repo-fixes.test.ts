import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** Regressions found by running gearness 0.9.0 on real repositories (express, zod, anyhow, MediatR and others). */
const CLI = fileURLToPath(new URL("../cli.js", import.meta.url));

function tmp(): string {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "gearness-real-")));
}
function write(root: string, rel: string, text: string): void {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
}
function run(cwd: string, args: string[]): { stdout: string; stderr: string; status: number | null } {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });
  return { stdout: r.stdout, stderr: r.stderr, status: r.status };
}
function git(cwd: string, args: string[]): void {
  spawnSync("git", args, { cwd, encoding: "utf8" });
}
const tree = (root: string): string[] =>
  fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !String(e.parentPath ?? (e as { path?: string }).path).includes(`${path.sep}.git`))
    .map((e) => path.relative(root, path.join(String(e.parentPath ?? (e as { path?: string }).path), e.name)).split(path.sep).join("/"))
    .sort();

// ---- graph: stdout stays machine readable -----------------------------------------------------------------------------

test("graph --format json prints valid JSON even when there is nothing to draw", () => {
  const root = tmp();
  try {
    write(root, "README.md", "# nothing to graph\n");
    const r = run(root, ["graph", "--format", "json"]);
    assert.equal(r.status, 0);
    const body = JSON.parse(r.stdout);
    assert.deepEqual(body.modules, []);
    assert.deepEqual(body.violations, []);
    assert.equal(body.note, "no source files found");
    assert.equal(JSON.parse(run(root, ["graph", "--json"]).stdout).note, "no source files found");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("graph with nothing to draw writes its message to stderr, not stdout, for mermaid and dot", () => {
  const root = tmp();
  try {
    write(root, "README.md", "# nothing to graph\n");
    for (const format of ["mermaid", "dot"]) {
      const r = run(root, ["graph", "--format", format]);
      assert.equal(r.status, 0);
      assert.equal(r.stdout, "", format);
      assert.match(r.stderr, /no source files found/);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("graph rejects an unknown --format even when there is nothing to draw", () => {
  const root = tmp();
  try {
    write(root, "README.md", "# nothing to graph\n");
    assert.equal(run(root, ["graph", "--format", "xml"]).status, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ---- .NET detection ---------------------------------------------------------------------------------------------------

function stackOf(files: Record<string, string>): string | undefined {
  const root = tmp();
  try {
    for (const [rel, text] of Object.entries(files)) write(root, rel, text);
    const r = run(root, ["init"]);
    assert.equal(r.status, 0, r.stderr);
    return /^\s*stack:\s*(\S+)/m.exec(fs.readFileSync(path.join(root, "harness.yaml"), "utf8"))?.[1];
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test(".NET: .sln, the newer .slnx and a root .csproj are all recognised", () => {
  assert.equal(stackOf({ "App.sln": "" }), "dotnet");
  assert.equal(stackOf({ "App.slnx": "<Solution />" }), "dotnet");
  assert.equal(stackOf({ "App.csproj": "<Project />" }), "dotnet");
  assert.equal(stackOf({ "App.fsproj": "<Project />" }), "dotnet");
});

test(".NET: a project one or two folders down is recognised, one three down is not", () => {
  assert.equal(stackOf({ "App/App.csproj": "<Project />" }), "dotnet");
  assert.equal(stackOf({ "src/App/App.csproj": "<Project />" }), "dotnet");
  assert.notEqual(stackOf({ "a/b/c/App.csproj": "<Project />" }), "dotnet");
});

test(".NET: it does not take over a Node project that happens to hold a sample .csproj", () => {
  assert.equal(stackOf({ "package.json": '{"name":"x"}', "samples/Demo/Demo.csproj": "<Project />" }), "node");
});

// ---- uninstall leaves nothing behind ---------------------------------------------------------------------------------

test("install then uninstall in a fresh repo leaves the same files as before", () => {
  const root = tmp();
  try {
    git(root, ["init", "-q"]);
    write(root, "package.json", '{"name":"x"}\n');
    assert.equal(run(root, ["init"]).status, 0);
    const before = tree(root);
    assert.equal(run(root, ["install", "--only", "claude,git,mcp"]).status, 0);
    assert.ok(tree(root).length > before.length, "install should have added files");
    assert.equal(run(root, ["install", "--only", "claude,git,mcp", "--uninstall"]).status, 0);
    assert.deepEqual(tree(root), before);
    assert.ok(!fs.existsSync(path.join(root, ".claude")), "the empty .claude folder is removed too");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("uninstall keeps an MCP file that still holds another server, and keeps that server intact", () => {
  const root = tmp();
  try {
    git(root, ["init", "-q"]);
    write(root, "package.json", '{"name":"x"}\n');
    run(root, ["init"]);
    write(root, ".mcp.json", JSON.stringify({ mcpServers: { other: { command: "node", args: ["x.mjs"] } } }, null, 2) + "\n");
    run(root, ["install", "--only", "mcp"]);
    assert.ok("gearness" in JSON.parse(fs.readFileSync(path.join(root, ".mcp.json"), "utf8")).mcpServers);
    run(root, ["install", "--only", "mcp", "--uninstall"]);
    const after = JSON.parse(fs.readFileSync(path.join(root, ".mcp.json"), "utf8"));
    assert.deepEqual(after, { mcpServers: { other: { command: "node", args: ["x.mjs"] } } });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("uninstall restores an existing husky pre-commit byte for byte", () => {
  const root = tmp();
  try {
    git(root, ["init", "-q"]);
    write(root, "package.json", '{"name":"x"}\n');
    run(root, ["init"]);
    const original = '#!/usr/bin/env sh\nnpm run lint\nnpx lint-staged --verbose\n';
    write(root, ".husky/pre-commit", original);
    run(root, ["install", "--only", "git"]);
    assert.match(fs.readFileSync(path.join(root, ".husky/pre-commit"), "utf8"), /gearness/);
    run(root, ["install", "--only", "git", "--uninstall"]);
    assert.equal(fs.readFileSync(path.join(root, ".husky/pre-commit"), "utf8"), original);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
