import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { init } from "../init.js";
import { allowedHosts, ciNpmInstalls, lockfileProblems, lockfileSources } from "../lockfile.js";
import { evaluate } from "../score.js";
import { NEEDS_GIT, NODE_PKG, TEST_ENV, tmpRepo, write } from "./helpers.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = path.join(ROOT, "dist", "cli.js");
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, stdio: "ignore" });

const npmLock = (...resolved: string[]) =>
  JSON.stringify(
    { name: "demo-app", lockfileVersion: 3, packages: Object.fromEntries(resolved.map((r, i) => [`node_modules/p${i}`, { version: "1.0.0", resolved: r, integrity: "sha512-x" }])) },
    null,
    2,
  );

describe("lockfile sources", () => {
  it("reads resolved URLs from npm, yarn and pnpm lockfiles", () => {
    assert.deepEqual(lockfileSources(npmLock("https://registry.npmjs.org/a/-/a-1.0.0.tgz"), "package-lock.json").map((s) => s.url), ["https://registry.npmjs.org/a/-/a-1.0.0.tgz"]);
    assert.deepEqual(lockfileSources('a@^1:\n  version "1.0.0"\n  resolved "https://registry.yarnpkg.com/a/-/a-1.0.0.tgz#abc"\n', "yarn.lock").map((s) => s.line), [3]);
    assert.deepEqual(lockfileSources("  /x@1.0.0:\n    resolution: {tarball: https://evil.example/x.tgz, integrity: sha512-x}\n", "pnpm-lock.yaml").map((s) => s.url), ["https://evil.example/x.tgz"]);
  });

  it("allows npm, the yarn mirror and the registries in .npmrc / .yarnrc.yml", () => {
    const dir = tmpRepo({ ".npmrc": "registry=https://npm.corp.example/\n@acme:registry=https://acme.example/npm/\n", ".yarnrc.yml": 'npmRegistryServer: "https://yarn.corp.example"\n' });
    assert.deepEqual([...allowedHosts(dir)].sort(), ["acme.example", "npm.corp.example", "registry.npmjs.org", "registry.yarnpkg.com", "yarn.corp.example"]);
  });

  it("flags http and unknown hosts as errors and git sources as warnings, one finding per host", () => {
    const dir = tmpRepo({
      "package-lock.json": npmLock(
        "https://registry.npmjs.org/a/-/a-1.0.0.tgz",
        "http://registry.npmjs.org/b/-/b-1.0.0.tgz",
        "https://evil.example/c.tgz",
        "https://evil.example/d.tgz",
        "git+ssh://git@github.com/acme/e.git#abc",
        "file:packages/f",
      ),
    });
    const f = lockfileProblems(dir, "package-lock.json");
    assert.equal(f.length, 3);
    assert.match(f[0].message, /^1 package\(s\) resolved over plain http from registry\.npmjs\.org$/);
    assert.match(f[1].message, /^2 package\(s\) resolved from evil\.example, which is not an allowed registry$/);
    assert.equal(f[1].severity, undefined, "the rule's severity (error)");
    assert.equal(f[2].severity, "warn");
    assert.equal(f[2].line, lockfileSources(npmLock("x", "x", "x", "x", "git+ssh://git@github.com/acme/e.git#abc"), "package-lock.json").at(-1)!.line);
  });

  it("the rule lowers the score and lint reports it; a clean lockfile changes nothing", () => {
    const dir = tmpRepo({ "package.json": NODE_PKG, "package-lock.json": npmLock("https://registry.npmjs.org/a/-/a-1.0.0.tgz") });
    init(dir);
    const clean = evaluate(dir, loadConfig(dir).config!);
    assert.equal(clean.results.find((r) => r.rule.id === "safety/lockfile-sources")!.diagnostics.length, 0);
    write(dir, "package-lock.json", npmLock("https://evil.example/a.tgz"));
    const bad = evaluate(dir, loadConfig(dir).config!);
    assert.equal(bad.results.find((r) => r.rule.id === "safety/lockfile-sources")!.diagnostics[0].severity, "error");
    assert.ok(bad.score < clean.score);
  });
});

describe("CI installs from the lockfile", () => {
  it("finds bare npm install in CI, and leaves npm ci, global and named installs alone", () => {
    const yml = ["      - run: npm ci", "      - run: npm install", "      - run: npm install -g npm@11", "      - run: npm i --no-audit", "      - run: npm install some-cli", "      # npm install", "      - run: cd web && npm install"].join("\n");
    assert.deepEqual(ciNpmInstalls(yml), [2, 4, 7]);
  });

  it("warns only when the repository has a package-lock.json", () => {
    const wf = "on: push\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm install\n      - run: npm test\n";
    const dir = tmpRepo({ "package.json": NODE_PKG, ".github/workflows/ci.yml": wf });
    init(dir, { ci: false });
    const rule = () => evaluate(dir, loadConfig(dir).config!).results.find((r) => r.rule.id === "safety/ci-installs-from-lockfile")!.diagnostics;
    assert.equal(rule().length, 0);
    write(dir, "package-lock.json", npmLock("https://registry.npmjs.org/a/-/a-1.0.0.tgz"));
    assert.deepEqual(rule().map((d) => [d.file, d.line]), [[".github/workflows/ci.yml", 6]]);
  });
});

describe("pre-commit", () => {
  it("blocks a commit whose lockfile resolves a package from an unknown host, in the harness language", NEEDS_GIT, () => {
    const dir = tmpRepo({ "package.json": NODE_PKG, "package-lock.json": npmLock("https://registry.npmjs.org/a/-/a-1.0.0.tgz") });
    init(dir, { language: "pt-BR" });
    git(dir, "init", "-q");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "init");
    write(dir, "package-lock.json", npmLock("https://evil.example/a.tgz"));
    write(dir, "package.json", JSON.stringify({ name: "demo-app", dependencies: { a: "1" } }));
    git(dir, "add", "package-lock.json", "package.json");
    const r = spawnSync("node", [CLI, "check", "--staged", "--cwd", dir], { cwd: dir, env: TEST_ENV });
    assert.equal(r.status, 1);
    assert.match(r.stdout.toString(), /baixado\(s\) de evil\.example, que não é um registry permitido/);
  });
});
