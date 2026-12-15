import path from "node:path";
import { loadConfig } from "./config.js";
import { localize, msg } from "./i18n.js";
import { canonical, classifyPath, findRoot, type PathVerdict } from "./guard.js";
import { shellWrites } from "./shell-guard.js";

/**
 * `gearness guard check <path...>`: would the guard refuse an agent's edit to these paths, and which `protected` glob
 * says so? It uses the same `classifyPath` as the hook, so the answer can never disagree with what the hook does.
 *
 * `--command "<shell>"` lists the files a shell command would write, delete or move and judges those too: it shows what
 * `gearness guard --shell` would see.
 *
 * Exit code: 0 none protected · 1 at least one protected · 2 usage or config error (same contract as the other commands).
 */
export interface GuardCheckResult {
  stdout: string;
  stderr: string;
  code: number;
}

const fail = (message: string): GuardCheckResult => ({ stdout: "", stderr: `${message}\n`, code: 2 });

export function runGuardCheck(cwd: string, files: string[], json: boolean, shell?: string): GuardCheckResult {
  if (!files.length && !shell) return fail(msg('usage: gearness guard check <path...> [--command "<shell command>"] [--json]'));
  const root = findRoot(cwd);
  if (!root) return fail(msg("no harness.yaml found in {dir} or any parent folder", { dir: cwd }));
  const { config, errors } = loadConfig(root);
  if (!config) return fail((errors ?? []).map((e) => `harness.yaml: ${localize(e)}`).join("\n") || msg("harness.yaml could not be loaded"));

  const realRoot = canonical(root);
  const written = shell ? shellWrites(shell, cwd) : [];
  if (!files.length && !written.length) return { stdout: `${msg("No file writes detected in that command.")}\n`, stderr: "", code: 0 };
  const inputs = [...files, ...written.map((abs) => path.relative(cwd, abs) || ".")];
  const results: { input: string; verdict: PathVerdict }[] = inputs.map((input) => ({
    input,
    verdict: classifyPath(root, realRoot, config, path.resolve(cwd, input)),
  }));
  const code = results.some((r) => r.verdict.status === "protected") ? 1 : 0;

  if (json) {
    const body = {
      root: root.split(path.sep).join("/"),
      protected: config.protected,
      results: results.map(({ input, verdict }) => ({ input, ...verdict })),
    };
    return { stdout: `${JSON.stringify(body, null, 2)}\n`, stderr: "", code };
  }

  const width = Math.max(...results.map((r) => r.input.length));
  const lines = results.map(({ input, verdict }) => {
    const name = input.padEnd(width);
    if (verdict.status === "protected") return msg('BLOCKED  {name}  matches protected glob "{glob}"', { name, glob: verdict.glob });
    if (verdict.status === "outside") return msg("outside  {name}  not inside the repository, the guard ignores it", { name });
    return msg("allowed  {name}", { name }).trimEnd();
  });
  if (!config.protected.length) lines.push("", msg("No `protected` globs in harness.yaml: the guard refuses nothing."));
  return { stdout: `${lines.join("\n")}\n`, stderr: "", code };
}
