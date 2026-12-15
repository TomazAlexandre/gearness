import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig, parseConfig } from "../config.js";
import { guardDecision } from "../guard.js";
import { forceLanguage, localizeIn, msgIn, normalizeLanguage, PT } from "../i18n.js";
import { init } from "../init.js";
import { evaluate } from "../score.js";
import { substanceSignals } from "../rules.js";
import { NODE_PKG, read, TEST_ENV, tmpRepo, write } from "./helpers.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLI = path.join(ROOT, "dist", "cli.js");
const cli = (dir: string, args: string[], env: NodeJS.ProcessEnv = {}, input?: string) => {
  const r = spawnSync("node", [CLI, ...args, "--cwd", dir], { input, env: { ...TEST_ENV, ...env } });
  return { code: r.status, out: r.stdout.toString(), err: r.stderr.toString() };
};

describe("language selection", () => {
  it("accepts the usual spellings and nothing else", () => {
    for (const v of ["pt-BR", "pt", "pt_br", "PT-br", "pt-PT"]) assert.equal(normalizeLanguage(v), "pt-BR");
    for (const v of ["en", "EN", "en-US", "en_GB"]) assert.equal(normalizeLanguage(v), "en");
    for (const v of ["", "fr", "xx", undefined, 3]) assert.equal(normalizeLanguage(v), undefined);
  });

  it("harness.yaml validates `language`", () => {
    assert.equal(parseConfig("version: 1\nproject: {name: x}\nlanguage: pt-BR\n").config?.language, "pt-BR");
    assert.equal(parseConfig("version: 1\nproject: {name: x}\n").config?.language, undefined);
    assert.deepEqual(parseConfig("version: 1\nproject: {name: x}\nlanguage: klingon\n").errors, ["`language` must be en or pt-BR"]);
  });

  it("--lang, then GEARNESS_LANG, then harness.yaml decide the language; machine output stays English", () => {
    const dir = tmpRepo({ "package.json": NODE_PKG });
    init(dir, { language: "pt-BR" });
    assert.match(cli(dir, ["doctor"]).out, /Nota do harness/);
    assert.match(cli(dir, ["doctor"], { GEARNESS_LANG: "en" }).out, /Harness score/);
    assert.match(cli(dir, ["doctor", "--lang", "en"], { GEARNESS_LANG: "pt-BR" }).out, /Harness score/);
    const json = JSON.parse(cli(dir, ["lint", "--json"]).out);
    assert.ok(json.diagnostics.some((d: { message: string }) => /unfilled TODO\(gearness\) marker/.test(d.message)));
    const bad = cli(dir, ["doctor", "--lang", "xx"]);
    assert.equal(bad.code, 2);
    assert.match(bad.err, /--lang precisa ser um destes: en, pt-BR/);
  });
});

