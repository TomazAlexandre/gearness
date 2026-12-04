import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { HarnessConfig } from "../config.js";
import { guardDecision } from "../guard.js";
import { shellWrites } from "../shell-guard.js";

const base = path.resolve(os.tmpdir(), "shell-guard-base");
const at = (...p: string[]) => path.resolve(base, ...p);
const writes = (cmd: string) => shellWrites(cmd, base);

// ---- What counts as a write -------------------------------------------------------------------------------------------

test("redirections are writes, including append, clobber and &>", () => {
  assert.deepEqual(writes("echo hi > package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("echo hi >> dist/a.js"), [at("dist", "a.js")]);
  assert.deepEqual(writes("echo hi >| out.txt"), [at("out.txt")]);
  assert.deepEqual(writes("make &> build.log"), [at("build.log")]);
  assert.deepEqual(writes("echo hi 2>err.txt"), [at("err.txt")]);
});

test("reading a protected file is not a write; only the redirect target is", () => {
  assert.deepEqual(writes("cat package-lock.json > out.txt"), [at("out.txt")]);
  assert.deepEqual(writes("grep x package-lock.json"), []);
  assert.deepEqual(writes("cat < package-lock.json"), []);
  assert.deepEqual(writes("wc -l < package-lock.json"), []);
});

test("2>&1 and /dev/null are not files in the repository", () => {
  assert.deepEqual(writes("npm test 2>&1"), []);
  assert.deepEqual(writes("npm test > /dev/null 2>&1"), [path.resolve(base, "/dev/null")]);
});

test("rm, mv, tee, truncate and dd", () => {
  assert.deepEqual(writes("rm -rf dist/app.js dist/b.js"), [at("dist", "app.js"), at("dist", "b.js")]);
  assert.deepEqual(writes("rm -- -weird"), [at("-weird")]);
  assert.deepEqual(writes("mv a.txt dist/a.txt"), [at("a.txt"), at("dist", "a.txt")]);
  assert.deepEqual(writes("echo x | tee -a package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("truncate -s 0 package-lock.json"), [at("0"), at("package-lock.json")]);
  assert.deepEqual(writes("dd if=a.bin of=dist/a.bin bs=1k"), [at("dist", "a.bin")]);
});

test("cp, ln and install: only the destination is a write", () => {
  assert.deepEqual(writes("cp package-lock.json /tmp/backup.json"), [path.resolve(base, "/tmp/backup.json")]);
  assert.deepEqual(writes("cp new.json package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("ln -s ../x dist/link"), [at("dist", "link")]);
});

test("sed and perl write only with an in-place flag", () => {
  assert.deepEqual(writes("sed -i 's/a/b/' package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("sed -i.bak -e 's/a/b/' package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("sed --in-place s/a/b/ package-lock.json dist/a.js"), [at("package-lock.json"), at("dist", "a.js")]);
  assert.deepEqual(writes("sed -i -e 's/a/b/' -e 's/c/d/' package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("perl -pi -e 's/a/b/' package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("sed 's/a/b/' package-lock.json"), []);
  assert.deepEqual(writes("sed -n -e 's/a/b/p' package-lock.json"), []);
  assert.deepEqual(writes("perl -Mstrict -ne 'print' package-lock.json"), []);
});

test("commands that only read or build are never writes", () => {
  for (const cmd of ["ls -la", "git status", "npm install", "npm run build", "node scripts/gen.mjs", "cat dist/a.js", "echo done"]) {
    assert.deepEqual(writes(cmd), [], cmd);
  }
});

// ---- Parsing ----------------------------------------------------------------------------------------------------------

test("quotes protect operators and spaces", () => {
  assert.deepEqual(writes('echo "a > b"'), []);
  assert.deepEqual(writes("echo 'a > b'"), []);
  assert.deepEqual(writes(`echo x >> "dist/a b.js"`), [at("dist", "a b.js")]);
  assert.deepEqual(writes("rm dist/a\\ b.js"), [at("dist", "a b.js")]);
});

test("every command of a chain is judged", () => {
  assert.deepEqual(writes("npm test && echo x > dist/a.js; ls"), [at("dist", "a.js")]);
  assert.deepEqual(writes("false || rm dist/a.js"), [at("dist", "a.js")]);
  assert.deepEqual(writes("ls | tee dist/list.txt"), [at("dist", "list.txt")]);
  assert.deepEqual(writes("echo a\nrm dist/a.js"), [at("dist", "a.js")]);
});

test("cd earlier in the same command changes where relative paths land", () => {
  assert.deepEqual(writes("cd dist && rm app.js"), [at("dist", "app.js")]);
  assert.deepEqual(writes("cd dist; cd .. && rm package-lock.json"), [at("package-lock.json")]);
});

test("prefixes and wrappers are seen through", () => {
  assert.deepEqual(writes("sudo rm package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("sudo -n rm package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("FOO=1 BAR=2 rm package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("env NODE_ENV=x rm package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes("/bin/rm package-lock.json"), [at("package-lock.json")]);
});

test("bash -c, sh -lc and command substitution are looked into", () => {
  assert.deepEqual(writes(`bash -c "rm package-lock.json"`), [at("package-lock.json")]);
  assert.deepEqual(writes(`bash -lc 'echo x > dist/a.js'`), [at("dist", "a.js")]);
  assert.deepEqual(writes("echo $(rm package-lock.json)"), [at("package-lock.json")]);
  assert.deepEqual(writes("echo `rm package-lock.json`"), [at("package-lock.json")]);
});

test("heredoc bodies are data, not commands", () => {
  const cmd = "cat > notes.md <<'EOF'\nrm package-lock.json\nsed -i x dist/a.js\nEOF\nls";
  assert.deepEqual(writes(cmd), [at("notes.md")]);
  assert.deepEqual(writes("cat <<-EOF > notes.md\n\trm package-lock.json\n\tEOF"), [at("notes.md")]);
});

test("PowerShell cmdlets, aliases and Windows paths", () => {
  assert.deepEqual(writes("Set-Content -Path package-lock.json -Value x").includes(at("package-lock.json")), true);
  assert.deepEqual(writes("Remove-Item dist\\app.js"), [at("dist\\app.js")]);
  assert.deepEqual(writes("del package-lock.json"), [at("package-lock.json")]);
  assert.deepEqual(writes(`powershell -Command "Remove-Item package-lock.json"`), [at("package-lock.json")]);
  assert.deepEqual(writes("Copy-Item new.json package-lock.json"), [at("package-lock.json")]);
});

test("what it cannot know is not reported: variables, home, unknown commands", () => {
  assert.deepEqual(writes("echo x > $FILE"), []);
  assert.deepEqual(writes("rm ~/x.txt"), []);
  assert.deepEqual(writes("python scripts/clean.py package-lock.json"), []);
  assert.deepEqual(writes("find dist -name '*.js' | xargs rm"), []);
});

test("never throws, whatever the input", () => {
  for (const cmd of ["", " ", "'", '"', "\\", ">", "<<", "$(", "`", "&&&&", "a ; ; ;", "x".repeat(10_000), "\0", "bash -c", "bash -c bash -c bash -c bash -c bash -c 'rm x'"]) {
    assert.doesNotThrow(() => writes(cmd), JSON.stringify(cmd.slice(0, 20)));
  }
});

// ---- guardDecision: opt-in and per host -------------------------------------------------------------------------------

const config = { protected: ["package-lock.json", "dist/**"] } as unknown as HarnessConfig;
function withRepo(fn: (root: string) => void): void {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "shell-guard-")));
  try {
    fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("shell commands are ignored unless --shell is on", () => {
  withRepo((root) => {
    const payload = { tool_name: "Bash", cwd: root, tool_input: { command: "rm package-lock.json" } };
    assert.equal(guardDecision(root, config, payload).allow, true);
    assert.equal(guardDecision(root, config, payload, { shell: false }).allow, true);
    assert.equal(guardDecision(root, config, payload, { shell: true }).allow, false);
  });
});

test("with --shell: claude Bash, cursor Shell and codex shell (argv array) are all judged", () => {
  withRepo((root) => {
    const opts = { shell: true };
    const claude = { tool_name: "Bash", cwd: root, tool_input: { command: "sed -i s/a/b/ package-lock.json" } };
    const cursor = { tool_name: "Shell", workspace_roots: [root], tool_input: { command: "echo x > dist/a.js" } };
    const codex = { tool_name: "shell", cwd: root, tool_input: { command: ["bash", "-lc", "rm package-lock.json"] } };
    for (const payload of [claude, cursor, codex]) assert.equal(guardDecision(root, config, payload, opts).allow, false, String(payload.tool_name));
  });
});

test("with --shell: safe commands, unprotected files and outside paths still pass", () => {
  withRepo((root) => {
    const opts = { shell: true };
    for (const command of ["npm test", "npm install", "git status", "echo x > src/a.ts", "rm /tmp/other.txt", "cat package-lock.json"]) {
      const d = guardDecision(root, config, { tool_name: "Bash", cwd: root, tool_input: { command } }, opts);
      assert.equal(d.allow, true, command);
    }
  });
});

test("with --shell: a relative path resolves from the payload cwd", () => {
  withRepo((root) => {
    const d = guardDecision(root, config, { tool_name: "Bash", cwd: path.join(root, "dist"), tool_input: { command: "rm app.js" } }, { shell: true });
    assert.equal(d.allow, false);
    assert.equal(d.blocked[0]?.file, "dist/app.js");
  });
});

test("with --shell: the reason never echoes the command", () => {
  withRepo((root) => {
    const d = guardDecision(root, config, { tool_name: "Bash", cwd: root, tool_input: { command: "echo SECRET-TOKEN > package-lock.json" } }, { shell: true });
    assert.equal(d.allow, false);
    assert.ok(!d.reason?.includes("SECRET-TOKEN"));
  });
});

test("with --shell: a malformed shell payload is allowed, not an error", () => {
  withRepo((root) => {
    const opts = { shell: true };
    for (const tool_input of [undefined, null, "rm x", {}, { command: 42 }, { command: [1, 2] }]) {
      assert.equal(guardDecision(root, config, { tool_name: "Bash", cwd: root, tool_input }, opts).allow, true);
    }
  });
});
