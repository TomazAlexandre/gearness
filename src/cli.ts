#!/usr/bin/env node
import path from "node:path";
import { adapterStatus, sync } from "./adapters.js";
import { GUARD_HOSTS, type GuardHost, runGuard } from "./guard.js";
import { runGuardCheck } from "./guard-check.js";
import { BADGE_END, BADGE_START, badgeMarkdown, badgeUrl, updateBadgeBlock } from "./badge.js";
import { AGENTS, type AgentId, CONFIG_FILE, type HarnessConfig, loadConfig, STACKS, type Stack } from "./config.js";
import { checkFiles, fileFromClaudeHook, hookFeedback } from "./check.js";
import { AGENT_PRESETS, loadHistory, loadTasks, newTask, RESULTS_DIR, runEval, trend } from "./eval.js";
import { type Comparison, compareWithBase } from "./compare.js";
import { applyFixes } from "./fix.js";
import { buildGraph, suggestBoundaries, toDot, toMermaid, violationEdges } from "./graph.js";
import YAML from "yaml";
import { xray } from "./xray.js";
import { applyLessons, findLessons, recordEvents, TELEMETRY_FILE } from "./learn.js";
import { toGithubAnnotations, toSarif } from "./formats.js";
import { install, INTEGRATIONS, type Integration } from "./install.js";
import { serve } from "./mcp.js";
import { init } from "./init.js";
import { configLanguage, forceLanguage, getLanguage, type Language, LANGUAGES, localize, msg, normalizeLanguage, ruleDescription, setLanguage, systemLanguage } from "./i18n.js";
import { REPO_URL, TOOL, VERSION } from "./meta.js";
import { loadExtraRules } from "./plugins.js";
import { addEntry, FIX_KINDS, type FixKind, loadRatchet } from "./ratchet.js";
import { type Diagnostic, PILLARS, RULES } from "./rules.js";
import { evaluateTree, type Report, type WorkspaceReport } from "./score.js";
import { color as c, GIT_MISSING, hasGit, posix } from "./util.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import readline from "node:readline/promises";

type Flags = Record<string, string | boolean>;

function parseArgs(argv: string[]): { positional: string[]; flags: Flags } {
  const positional: string[] = [];
  const flags: Flags = {};
  const BOOL = new Set(["strict", "apply", "include-tests", "write", "no-regress", "json", "fix", "ci", "force", "check", "dry-run", "markdown", "keep", "workspaces", "help", "version", "staged", "uninstall", "shell", "guard-shell"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split(/=(.*)/s, 2);
      if (k.startsWith("no-")) flags[k.slice(3)] = false;
      else if (v !== undefined) flags[k] = v;
      else if (!BOOL.has(k) && argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) flags[k] = argv[++i];
      else flags[k] = true;
    } else if (a === "-h") flags.help = true;
    else if (a === "-v") flags.version = true;
    else positional.push(a);
  }
  return { positional, flags };
}

const str = (f: Flags, k: string) => (typeof f[k] === "string" ? (f[k] as string) : undefined);

const HELP_EN = () => `${c.bold(TOOL)} ${VERSION} - harness engineering as code

${c.bold("Usage")}
  ${TOOL} <command> [options]

${c.bold("Commands")}
  init              Scaffold harness.yaml, AGENTS.md, docs, ratchet log, CI gate and agent adapters
  lint              Check the harness for problems (exit 1 on errors)
  doctor            Score the harness 0–100 by pillar and list the highest-impact fixes
  sync              Regenerate agent files (CLAUDE.md, Cursor, Copilot, …) from AGENTS.md
  ratchet add|list  Turn agent failures into durable guardrails / show the log
  check [files…]    Fast check of changed files (boundaries, secrets, docs) for hooks
  guard --host H    Refuse edits to 'protected' paths before they happen (hook for claude, cursor, codex; reads the payload on stdin)
  guard check PATH  Would the guard refuse an edit to PATH? (--command "<shell>" for a shell command; exit 1 if protected)
  install           Wire gearness into the agent loop: Claude Code hook, git pre-commit, MCP server
  mcp               Run the MCP server (stdio) so agents can query the harness
  boundaries suggest  Infer the layering your code already follows and lock it in (--write; --strict freezes the graph)
  learn             Turn mistakes agents repeat (from hooks and evals) into learned rules (--apply)
  context [path]    Context X-ray: what each agent loads for a path, with token cost and duplicates
  graph             Module dependency graph (Mermaid/DOT/JSON) with violations and cycles highlighted
  eval              Run eval tasks against an agent and measure the pass rate
  eval new <id>     Scaffold an eval task   eval list   List tasks   eval report   Pass-rate trend
  badge             Print a README badge with the current score   badge --write [file]   update it in place   badge --check   fail if stale
  rules             List all rules (built-in and custom)    explain <rule>   Explain a rule

${c.bold("Global")}  --cwd <dir>   --json   --lang <${LANGUAGES.join("|")}>   -h/--help   -v/--version

${c.bold("init")}     --name --description --stack <${STACKS.join("|")}>
           --agents <${AGENTS.join(",")}> --workspaces --no-ci --force --dry-run --lang <${LANGUAGES.join("|")}>
${c.bold("lint")}     --fix (regenerate drifted adapters)  --format <text|json|github|sarif>
${c.bold("doctor")}   --ci (exit 1 on errors or score < gates.minScore)  --min-score <n>  --markdown
           --base <git-ref> (diff with the base branch)  --no-regress (with --ci: fail if worse than base)
${c.bold("sync")}     --force (overwrite hand-written adapter files)  --check
${c.bold("ratchet add")}  --failure "<what happened>" --fix <${FIX_KINDS.join("|")}> --artifact <file> | --rule "<text>"  [--note]
${c.bold("check")}    [files…] | --staged | --hook claude (reads the hook payload on stdin)
${c.bold("graph")}    --format <mermaid|dot|json>  --markdown  --root <dir>  --include-tests
${c.bold("install")}  --only <${INTEGRATIONS.join(",")}>  --command "<how to run gearness>"  --uninstall  --guard-shell
${c.bold("eval")}     --agent <${Object.keys(AGENT_PRESETS).join("|")}|"cmd {prompt}">  --runs <n>  --parallel <n>
           --task <id,id>  --baseline <git-ref>  --min-pass-rate <0-1>  --keep
${c.bold("eval report")}  --last <n>  --markdown

Language: --lang, the GEARNESS_LANG variable, or \`language:\` in harness.yaml. Machine output (--json, SARIF, github) stays in English.
Docs: ${REPO_URL}
`;