describe("init in Portuguese", () => {
  it("writes Portuguese files, records the language and scores exactly like English", () => {
    const pt = tmpRepo({ "package.json": NODE_PKG });
    const en = tmpRepo({ "package.json": NODE_PKG });
    init(pt, { language: "pt-BR" });
    init(en);
    assert.match(read(pt, "harness.yaml"), /^language: pt-BR$/m);
    assert.doesNotMatch(read(en, "harness.yaml"), /^language:/m);
    assert.match(read(pt, "AGENTS.md"), /^## Comandos$/m);
    assert.match(read(pt, "docs/ARCHITECTURE.md"), /^# Arquitetura/);
    assert.match(read(pt, "docs/STATUS.md"), /Foco atual/);
    assert.match(read(pt, ".github/workflows/gearness.yml"), /Gate da nota do harness/);
    const score = (dir: string) => evaluate(dir, loadConfig(dir).config!).score;
    assert.equal(score(pt), score(en));
  });

  it("init --lang pt-BR prints Portuguese and an English harness is untouched by the feature", () => {
    const dir = tmpRepo({ "package.json": NODE_PKG });
    const r = cli(dir, ["init", "--lang", "pt-BR"]);
    assert.equal(r.code, 0);
    assert.match(r.out, /Próximos passos/);
    const en = tmpRepo({ "package.json": NODE_PKG });
    assert.match(cli(en, ["init"]).out, /^Detected/m);
  });
});

describe("Portuguese messages", () => {
  it("every message the CLI prints has a Portuguese translation", () => {
    const keys = new Set<string>();
    for (const f of ["cli.ts", "check.ts", "guard.ts", "guard-check.ts"]) {
      const src = fs.readFileSync(path.join(ROOT, "src", f), "utf8");
      for (const m of src.matchAll(/\bmsg(?:In)?\((?:lang, )?("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)) keys.add(m[1].startsWith("'") ? m[1].slice(1, -1) : JSON.parse(m[1]));
    }
    // Keys built at run time: file actions, adapter states, install actions, pillar labels.
    for (const k of ["created", "overwritten", "kept", "would-create", "missing", "drifted", "unmanaged", "added", "updated", "unchanged", "removed", "manual"]) keys.add(k);
    for (const k of ["Context", "Verification", "Architecture", "Agent tooling", "Safety", "Feedback loop"]) keys.add(k);
    const missing = [...keys].filter((k) => PT[k] === undefined);
    assert.deepEqual(missing, []);
    assert.ok(keys.size > 150);
  });

  it("translates rule findings and hints, keeping the values inside them", () => {
    const cases: [string, RegExp][] = [
      ["3 unfilled TODO(gearness) marker(s)", /^3 marcador\(es\) TODO\(gearness\) não preenchido\(s\)$/],
      ["broken link to docs/X.md (renamed to docs/Y.md)", /^link quebrado para docs\/X\.md \(renomeado para docs\/Y\.md\)$/],
      ["imports ../db/pool (crosses src/ui/** ✗ src/db/**) - UI uses services", /^importa \.\.\/db\/pool \(atravessa src\/ui\/\*\* ✗ src\/db\/\*\*\) - UI uses services$/],
      ["commands.test: `npm run x`: package.json has no `x` script", /^commands\.test: `npm run x`: o package\.json não tem o script `x`$/],
      ["possible GitHub token", /^possível token do GitHub$/],
      ["pkg: no `test` script in package.json - agents will have no way to verify behavior", /^pkg: nenhum script `test` no package\.json/],
      ["run `gearness sync`", /^rode `gearness sync`$/],
    ];
    for (const [en, pt] of cases) assert.match(localizeIn("pt-BR", en), pt, en);
    assert.equal(localizeIn("pt-BR", "a message from a custom rule"), "a message from a custom rule");
    assert.equal(localizeIn("en", "3 unfilled TODO(gearness) marker(s)"), "3 unfilled TODO(gearness) marker(s)");
  });

  it("the guard answers the agent in the harness's language, and a forced language wins", () => {
    const dir = tmpRepo({ "package.json": NODE_PKG });
    const payload = { tool_name: "Write", tool_input: { file_path: path.join(dir, "package-lock.json") }, cwd: dir };
    const config = { ...loadConfigAfterInit(dir), protected: ["package-lock.json"] };
    assert.match(guardDecision(dir, config, payload).reason!, /é protegido pelo harness\.yaml/);
    forceLanguage("en");
    try {
      assert.match(guardDecision(dir, config, payload).reason!, /is protected by harness\.yaml/);
    } finally {
      forceLanguage(undefined);
    }
    assert.equal(msgIn("en", "gearness: {files} is protected by harness.yaml (protected: {globs}). Do not edit it: change the source it comes from, or ask the user to update `protected` if this really has to change.", { files: "a", globs: "a" }).startsWith("gearness: a is protected"), true);
  });

  it("the Claude Code hook gives feedback in Portuguese", () => {
    const dir = tmpRepo({ "package.json": NODE_PKG, "src/ui/page.ts": 'import x from "../db/pool";\n', "src/db/pool.ts": "export default 1;\n" });
    init(dir, { language: "pt-BR" });
    write(dir, "harness.yaml", read(dir, "harness.yaml").replace("boundaries: []", 'boundaries:\n  - from: "src/ui/**"\n    deny: ["src/db/**"]'));
    const r = cli(dir, ["check", "--hook", "claude"], {}, JSON.stringify({ tool_input: { file_path: "src/ui/page.ts" }, cwd: dir }));
    assert.equal(r.code, 2);
    assert.match(r.err, /esta mudança quebra as regras do harness/);
    assert.match(r.err, /importa \.\.\/db\/pool/);
  });
});

describe("rules understand Portuguese entry files", () => {
  it("a Portuguese rule counts as a stated rule", () => {
    const rule = (text: string) => substanceSignals(text, () => false).find((s) => s.id === "rules")!.ok;
    assert.equal(rule("Nunca edite código gerado."), true);
    assert.equal(rule("Evite dependências novas."), true);
    assert.equal(rule("Os testes ficam em src."), false);
    assert.equal(rule("Never edit generated code."), true);
  });
});

describe("ratchet add", () => {
  it("accepts `--fix lint` as written in the README, not only `--fix=lint`", () => {
    const dir = tmpRepo({ "package.json": NODE_PKG, "eslint.config.js": "export default [];\n" });
    init(dir);
    const r = cli(dir, ["ratchet", "add", "--fix", "lint", "--artifact", "eslint.config.js", "--failure", "agent imported the db from the UI"]);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /recorded R-001 \(lint → eslint\.config\.js\)/);
  });
});

function loadConfigAfterInit(dir: string) {
  init(dir, { language: "pt-BR" });
  return loadConfig(dir).config!;
}
