#!/usr/bin/env node
// Checks the package the way a user receives it, not the way the source tree looks:
//   1. `npm pack` the project and look inside the tarball (types shipped, tests and sources not).
//   2. Install that tarball into an empty project.
//   3. Type-check a consumer file under `--strict` (proves the .d.ts files are real, not `any`).
//   4. Import it at runtime and compare the exports with scripts/api-surface.json.
//   5. Run the packaged CLI (`gearness --version`).
//
// Usage:  node scripts/check-package.mjs            (after `npm run build`)
//         node scripts/check-package.mjs --update   (accept a deliberate change of the public API)
//
// The API snapshot is what makes semver enforceable: removing an export is a breaking change, adding one is a
// conscious decision, and both are caught here instead of by your users.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const repo = process.cwd();
const update = process.argv.includes("--update");
const win = process.platform === "win32";
const pkg = JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8"));
const snapshotFile = path.join(repo, "scripts", "api-surface.json");
const problems = [];
const fail = (msg) => problems.push(msg);

/** Runs a command. On Windows .cmd files need a shell, so arguments are quoted (temp paths can contain spaces). */
function run(cmd, args, cwd) {
  const quote = (a) => (win ? `"${a}"` : a);
  const r = spawnSync(win ? quote(cmd) : cmd, args.map(quote), { cwd, encoding: "utf8", shell: win });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`, stdout: r.stdout ?? "" };
}
const npm = win ? "npm.cmd" : "npm";
const tail = (s, n = 25) => s.trim().split("\n").slice(-n).join("\n");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gearness-pack-"));
try {
  // 1. The tarball ------------------------------------------------------------------------------------------------
  const packed = run(npm, ["pack", "--json", "--pack-destination", tmp], repo);
  if (!packed.ok) throw new Error(`npm pack failed:\n${tail(packed.out)}`);
  const start = packed.stdout.search(/\[\s*\{/);
  const info = JSON.parse(packed.stdout.slice(start))[0];
  const files = info.files.map((f) => f.path.replace(/\\/g, "/"));
  const has = (p) => files.includes(p);

  for (const required of ["package.json", "README.md", "dist/index.js", "dist/index.d.ts", "dist/cli.js", "schema/harness.schema.json"]) {
    if (!has(required)) fail(`the tarball is missing ${required}`);
  }
  for (const forbidden of [/^dist\/test\//, /^src\//, /^scripts\//, /^study\//, /^\.github\//, /^tsconfig/]) {
    const hit = files.find((f) => forbidden.test(f));
    if (hit) fail(`the tarball must not contain ${hit}`);
  }
  const tarball = path.join(tmp, info.filename);

  // 2. Install it into an empty project ---------------------------------------------------------------------------
  const consumer = path.join(tmp, "consumer");
  fs.mkdirSync(consumer);
  fs.writeFileSync(path.join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }));
  const installed = run(npm, ["install", tarball, "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error"], consumer);
  if (!installed.ok) throw new Error(`installing the tarball failed:\n${tail(installed.out)}`);

  // 3. Types: a strict consumer must compile, and the exports must not be `any` -------------------------------------
  fs.writeFileSync(
    path.join(consumer, "check.ts"),
    [
      'import * as gearness from "gearness";',
      'import { defineRule, loadConfig, matchesGlob } from "gearness";',
      'const typed: boolean = matchesGlob("a/b.ts", "a/**");',
      "// @ts-expect-error exported functions must be typed, not `any`",
      "matchesGlob(1, 2);",
      "type RuleInput = Parameters<typeof defineRule>[0];",
      "export const keep: [boolean, typeof loadConfig, RuleInput | undefined, typeof gearness] = [typed, loadConfig, undefined, gearness];",
      "",
    ].join("\n"),
  );
  const tsc = path.join(repo, "node_modules", ".bin", win ? "tsc.cmd" : "tsc");
  if (!fs.existsSync(tsc)) throw new Error("typescript is not installed here: run `npm ci` first");
  const compiled = run(tsc, ["--noEmit", "--strict", "--module", "nodenext", "--moduleResolution", "nodenext", "--target", "es2022", "--skipLibCheck", "check.ts"], consumer);
  if (!compiled.ok) fail(`a strict TypeScript consumer does not compile against the package types:\n${tail(compiled.out)}`);

  // 4. Runtime exports vs the API snapshot --------------------------------------------------------------------------
  fs.writeFileSync(
    path.join(consumer, "exports.mjs"),
    'import * as g from "gearness";\nconsole.log(JSON.stringify(Object.keys(g).sort()));\n',
  );
  const exported = run(process.execPath, ["exports.mjs"], consumer);
  if (!exported.ok) fail(`importing the package failed:\n${tail(exported.out)}`);
  else {
    const actual = JSON.parse(exported.stdout.trim().split("\n").pop());
    if (update) {
      fs.writeFileSync(snapshotFile, `${JSON.stringify(actual, null, 2)}\n`);
      console.log(`API snapshot updated: ${actual.length} exports (${path.relative(repo, snapshotFile)})`);
    } else if (!fs.existsSync(snapshotFile)) {
      fail("scripts/api-surface.json is missing: run `node scripts/check-package.mjs --update` once and commit it");
    } else {
      const expected = JSON.parse(fs.readFileSync(snapshotFile, "utf8"));
      const removed = expected.filter((n) => !actual.includes(n));
      const added = actual.filter((n) => !expected.includes(n));
      if (removed.length) fail(`BREAKING: public exports removed: ${removed.join(", ")}`);
      if (added.length) fail(`public exports added: ${added.join(", ")}. If intended, run \`node scripts/check-package.mjs --update\` and commit scripts/api-surface.json`);
    }
  }

  // 5. The packaged CLI runs ----------------------------------------------------------------------------------------
  const cli = run(process.execPath, [path.join(consumer, "node_modules", "gearness", "dist", "cli.js"), "--version"], consumer);
  if (!cli.ok) fail(`the packaged CLI does not run:\n${tail(cli.out)}`);
  else if (!cli.stdout.includes(pkg.version)) fail(`the packaged CLI reports "${cli.stdout.trim()}", expected ${pkg.version}`);
} catch (err) {
  fail(err instanceof Error ? err.message : String(err));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (problems.length) {
  console.error(`\ncheck-package: ${problems.length} problem(s)\n`);
  for (const p of problems) console.error(`  x ${p}\n`);
  process.exit(1);
}
if (!update) console.log(`check-package: ${pkg.name}@${pkg.version} OK (tarball contents, strict consumer types, API snapshot, packaged CLI)`);