const HELP_PT = () => `${c.bold(TOOL)} ${VERSION} - harness engineering como código

${c.bold("Uso")}
  ${TOOL} <comando> [opções]

${c.bold("Comandos")}
  init              Cria harness.yaml, AGENTS.md, docs, registro da catraca, gate de CI e adaptadores dos agentes
  lint              Procura problemas no harness (sai com 1 se houver erros)
  doctor            Dá uma nota de 0 a 100 por pilar e lista as correções de maior impacto
  sync              Regenera os arquivos dos agentes (CLAUDE.md, Cursor, Copilot, …) a partir do AGENTS.md
  ratchet add|list  Transforma falhas dos agentes em guardrails duradouros / mostra o histórico
  check [arquivos…] Checagem rápida dos arquivos alterados (fronteiras, segredos, docs) para hooks
  guard --host H    Recusa edições em caminhos 'protected' antes que aconteçam (hook para claude, cursor, codex; lê o payload no stdin)
  guard check CAM   O guard recusaria uma edição em CAM? (--command "<shell>" para um comando de shell; sai com 1 se estiver protegido)
  install           Liga o gearness ao trabalho do agente: hook do Claude Code, pre-commit do git, servidor MCP
  mcp               Roda o servidor MCP (stdio) para os agentes consultarem o harness
  boundaries suggest  Infere as camadas que o código já respeita e as trava (--write; --strict congela o grafo)
  learn             Transforma erros repetidos dos agentes (hooks e evals) em regras aprendidas (--apply)
  context [caminho] Raio-X de contexto: o que cada agente carrega para um caminho, com custo em tokens e duplicações
  graph             Grafo de dependências entre módulos (Mermaid/DOT/JSON) com violações e ciclos destacados
  eval              Roda tarefas de avaliação com um agente e mede a taxa de acerto
  eval new <id>     Cria uma tarefa   eval list   Lista as tarefas   eval report   Tendência da taxa de acerto
  badge             Mostra um badge com a nota para o README   badge --write [arquivo]   atualiza no lugar   badge --check   falha se estiver desatualizado
  rules             Lista as regras (nativas e customizadas)    explain <regra>   Explica uma regra

${c.bold("Globais")}  --cwd <pasta>   --json   --lang <${LANGUAGES.join("|")}>   -h/--help   -v/--version

${c.bold("init")}     --name --description --stack <${STACKS.join("|")}>
           --agents <${AGENTS.join(",")}> --workspaces --no-ci --force --dry-run --lang <${LANGUAGES.join("|")}>
${c.bold("lint")}     --fix (regenera adaptadores desatualizados)  --format <text|json|github|sarif>
${c.bold("doctor")}   --ci (sai com 1 se houver erros ou nota < gates.minScore)  --min-score <n>  --markdown
           --base <ref-git> (compara com a branch base)  --no-regress (com --ci: falha se piorou em relação à base)
${c.bold("sync")}     --force (sobrescreve adaptadores escritos à mão)  --check
${c.bold("ratchet add")}  --failure "<o que aconteceu>" --fix <${FIX_KINDS.join("|")}> --artifact <arquivo> | --rule "<texto>"  [--note]
${c.bold("check")}    [arquivos…] | --staged | --hook claude (lê o payload do hook no stdin)
${c.bold("graph")}    --format <mermaid|dot|json>  --markdown  --root <pasta>  --include-tests
${c.bold("install")}  --only <${INTEGRATIONS.join(",")}>  --command "<como rodar o gearness>"  --uninstall  --guard-shell
${c.bold("eval")}     --agent <${Object.keys(AGENT_PRESETS).join("|")}|"cmd {prompt}">  --runs <n>  --parallel <n>
           --task <id,id>  --baseline <ref-git>  --min-pass-rate <0-1>  --keep
${c.bold("eval report")}  --last <n>  --markdown

Idioma: --lang, a variável GEARNESS_LANG ou \`language:\` no harness.yaml. A saída para máquinas (--json, SARIF, github) continua em inglês.
Docs: ${REPO_URL}
`;

const help = () => (getLanguage() === "pt-BR" ? HELP_PT() : HELP_EN());

function requireConfig(cwd: string): HarnessConfig {
  const { config, errors } = loadConfig(cwd);
  if (!config) throw new UsageError(errors.map((e) => `${CONFIG_FILE}: ${localize(e)}`).join("\n"));
  return config;
}

class UsageError extends Error {}

const sevLabel = (s: Diagnostic["severity"]) => (s === "error" ? c.red(msg("error").padEnd(5)) : s === "warn" ? c.yellow(msg("warn ")) : c.blue(msg("info ")));
const prefix = (dir: string, file?: string) => (dir === "." ? file : file ? `${dir}/${file}` : dir);

function printDiagnostics(ds: Diagnostic[]): void {
  const byFile = new Map<string, Diagnostic[]>();
  for (const d of ds) byFile.set(d.file ?? msg("(repository)"), [...(byFile.get(d.file ?? msg("(repository)")) ?? []), d]);
  for (const [file, list] of byFile) {
    list.sort((a, b) => (a.line ?? Infinity) - (b.line ?? Infinity));
    console.log(c.bold(file));
    for (const d of list) {
      const loc = d.line ? c.gray(`:${d.line}`.padEnd(5)) : "     ";
      console.log(`  ${loc} ${sevLabel(d.severity)}  ${localize(d.message)}  ${c.gray(d.rule)}`);
      if (d.hint) console.log(`        ${c.gray("↳ " + localize(d.hint))}`);
    }
    console.log();
  }
}

/** Flattens diagnostics of all workspaces, prefixing file paths with the workspace dir. */
function allDiagnostics(tree: WorkspaceReport[]): Diagnostic[] {
  return tree.flatMap((w) =>
    w.report
      ? w.report.diagnostics.map((d) => ({ ...d, file: prefix(w.dir, d.file) }))
      : w.configErrors.map((m) => ({ rule: "config/valid", severity: "error" as const, message: m, file: prefix(w.dir, CONFIG_FILE) })),
  );
}

/** Asks for the language of a new harness: only in an interactive terminal, and only when the system speaks Portuguese. */
async function askLanguage(f: Flags): Promise<Language | undefined> {
  if (f["dry-run"] === true || !process.stdin.isTTY || !process.stdout.isTTY || systemLanguage() !== "pt-BR") return undefined;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question("Idioma do harness / Harness language? [pt-BR/en] (pt-BR): ")).trim();
    return answer ? normalizeLanguage(answer) ?? "pt-BR" : "pt-BR";
  } finally {
    rl.close();
  }
}

async function cmdInit(cwd: string, f: Flags, forced: Language | undefined): Promise<number> {
  const stack = str(f, "stack") as Stack | undefined;
  if (stack && !STACKS.includes(stack)) throw new UsageError(msg("--stack must be one of {list}", { list: STACKS.join(", ") }));
  const agents = str(f, "agents")?.split(",").map((s) => s.trim()) as AgentId[] | undefined;
  for (const a of agents ?? []) if (!AGENTS.includes(a)) throw new UsageError(msg('unknown agent "{agent}" (use {list})', { agent: a, list: AGENTS.join(", ") }));
  const language = forced ?? (await askLanguage(f));
  if (language) setLanguage(language);
  const r = init(cwd, {
    name: str(f, "name"),
    description: str(f, "description"),
    stack,
    agents,
    ci: f.ci !== false,
    force: f.force === true,
    dryRun: f["dry-run"] === true,
    workspaces: f.workspaces === true,
    language,
  });
  console.log(`${c.bold(msg("Detected"))}  stack=${c.cyan(r.config.stack)}  commands=${Object.keys(r.config.commands).join(", ") || c.yellow(msg("none"))}  agents=${r.config.agents.join(",")}`);
  if (r.workspaces.length) console.log(`${c.bold(msg("Workspaces"))} ${r.workspaces.join(", ")}`);
  console.log();
  const icon = { created: c.green("+"), overwritten: c.yellow("~"), kept: c.gray("="), "would-create": c.cyan("?") };
  for (const file of r.files) console.log(`  ${icon[file.action]} ${file.file} ${c.gray(msg(file.action))}`);
  if (r.imported.length) console.log(`\n${c.bold(msg("Imported"))} ${msg("existing instructions from {files} into {entry}", { files: r.imported.join(", "), entry: r.config.context.entry })}`);
  for (const n of r.notes) console.log(`${c.yellow(msg("note"))} ${localize(n)}`);
  console.log(`\n${c.bold(msg("Next"))}
  1. ${msg("Fill the {marker} markers in {entry} and docs/ - real project knowledge is the whole point.", { marker: c.cyan("TODO(gearness)"), entry: r.config.context.entry })}
  2. ${msg("Declare an architecture boundary in harness.yaml and create an eval task: {cmd}.", { cmd: c.cyan(`${TOOL} eval new <id>`) })}
  3. ${msg("{cmd} so agents get feedback while they work (Claude Code hook, pre-commit, MCP).", { cmd: c.cyan(`${TOOL} install`) })}
  4. ${msg("{doctor} for your score. When an agent repeats a mistake: {ratchet}.", { doctor: c.cyan(`${TOOL} doctor`), ratchet: c.cyan(`${TOOL} ratchet add`) })}`);
  return 0;
}

async function cmdLint(cwd: string, f: Flags): Promise<number> {
  const config = requireConfig(cwd);
  if (f.fix) {
    for (const r of sync(cwd, config).filter((r) => r.action === "written")) console.log(`${c.green(msg("fixed"))} ${msg("regenerated {file}", { file: r.file ?? "" })}`);
  }
  let tree = await evaluateTree(cwd, config);
  if (f.fix) {
    const fixed = applyFixes(cwd, allDiagnostics(tree));
    for (const file of fixed) console.log(`${c.green(msg("fixed"))} ${msg("updated renamed paths in {file}", { file })}`);
    if (fixed.length) {
      // Docs changed: adapters copied from the entry file must follow.
      for (const r of sync(cwd, config).filter((r) => r.action === "written")) console.log(`${c.green(msg("fixed"))} ${msg("regenerated {file}", { file: r.file ?? "" })}`);
      tree = await evaluateTree(cwd, config);
    }
    for (const w of tree.slice(1))
      if (w.config) for (const r of sync(path.join(cwd, w.dir), w.config).filter((r) => r.action === "written")) console.log(`${c.green(msg("fixed"))} ${msg("regenerated {file}", { file: `${w.dir}/${r.file}` })}`);
    tree = await evaluateTree(cwd, config);
  }
  const ds = allDiagnostics(tree);
  const errors = ds.filter((d) => d.severity === "error").length;
  const warnings = ds.filter((d) => d.severity === "warn").length;
  const format = str(f, "format") ?? (f.json ? "json" : "text");
  if (!["text", "json", "github", "sarif"].includes(format)) throw new UsageError(msg("--format must be text, json, github or sarif"));
  if (format === "json") return console.log(JSON.stringify({ errors, warnings, diagnostics: ds }, null, 2)), errors ? 1 : 0;
  if (format === "sarif") {
    const extra = (await Promise.all(tree.filter((w) => w.config).map((w) => loadExtraRules(path.join(cwd, w.dir), w.config!)))).flat();
    return console.log(JSON.stringify(toSarif(ds, [...RULES, ...extra]), null, 2)), errors ? 1 : 0;
  }
  if (format === "github") {
    if (ds.length) console.log(toGithubAnnotations(ds));
    console.log(`gearness: ${errors} error(s), ${warnings} warning(s), ${ds.length - errors - warnings} info`);
    return errors ? 1 : 0;
  }
  if (!ds.length) return console.log(c.green(msg("✓ harness is clean"))), 0;
  printDiagnostics(ds);
  const info = ds.length - errors - warnings;
  console.log(`${errors ? c.red(msg("✖ {n} error(s)", { n: errors })) : c.green(msg("✓ 0 errors"))}, ${msg("{n} warning(s), {info} info", { n: warnings, info })}`);
  return errors ? 1 : 0;
}

const PILLAR_LABEL: Record<string, string> = {
  context: "Context",
  commands: "Verification",
  architecture: "Architecture",
  tooling: "Agent tooling",
  safety: "Safety",
  feedback: "Feedback loop",
};
const pillarLabel = (p: string) => msg(PILLAR_LABEL[p] ?? p);

const pillarEntries = (r: Report) => PILLARS.filter((p) => r.pillars[p]).map((p) => [p, r.pillars[p]] as const);

function bar(ratio: number, width = 20): string {
  const n = Math.round(ratio * width);
  const paint = ratio >= 0.75 ? c.green : ratio >= 0.5 ? c.yellow : c.red;
  return paint("█".repeat(n)) + c.gray("░".repeat(width - n));
}

function topGaps(r: Report, n = 5) {
  return r.results
    .filter((x) => x.diagnostics.length)
    .sort((a, b) => b.rule.weight - b.earned - (a.rule.weight - a.earned))
    .slice(0, n);
}

function printReport(cwd: string, config: HarnessConfig, r: Report): void {
  const paint = r.score >= 75 ? c.green : r.score >= 50 ? c.yellow : c.red;
  console.log(`\n  ${c.bold(msg("Harness score"))}  ${paint(c.bold(`${r.score}/100`))}  ${msg("grade")} ${paint(r.grade)}   ${c.gray(`(${config.project.name})`)}`);
  if (r.cap) console.log(`  ${c.yellow(msg("capped at {max}: {reason} (would be {uncapped} without the cap)", { max: r.cap.max, reason: localize(r.cap.reason), uncapped: r.cap.uncapped }))}`);
  console.log("");
  const entries = pillarEntries(r);
  const width = Math.max(14, ...entries.map(([p]) => pillarLabel(p).length + 1));
  for (const [p, v] of entries) {
    const ratio = v!.total ? v!.earned / v!.total : 1;
    console.log(`  ${pillarLabel(p).padEnd(width)} ${bar(ratio)} ${String(Math.round(ratio * 100)).padStart(3)}%`);
  }
  const gaps = topGaps(r);
  if (gaps.length) {
    console.log(`\n  ${c.bold(msg("Highest-impact fixes"))}`);
    gaps.forEach((g, i) => {
      const d = g.diagnostics[0];
      const more = g.diagnostics.length > 1 ? c.gray(` ${msg("(+{n} more)", { n: g.diagnostics.length - 1 })}`) : "";
      console.log(`  ${i + 1}. ${c.gray(`+${(g.rule.weight - g.earned).toFixed(1)} pts`)} ${localize(d.message)}${d.file ? c.gray(` - ${d.file}`) : ""}${more}`);
      if (d.hint) console.log(`     ${c.gray("↳ " + localize(d.hint))}`);
    });
  } else console.log(`\n  ${c.green(msg("Nothing to fix. Keep ratcheting."))}`);
  const statuses = adapterStatus(cwd, config);
  console.log(`\n  ${c.bold(msg("Agents"))}  ${statuses.map((s) => `${s.agent} ${s.state === "in-sync" || s.state === "native" ? c.green("✓") : c.yellow(msg(s.state))}`).join("   ")}\n`);
}

function markdownReport(tree: WorkspaceReport[], cmp?: Comparison): string {
  const root = tree[0].report!;
  const emoji = (s: number) => (s >= 75 ? "🟢" : s >= 50 ? "🟡" : "🔴");
  const lines = [`## ${emoji(root.score)} ${msg("Harness score: {score}/100 ({grade})", { score: root.score, grade: root.grade })}`, ""];
  if (root.cap) lines.push(`> ${msg("Capped at {max}: {reason} (would be {uncapped} without the cap).", { max: root.cap.max, reason: localize(root.cap.reason), uncapped: root.cap.uncapped })}`, "");
  if (cmp) {
    const d = cmp.delta === null ? msg("new harness") : cmp.delta > 0 ? `**+${cmp.delta}** ⬆️` : cmp.delta < 0 ? `**${cmp.delta}** ⬇️` : "±0";
    lines.push(
      msg("Compared with {ref}: {base} → {score} ({delta}) · {introduced} new finding(s) · {resolved} resolved", {
        ref: `\`${cmp.ref}\``,
        base: cmp.baseScore ?? "-",
        score: cmp.score,
        delta: d,
        introduced: cmp.introduced.length,
        resolved: cmp.resolved.length,
      }),
      "",
    );
    const intro = cmp.introduced.filter((x) => x.severity !== "info");
    if (intro.length) {
      lines.push(`**${msg("Introduced by this change")}**`, "");
      for (const x of intro.slice(0, 15)) lines.push(`- ${x.severity === "error" ? "❌" : "⚠️"} \`${x.file ?? ""}${x.line ? `:${x.line}` : ""}\` ${localize(x.message)} <sub>${x.rule}</sub>`);
      lines.push("");
    }
  }
  lines.push(`| ${msg("Pillar")} | ${msg("Score")} |`, "|---|---|");
  for (const [p, v] of pillarEntries(root)) lines.push(`| ${pillarLabel(p)} | ${Math.round((v!.total ? v!.earned / v!.total : 1) * 100)}% |`);
  if (tree.length > 1) {
    lines.push("", `| ${msg("Workspace")} | ${msg("Score")} | ${msg("Errors")} |`, "|---|---|---|");
    for (const w of tree) lines.push(`| \`${w.dir}\` | ${w.report ? `${w.report.score} (${w.report.grade})` : msg("invalid config")} | ${w.report?.errors ?? "-"} |`);
  }
  const gaps = topGaps(root);
  if (gaps.length) {
    lines.push("", `**${msg("Highest-impact fixes")}**`, "");
    for (const g of gaps) {
      const d = g.diagnostics[0];
      lines.push(`- **+${(g.rule.weight - g.earned).toFixed(1)} pts** ${localize(d.message)}${d.file ? ` - \`${d.file}\`` : ""} <sub>${g.rule.id}</sub>`);
    }
  }
  const errs = allDiagnostics(tree).filter((d) => d.severity === "error");
  if (errs.length) {
    lines.push("", `<details><summary>${msg("{n} error(s)", { n: errs.length })}</summary>`, "");
    for (const d of errs) lines.push(`- \`${d.file ?? ""}${d.line ? `:${d.line}` : ""}\` ${localize(d.message)} <sub>${d.rule}</sub>`);
    lines.push("", "</details>");
  }
  lines.push("", `<sub>${msg("Generated by {link}", { link: `[gearness](${REPO_URL})` })}</sub>`);
  return lines.join("\n");
}

async function cmdDoctor(cwd: string, f: Flags): Promise<number> {
  const config = requireConfig(cwd);
  const tree = await evaluateTree(cwd, config);
  const r = tree[0].report!;
  const min = str(f, "min-score") ? Number(str(f, "min-score")) : config.gates.minScore;
  // Failures are reported in English inside --json (machine output) and translated for people.
  const failures: string[] = [];
  const baseRef = str(f, "base");
  const cmp = baseRef ? await compareWithBase(cwd, baseRef, tree) : undefined;
  if (cmp && f["no-regress"]) {
    if (cmp.delta !== null && cmp.delta < 0) failures.push(`score dropped ${cmp.baseScore} → ${cmp.score} vs ${cmp.ref}`);
    const newErrors = cmp.introduced.filter((d) => d.severity === "error").length;
    if (newErrors) failures.push(`${newErrors} new error(s) vs ${cmp.ref}`);
  }
  for (const w of tree) {
    const where = w.dir === "." ? "" : ` in ${w.dir}`;
    if (!w.report) failures.push(`invalid ${CONFIG_FILE}${where}`);
    else {
      const wmin = w.dir === "." ? min : w.config!.gates.minScore;
      if (w.report.errors) failures.push(`${w.report.errors} error(s)${where}`);
      if (w.report.score < wmin) failures.push(`score ${w.report.score} < minScore ${wmin}${where}`);
    }
  }
  if (f.json) {
    console.log(
      JSON.stringify(
        {
          score: r.score,
          grade: r.grade,
          minScore: min,
          pillars: r.pillars,
          errors: r.errors,
          warnings: r.warnings,
          diagnostics: r.diagnostics,
          workspaces: tree.slice(1).map((w) => ({ dir: w.dir, score: w.report?.score ?? null, grade: w.report?.grade ?? null, errors: w.report?.errors ?? null, configErrors: w.configErrors })),
          gate: { passed: failures.length === 0, failures },
          ...(cmp ? { comparison: { ref: cmp.ref, baseScore: cmp.baseScore, delta: cmp.delta, introduced: cmp.introduced, resolved: cmp.resolved } } : {}),
        },
        null,
        2,
      ),
    );
  } else if (f.markdown) {
    console.log(markdownReport(tree, cmp));
  } else {
    printReport(cwd, config, r);
    if (cmp) {
      const d = cmp.delta === null ? c.cyan(msg("new harness")) : cmp.delta > 0 ? c.green(`+${cmp.delta}`) : cmp.delta < 0 ? c.red(String(cmp.delta)) : c.gray("±0");
      console.log(`  ${c.bold(msg("vs {ref}", { ref: cmp.ref }))}  ${cmp.baseScore ?? "-"} → ${cmp.score} (${d})   ${c.red(msg("{n} new", { n: cmp.introduced.length }))}  ${c.green(msg("{n} resolved", { n: cmp.resolved.length }))}`);
      for (const x of cmp.introduced.filter((x) => x.severity !== "info").slice(0, 8)) console.log(`    ${sevLabel(x.severity)} ${x.file ?? ""}${x.line ? `:${x.line}` : ""} ${localize(x.message)}`);
      console.log();
    }
    if (tree.length > 1) {
      console.log(`  ${c.bold(msg("Workspaces"))}`);
      for (const w of tree.slice(1)) {
        const s = w.report ? `${String(w.report.score).padStart(3)}/100 ${w.report.grade}` : c.red(msg("invalid harness.yaml"));
        const e = w.report?.errors ? c.red(` ${msg("{n} error(s)", { n: w.report.errors })}`) : "";
        console.log(`  ${w.dir.padEnd(28)} ${s}${e}`);
      }
      console.log();
    }
  }
  if (f.ci) {
    if (failures.length) {
      if (!f.json && !f.markdown) console.error(c.red(msg("✖ gate failed: {failures}. Run `{tool} lint` for details.", { failures: failures.map(localize).join("; "), tool: TOOL })));
      return 1;
    }
    if (!f.json && !f.markdown) console.log(c.green(msg("✓ gate passed (score {score} ≥ {min})", { score: r.score, min })));
  }
  return 0;
}

function cmdSync(cwd: string, f: Flags): number {
  const config = requireConfig(cwd);
  if (f.check) {
    const bad = adapterStatus(cwd, config).filter((s) => s.state === "missing" || s.state === "drifted");
    for (const s of bad) console.log(`${c.red(msg(s.state))} ${s.file}`);
    if (!bad.length) console.log(c.green(msg("✓ adapters in sync")));
    return bad.length ? 1 : 0;
  }
  let skipped = 0;
  for (const r of sync(cwd, config, { force: f.force === true })) {
    if (r.action === "native") console.log(`  ${c.gray("·")} ${r.agent} ${c.gray(msg("reads {entry} natively", { entry: config.context.entry }))}`);
    else if (r.action === "written") console.log(`  ${c.green("+")} ${r.file} ${c.gray(r.agent)}`);
    else if (r.action === "unchanged") console.log(`  ${c.gray("=")} ${r.file} ${c.gray(msg("up to date"))}`);
    else if (r.action === "skipped-unmanaged") {
      skipped++;
      console.log(`  ${c.yellow("!")} ${r.file} ${c.yellow(msg("is hand-written; merge it into the entry file, then use --force"))}`);
    } else console.log(`  ${c.red("✖")} ${msg("{entry} not found", { entry: config.context.entry })}`);
  }
  return skipped ? 1 : 0;
}

function cmdRatchet(cwd: string, sub: string | undefined, f: Flags, arg?: string): number {
  const config = requireConfig(cwd);
  if (sub === "list" || sub === undefined) {
    const log = loadRatchet(cwd);
    if (f.json) return console.log(JSON.stringify(log, null, 2)), 0;
    if (log.error) return console.error(c.red(localize(log.error))), 1;
    if (!log.entries.length) return console.log(msg("No entries yet. Record one with {cmd}.", { cmd: c.cyan(`${TOOL} ratchet add`) })), 0;
    for (const e of log.entries) {
      console.log(`${c.bold(e.id)} ${c.gray(e.date)}  ${c.magenta(e.fix.padEnd(4))}  ${e.failure}`);
      console.log(`       ${c.gray("→ " + e.artifact)}${e.rule ? c.gray(`: ${e.rule}`) : ""}`);
    }
    const mech = log.entries.filter((e) => e.fix !== "doc").length;
    console.log(`\n${msg("{n} entries, {mech} mechanical ({pct}%).", { n: log.entries.length, mech, pct: Math.round((mech / log.entries.length) * 100) })} ${c.gray(msg("Mechanical guardrails beat written rules."))}`);
    return 0;
  }
  if (sub !== "add") throw new UsageError(msg('unknown ratchet subcommand "{sub}" (use add or list)', { sub }));
  const failure = str(f, "failure");
  // `--fix` is also `lint --fix` (no value), so `ratchet add --fix lint` arrives as --fix plus a loose "lint".
  const fix = (str(f, "fix") ?? (f.fix === true && arg && FIX_KINDS.includes(arg as FixKind) ? arg : undefined)) as FixKind | undefined;
  if (!failure || !fix) throw new UsageError(msg('usage: {tool} ratchet add --failure "<what went wrong>" --fix <{kinds}> [--artifact <file> | --rule "<text>"]', { tool: TOOL, kinds: FIX_KINDS.join("|") }));
  if (!FIX_KINDS.includes(fix)) throw new UsageError(msg("--fix must be one of {list}", { list: FIX_KINDS.join(", ") }));
  const entry = addEntry(cwd, config.context.entry, { failure, fix, artifact: str(f, "artifact"), rule: str(f, "rule"), note: str(f, "note") });
  console.log(`${c.green("✓")} ${msg("recorded {id} ({fix} → {artifact})", { id: c.bold(entry.id), fix: entry.fix, artifact: entry.artifact })}`);
  if (fix === "doc") {
    sync(cwd, config);
    console.log(`  ${msg("rule added to {entry} and agent adapters re-synced", { entry: config.context.entry })}`);
    console.log(c.gray(`  ${msg("tip: if this rule can be checked by a linter or test, do that instead - agents can ignore prose, not CI.")}`));
  }
  return 0;
}

async function cmdEval(cwd: string, sub: string | undefined, arg: string | undefined, f: Flags): Promise<number> {
  const config = requireConfig(cwd);
  if (sub === "new") {
    if (!arg) throw new UsageError(msg("usage: {tool} eval new <task-id>", { tool: TOOL }));
    const file = newTask(cwd, config, arg);
    console.log(`${c.green("+")} ${file}\n  ${msg("Write a realistic prompt and a check command that only passes when the task is done right.")}`);
    return 0;
  }
  if (sub === "list") {
    const { tasks, errors } = loadTasks(cwd, config);
    if (f.json) return console.log(JSON.stringify({ tasks, errors }, null, 2)), errors.length ? 1 : 0;
    for (const t of tasks) console.log(`${c.bold(t.id.padEnd(28))} ${c.gray(t.file)}  check: ${t.check.trim().split("\n")[0]}${t.check.trim().includes("\n") ? " …" : ""}`);
    for (const e of errors) console.log(`${c.red(msg("error"))} ${e}`);
    if (!tasks.length && !errors.length) console.log(msg("No tasks yet. Create one with {cmd}.", { cmd: c.cyan(`${TOOL} eval new <id>`) }));
    return errors.length ? 1 : 0;
  }
  if (sub === "report") return evalReport(cwd, f);
  if (sub !== undefined && sub !== "run") throw new UsageError(msg('unknown eval subcommand "{sub}" (use run, new, list or report)', { sub }));
  const runs = str(f, "runs") ? Number(str(f, "runs")) : 1;
  if (!Number.isInteger(runs) || runs < 1) throw new UsageError(msg("--runs must be a positive integer"));
  const parallel = str(f, "parallel") ? Number(str(f, "parallel")) : 1;
  if (!Number.isInteger(parallel) || parallel < 1) throw new UsageError(msg("--parallel must be a positive integer"));
  const summary = await runEval(cwd, config, {
    runs,
    parallel,
    tasks: str(f, "task")?.split(",").map((s) => s.trim()),
    agent: str(f, "agent"),
    baseline: str(f, "baseline"),
    keep: f.keep === true,
    onProgress: f.json ? undefined : (m) => console.error(c.gray(m)),
  });
  if (f.json) console.log(JSON.stringify(summary, null, 2));
  else {
    const [cur, base] = summary.variants;
    console.log(`\n  ${c.bold("Eval")}  agent=${summary.agent}  runs/task=${runs}\n`);
    const ids = [...new Set(summary.runs.map((r) => r.task))];
    const rate = (task: string, v: string) => {
      const rs = summary.runs.filter((r) => r.task === task && r.variant === v);
      return { p: rs.filter((r) => r.passed).length, n: rs.length };
    };
    console.log(`  ${msg("task").padEnd(28)} ${msg("current").padEnd(10)}${base ? `${base.name.slice(0, 12).padEnd(14)}Δ` : ""}`);
    for (const id of ids) {
      const a = rate(id, cur.name);
      const cell = (x: { p: number; n: number }) => (x.p === x.n ? c.green : x.p ? c.yellow : c.red)(`${x.p}/${x.n}`.padEnd(10));
      let line = `  ${id.padEnd(28)} ${cell(a)}`;
      if (base) {
        const b = rate(id, base.name);
        const d = Math.round((a.p / a.n - b.p / b.n) * 100);
        line += `${cell(b)}    ${d > 0 ? c.green(`+${d}%`) : d < 0 ? c.red(`${d}%`) : c.gray("0%")}`;
      }
      console.log(line);
    }
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    const delta = base ? Math.round((cur.passRate - base.passRate) * 100) : 0;
    const deltaText = delta > 0 ? c.green(`+${delta} pp`) : delta < 0 ? c.red(`${delta} pp`) : c.gray("±0 pp");
    console.log(`\n  ${c.bold(msg("Pass rate"))}  ${msg("current")} ${pct(cur.passRate)}${base ? `   ${base.name} ${pct(base.passRate)}   Δ ${deltaText}` : ""}`);
    const fails = summary.runs.filter((r) => !r.passed && r.variant === cur.name);
    if (fails.length) {
      console.log(`\n  ${c.bold(msg("Failures"))} ${c.gray(msg("(current harness)"))}`);
      for (const r of fails.slice(0, 8)) console.log(`  ${c.red("✗")} ${msg("{task} run {run}: {reason}", { task: r.task, run: r.run, reason: r.reason ?? "" })}`);
    }
    console.log(c.gray(`\n  ${msg("Full results in {dir}/. Agents are nondeterministic: use --runs 3+ before drawing conclusions.", { dir: RESULTS_DIR })}\n`));
  }
  const min = str(f, "min-pass-rate");
  if (min !== undefined && summary.variants[0].passRate < Number(min)) {
    if (!f.json) console.error(c.red(msg("✖ pass rate {rate}% < {min}%", { rate: Math.round(summary.variants[0].passRate * 100), min: Math.round(Number(min) * 100) })));
    return 1;
  }
  return 0;
}

function evalReport(cwd: string, f: Flags): number {
  const last = str(f, "last") ? Number(str(f, "last")) : 10;
  const history = loadHistory(cwd, last);
  if (!history.length) return console.log(msg("No results in {dir}/ yet. Run `{tool} eval` first.", { dir: RESULTS_DIR, tool: TOOL })), 0;
  const { tasks, rows } = trend(history);
  const pct = (x: number | null) => (x === null ? "-" : `${Math.round(x * 100)}%`);
  if (f.json) return console.log(JSON.stringify({ tasks, rows }, null, 2)), 0;
  if (f.markdown) {
    const lines = [`## ${msg("Eval trend (last {n} runs)", { n: rows.length })}`, "", `| ${msg("Date")} | ${msg("Agent")} | ${msg("Overall")} | ${tasks.join(" | ")} |`, `|---|---|---|${tasks.map(() => "---|").join("")}`];
    for (const r of rows) lines.push(`| ${r.date.slice(0, 16).replace("T", " ")} | ${r.agent} | **${pct(r.overall)}** | ${tasks.map((t) => pct(r.rates[t])).join(" | ")} |`);
    return console.log(lines.join("\n")), 0;
  }
  console.log(`\n  ${c.bold(msg("Eval trend"))} ${c.gray(msg("(last {n} runs, current harness)", { n: rows.length }))}\n`);
  const spark = (vals: (number | null)[]) => vals.map((v) => (v === null ? c.gray("·") : "▁▂▃▄▅▆▇█"[Math.min(7, Math.round(v * 7))])).join("");
  console.log(`  ${msg("overall").padEnd(28)} ${spark(rows.map((r) => r.overall))}  ${pct(rows[rows.length - 1].overall)}`);
  for (const t of tasks) console.log(`  ${t.padEnd(28)} ${spark(rows.map((r) => r.rates[t]))}  ${pct(rows[rows.length - 1].rates[t])}`);
  const first = rows[0].overall;
  const lastRate = rows[rows.length - 1].overall;
  const d = Math.round((lastRate - first) * 100);
  console.log(`\n  ${rows.length > 1 ? `${msg("Since {date}:", { date: rows[0].date.slice(0, 10) })} ${d > 0 ? c.green(`+${d} pp`) : d < 0 ? c.red(`${d} pp`) : "±0 pp"}` : msg("Run more evals to see a trend.")}\n`);
  return 0;
}

async function cmdCheck(cwd: string, files: string[], f: Flags): Promise<number> {
  const hook = str(f, "hook");
  if (hook !== undefined && hook !== "claude") throw new UsageError(msg("--hook supports: claude"));
  let root = cwd;
  if (hook === "claude") {
    // Claude Code PostToolUse: payload on stdin; exit 2 feeds stderr back to the agent.
    let payload: { cwd?: string } = {};
    try {
      payload = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
    } catch {
      return 0; // never block the agent because of a malformed payload
    }
    const file = fileFromClaudeHook(payload);
    if (!file) return 0;
    root = path.resolve(str(f, "cwd") ?? payload.cwd ?? cwd);
    const rel = path.relative(root, path.resolve(root, file));
    if (rel.startsWith("..") || path.isAbsolute(rel)) return 0;
    const results = checkFiles(root, [rel], { autoSync: true });
    if (!results.some((r) => r.diagnostics.some((d) => d.severity === "error"))) return 0;
    for (const r of results) recordEvents(r.root, "claude-hook", r.diagnostics.filter((d) => d.severity === "error"));
    console.error(hookFeedback(results.map((r) => ({ ...r, diagnostics: r.diagnostics.filter((d) => d.severity === "error") })), root));
    return 2;
  }
  let list = files;
  if (f.staged) {
    if (!hasGit()) throw new UsageError(msg("--staged needs git: {why}", { why: GIT_MISSING }));
    try {
      list = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], { cwd }).toString().split("\0").filter(Boolean);
    } catch {
      throw new UsageError(msg("--staged needs a git repository"));
    }
  }
  if (!list.length) return console.log(c.gray(msg("nothing to check"))), 0;
  const results = checkFiles(root, list, { autoSync: false, staged: f.staged === true });
  if (f.staged) for (const r of results) recordEvents(r.root, "pre-commit", r.diagnostics.filter((d) => d.severity === "error"));
  const ds = results.flatMap((r) => r.diagnostics.map((d) => ({ ...d, file: posix(path.relative(root, path.join(r.root, d.file ?? ""))) })));
  if (f.json) return console.log(JSON.stringify({ checked: list.length, diagnostics: ds }, null, 2)), ds.some((d) => d.severity === "error") ? 1 : 0;
  if (!ds.length) return console.log(c.green(msg("✓ {n} file(s) pass the harness checks", { n: list.length }))), 0;
  printDiagnostics(ds);
  const errors = ds.filter((d) => d.severity === "error").length;
  if (errors) console.error(c.red(msg("✖ {n} error(s) - commit blocked by the harness", { n: errors })));
  return errors ? 1 : 0;
}

/** `gearness guard check <path...>`: would the guard refuse an edit to these paths, and why? Exit 1 if any is protected. */
function cmdGuardCheck(cwd: string, files: string[], f: Parameters<typeof cmdGuard>[1]): number {
  const r = runGuardCheck(cwd, files, Boolean(f.json), str(f, "command"));
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r.code;
}

/** Agent hook: answers on stdout in the host's own format. Exits 0 always: a guard problem must never stop an agent. */
function cmdGuard(cwd: string, f: Flags): number {
  const host = str(f, "host");
  if (!host || !GUARD_HOSTS.includes(host as GuardHost)) throw new UsageError(msg("--host is required and accepts: {list}", { list: GUARD_HOSTS.join(", ") }));
  let input = "";
  try {
    input = fs.readFileSync(0, "utf8");
  } catch {
    /* no stdin: treated as an empty payload, which is allowed */
  }
  process.stdout.write(runGuard(host as GuardHost, input, cwd, { shell: f.shell === true }));
  return 0;
}

function cmdInstall(cwd: string, f: Flags): number {
  const config = requireConfig(cwd);
  const only = str(f, "only")?.split(",").map((s) => s.trim()) as Integration[] | undefined;
  for (const o of only ?? []) if (!INTEGRATIONS.includes(o)) throw new UsageError(msg("--only accepts {list}", { list: INTEGRATIONS.join(", ") }));
  const actions = install(cwd, config, { only, command: str(f, "command"), remove: f.uninstall === true, shell: f["guard-shell"] === true });
  const icon = { added: c.green("+"), updated: c.yellow("~"), unchanged: c.gray("="), removed: c.red("-"), manual: c.yellow("!") };
  for (const a of actions) {
    console.log(`  ${icon[a.action]} ${a.integration.padEnd(7)} ${a.file} ${c.gray(msg(a.action))}`);
    if (a.note) console.log(localize(a.note).split("\n").map((l) => `      ${l}`).join("\n"));
  }
  if (f.uninstall !== true)
    console.log(`\n  ${c.bold(msg("What this does"))}
  claude  ${msg("every edit by Claude Code is checked; violations go straight back to the agent to fix")}
  git     ${msg("staged files are checked before each commit, for humans and agents alike")}
  mcp     ${msg("agents can ask the harness: overview, verify commands, can-I-import, check my files")}
  ${c.gray(msg("Commit .claude/settings.json and the MCP files so the whole team gets them."))}`);
  return 0;
}

async function cmdExplain(cwd: string, id: string | undefined, f: Flags): Promise<number> {
  if (!id) throw new UsageError(msg("usage: {tool} explain <rule-id>   (see `{tool} rules`)", { tool: TOOL }));
  const { config } = loadConfig(cwd);
  const extra = config ? await loadExtraRules(cwd, config) : [];
  const rule = [...RULES, ...extra].find((r) => r.id === id);
  if (!rule) throw new UsageError(msg('unknown rule "{id}"', { id }));
  const report = config ? (await evaluateTree(cwd, config))[0].report : undefined;
  const result = report?.results.find((r) => r.rule.id === id);
  if (f.json) return console.log(JSON.stringify({ id: rule.id, pillar: rule.pillar, weight: rule.weight, severity: rule.severity, description: rule.description, findings: result?.diagnostics ?? [] }, null, 2)), 0;
  console.log(`\n  ${c.bold(rule.id)}  ${c.gray(`${rule.pillar} · ${rule.weight} pts · ${rule.severity}${extra.includes(rule) ? ` · ${msg("custom")}` : ""}`)}\n`);
  console.log(`  ${ruleDescription(rule)}\n`);
  if (!config) console.log(c.gray(`  ${msg("(no harness.yaml here, so no findings to show)")}`));
  else if (config.rules.disable.includes(id)) console.log(c.yellow(`  ${msg("Disabled in harness.yaml (rules.disable).")}`));
  else if (!result?.diagnostics.length) console.log(c.green(`  ${msg("✓ No findings in this repository.")}`));
  else {
    console.log(`  ${c.bold(msg("Findings"))} ${c.gray(msg("({earned}/{weight} pts earned)", { earned: result.earned.toFixed(1), weight: rule.weight }))}`);
    for (const d of result.diagnostics.slice(0, 10)) console.log(`  ${sevLabel(d.severity)} ${d.file ?? ""}${d.line ? `:${d.line}` : ""} ${localize(d.message)}${d.hint ? c.gray(`\n         ↳ ${localize(d.hint)}`) : ""}`);
  }
  console.log(c.gray(`\n  ${msg("Docs: {url} · disable with rules.disable: [{id}]", { url: `${REPO_URL}/blob/main/docs/rules.md`, id })}\n`));
  return 0;
}

function cmdLearn(cwd: string, f: Flags): number {
  const config = requireConfig(cwd);
  const min = str(f, "min") ? Number(str(f, "min")) : 2;
  const lessons = findLessons(cwd, { min });
  if (f.json && !f.apply) return console.log(JSON.stringify(lessons, null, 2)), 0;
  if (!lessons.length) {
    console.log(`\n  ${c.bold(msg("Nothing to learn yet."))} ${c.gray(msg("Violations caught by hooks, pre-commit and MCP are logged to {file};", { file: TELEMETRY_FILE }))}`);
    console.log(c.gray(`  ${msg("eval failures come from .harness/eval-results/. Run `{tool} install` and come back after some agent sessions.", { tool: TOOL })}\n`));
    return 0;
  }
  if (!f.apply) {
    console.log(`\n  ${c.bold(msg("What agents keep getting wrong"))} ${c.gray(msg("(seen {n}+ times)", { n: min }))}\n`);
    for (const l of lessons) {
      const tag = l.learned ? c.green(msg("learned")) : l.enforced ? c.yellow(msg("caught, not yet taught")) : c.red(msg("not guarded"));
      console.log(`  ${c.bold(`${l.count}×`)} ${localize(l.pattern)} ${c.gray(`· ${msg("{n} day(s)", { n: l.days })} · ${l.sources.join(", ")}`)}  ${tag}`);
      if (!l.learned) console.log(`     ${c.cyan(msg("→ rule:"))} ${l.rule}`);
    }
    const pending = lessons.filter((l) => !l.learned).length;
    console.log(
      pending
        ? `\n  ${msg("{cmd} adds {n} learned rule(s) to {entry} and the ratchet log.", { cmd: c.cyan(`${TOOL} learn --apply`), n: pending, entry: config.context.entry })}\n  ${c.gray(msg("Caught violations still cost the agent a failed attempt; teaching the rule up front saves it."))}\n`
        : c.green(`\n  ${msg("✓ every recurring mistake is already a learned rule")}\n`),
    );
    return 0;
  }
  const added = applyLessons(cwd, config, lessons);
  if (added.length) sync(cwd, config);
  if (f.json) return console.log(JSON.stringify(added, null, 2)), 0;
  for (const e of added) console.log(`${c.green("✓")} ${c.bold(e.id)} ${e.rule}`);
  console.log(added.length ? c.gray(`  ${msg("added to {entry}, recorded in the ratchet log, adapters re-synced", { entry: config.context.entry })}`) : c.green(msg("✓ nothing new to learn")));
  return 0;
}

function cmdContext(cwd: string, target: string | undefined, f: Flags): number {
  const config = requireConfig(cwd);
  const results = xray(cwd, config, target ?? ".");
  const agent = str(f, "agent");
  const shown = agent ? results.filter((r) => r.agent === agent) : results;
  if (agent && !shown.length) throw new UsageError(msg('agent "{agent}" is not in harness.yaml agents ({list})', { agent, list: config.agents.join(", ") }));
  if (f.json) return console.log(JSON.stringify(shown, null, 2)), 0;
  const budget = config.context.maxEntryTokens;
  console.log(`\n  ${c.bold(msg("Context X-ray"))} ${c.gray(msg("for {target} - what each agent loads before reading any code", { target: target ?? "." }))}\n`);
  for (const r of shown) {
    const paint = r.tokens > budget * 2 ? c.red : r.tokens > budget ? c.yellow : c.green;
    console.log(`  ${c.bold(r.agent.padEnd(9))} ${paint(`~${r.tokens.toLocaleString("en")} tokens`)} ${msg("always loaded")}${r.always.length ? "" : c.yellow(`  ${msg("(nothing! this agent starts blind)")}`)}`);
    for (const a of r.always) console.log(`    ${c.green("●")} ${a.file.padEnd(46)} ${String(a.tokens).padStart(6)}  ${c.gray(localize(a.why))}`);
    for (const a of r.onDemand) console.log(`    ${c.gray("○")} ${c.gray(a.file.padEnd(46))} ${c.gray(String(a.tokens).padStart(6))}  ${c.gray(localize(a.why))}`);
    for (const d of r.duplicates) console.log(`    ${c.yellow(msg("⚠ duplicate:"))} ${d}`);
  }
  console.log(c.gray(`\n  ${msg("● always loaded   ○ on demand   budget per entry file: {budget} tokens (context.maxEntryTokens)", { budget })}`));
  console.log(c.gray(`  ${msg("Approximation of each tool's documented loading rules; global/user-level files are not included.")}\n`));
  return 0;
}

function cmdGraph(cwd: string, f: Flags): number {
  const config = loadConfig(cwd).config;
  const graph = buildGraph(cwd, { root: str(f, "root"), includeTests: f["include-tests"] === true });
  const wanted = str(f, "format") ?? (f.json ? "json" : "mermaid");
  if (!["mermaid", "dot", "json"].includes(wanted)) throw new UsageError(msg("--format must be mermaid, dot or json"));
  if (!graph.modules.length) {
    // Keep stdout machine-readable: JSON consumers get valid JSON, everyone else gets the message on stderr.
    if (wanted === "json") console.log(JSON.stringify({ ...graph, violations: [], note: "no source files found" }, null, 2));
    else console.error(c.gray(msg("no source files found")));
    return 0;
  }
  const bad = config ? violationEdges(cwd, graph, config.boundaries) : [];
  const format = str(f, "format") ?? (f.json ? "json" : "mermaid");
  if (format === "json") return console.log(JSON.stringify({ ...graph, violations: bad }, null, 2)), 0;
  if (format === "dot") return console.log(toDot(graph, bad)), 0;
  if (format !== "mermaid") throw new UsageError(msg("--format must be mermaid, dot or json"));
  const mermaid = toMermaid(graph, bad);
  console.log(f.markdown ? ["```mermaid", mermaid, "```", "", `<sub>${msg("Module dependencies under {root}. Red: boundary violations · dashed orange: cycles. Generated by gearness.", { root: `\`${graph.root || "."}\`` })}</sub>`].join("\n") : mermaid);
  return 0;
}

function cmdBoundaries(cwd: string, sub: string | undefined, f: Flags): number {
  if (sub !== "suggest") throw new UsageError(msg("usage: {tool} boundaries suggest [--strict] [--write] [--root <dir>] [--include-tests]", { tool: TOOL }));
  const config = requireConfig(cwd);
  const graph = buildGraph(cwd, { root: str(f, "root"), includeTests: f["include-tests"] === true });
  const s = suggestBoundaries(cwd, graph, { strict: f.strict === true, includeTests: f["include-tests"] === true });
  const existing = new Set(config.boundaries.map((b) => b.from));
  const fresh = s.boundaries.filter((b) => !existing.has(b.from));
  if (f.json) return console.log(JSON.stringify({ root: graph.root, ...s, new: fresh }, null, 2)), 0;
  console.log(`\n  ${c.bold(msg("Architecture inferred from imports"))} ${c.gray(msg("({modules} modules under {root}, {imports} cross-module imports)", { modules: graph.modules.length, root: graph.root || ".", imports: graph.edges.reduce((n, e) => n + e.count, 0) }))}\n`);
  if (s.cycles.length) {
    console.log(`  ${c.yellow(msg("Cycles"))} ${c.gray(msg("- these modules import each other, so neither can be layered yet:"))}`);
    for (const [a, b] of s.cycles) console.log(`    ${a} ⇄ ${b}`);
    console.log();
  }
  if (!fresh.length) {
    console.log(s.boundaries.length ? c.green(`  ${msg("✓ every inferred boundary is already declared")}`) : c.gray(`  ${msg("nothing to propose: no one-directional dependencies between modules")}`));
    return 0;
  }
  console.log(`  ${c.bold(msg("{n} boundaries", { n: fresh.length }))} ${c.gray(msg("that the code already respects (verified: 0 violations today):"))}\n`);
  console.log(YAML.stringify({ boundaries: fresh }, { lineWidth: 0, aliasDuplicateObjects: false }).split("\n").map((l) => `    ${l}`).join("\n"));
  if (s.dropped) console.log(c.gray(`  ${msg("({n} candidate(s) dropped because unresolved imports would violate them)", { n: s.dropped })}`));
  if (!f.write) {
    console.log(`  ${msg("Lock them in with {cmd} - from then on, agents cannot erode the layering.", { cmd: c.cyan(`${TOOL} boundaries suggest --write`) })}\n`);
    return 0;
  }
  const file = path.join(cwd, CONFIG_FILE);
  const doc = YAML.parseDocument(fs.readFileSync(file, "utf8"));
  const current = (doc.toJS()?.boundaries as unknown[]) ?? [];
  doc.set("boundaries", doc.createNode([...current, ...fresh], { aliasDuplicateObjects: false }));
  fs.writeFileSync(file, doc.toString({ lineWidth: 0 }));
  console.log(c.green(`  ${msg("✓ added {n} boundaries to {file}", { n: fresh.length, file: CONFIG_FILE })}\n`));
  return 0;
}

async function cmdBadge(cwd: string, f: Flags, file?: string): Promise<number> {
  const config = requireConfig(cwd);
  const r = (await evaluateTree(cwd, config))[0].report!;
  const markdown = badgeMarkdown(r.score, r.grade);
  if (f.write === true || f.check === true) {
    const rel = file ?? "README.md";
    const target = path.resolve(cwd, rel);
    if (!fs.existsSync(target)) throw new UsageError(msg("{file} not found", { file: rel }));
    const updated = updateBadgeBlock(fs.readFileSync(target, "utf8"), markdown);
    if (!updated) throw new UsageError(`${msg("{file} has no badge block. Add these two lines where the badge should appear, then run again:", { file: rel })}\n  ${BADGE_START}\n  ${BADGE_END}`);
    const vars = { file: rel, score: r.score, grade: r.grade, tool: TOOL };
    if (f.check === true) {
      if (!updated.changed) return console.log(msg("{file}: badge is up to date ({score}/100 {grade})", vars)), 0;
      console.error(msg("{file}: badge is out of date (score is now {score}/100 {grade}). Run `{tool} badge --write`.", vars));
      return 1;
    }
    if (updated.changed) fs.writeFileSync(target, updated.text);
    console.log(updated.changed ? msg("{file}: badge updated to {score}/100 {grade}", vars) : msg("{file}: badge already up to date ({score}/100 {grade})", vars));
    return 0;
  }
  if (f.json) console.log(JSON.stringify({ score: r.score, grade: r.grade, url: badgeUrl(r.score, r.grade) }));
  else console.log(markdown);
  return 0;
}

async function cmdRules(cwd: string, f: Flags): Promise<number> {
  const { config } = loadConfig(cwd);
  const extra = config ? await loadExtraRules(cwd, config) : [];
  const all = [...RULES, ...extra];
  if (f.json) return console.log(JSON.stringify(all.map(({ check, credit, ...r }) => ({ ...r, custom: extra.includes(all.find((x) => x.id === r.id)!) })), null, 2)), 0;
  for (const r of all) console.log(`${c.bold(r.id.padEnd(28))} ${c.gray(r.pillar.padEnd(12))} ${String(r.weight).padStart(2)} pts  ${ruleDescription(r)}${extra.includes(r) ? c.magenta(` [${msg("custom")}]`) : ""}`);
  return 0;
}

async function main(): Promise<number> {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  if (flags.version) return console.log(VERSION), 0;
  const cwd = path.resolve(str(flags, "cwd") ?? process.cwd());
  // Language: --lang, then GEARNESS_LANG, then `language:` in harness.yaml, then English.
  const asked = str(flags, "lang");
  const forced = normalizeLanguage(asked) ?? normalizeLanguage(process.env.GEARNESS_LANG);
  forceLanguage(forced);
  setLanguage(forced ?? configLanguage(cwd) ?? "en");
  if (flags.lang !== undefined && !normalizeLanguage(asked)) throw new UsageError(msg("--lang must be one of {list}", { list: LANGUAGES.join(", ") }));
  const [cmd, sub, arg] = positional;
  if (!cmd || flags.help || cmd === "help") return console.log(help()), 0;
  switch (cmd) {
    case "init": return cmdInit(cwd, flags, forced);
    case "lint": return cmdLint(cwd, flags);
    case "doctor": return cmdDoctor(cwd, flags);
    case "sync": return cmdSync(cwd, flags);
    case "ratchet": return cmdRatchet(cwd, sub, flags, arg);
    case "eval": return cmdEval(cwd, sub, arg, flags);
    case "check": return cmdCheck(cwd, positional.slice(1), flags);
    case "install": return cmdInstall(cwd, flags);
    case "mcp": return requireConfig(cwd), serve(cwd).then(() => 0);
    case "explain": return cmdExplain(cwd, sub, flags);
    case "graph": return cmdGraph(cwd, flags);
    case "context": return cmdContext(cwd, sub, flags);
    case "learn": return cmdLearn(cwd, flags);
    case "boundaries": return cmdBoundaries(cwd, sub, flags);
    case "badge": return cmdBadge(cwd, flags, sub);
    case "guard": return sub === "check" ? cmdGuardCheck(cwd, positional.slice(2), flags) : cmdGuard(cwd, flags);
    case "rules": return cmdRules(cwd, flags);
    default:
      throw new UsageError(msg('unknown command "{cmd}". Run `{tool} --help`.', { cmd, tool: TOOL }));
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    console.error(`${c.red(msg("error"))} ${localize((e as Error).message)}`);
    process.exitCode = 2;
  },
);
