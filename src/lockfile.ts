import fs from "node:fs";
import path from "node:path";
import type { Finding } from "./rules.js";

/**
 * Where a lockfile says packages come from. A lockfile edited by hand (by an agent or a person) can point a dependency at
 * any URL, and `npm ci` will install it as long as the integrity hash matches what the same edit wrote. So every
 * `resolved` URL must use https and point at a registry this project allows: npm, the yarn mirror, and any registry the
 * project's own .npmrc or .yarnrc.yml names. Same idea as lockfile-lint, with no extra dependency.
 */

export const LOCKFILE_NAMES = ["package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml"];
export const DEFAULT_HOSTS = ["registry.npmjs.org", "registry.yarnpkg.com"];

const read = (file: string): string | null => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
};

/** Registries this project allows: the defaults plus those in its .npmrc (`registry=`, `@scope:registry=`) and .yarnrc.yml. */
export function allowedHosts(root: string): Set<string> {
  const hosts = new Set(DEFAULT_HOSTS);
  const npmrc = read(path.join(root, ".npmrc")) ?? "";
  for (const m of npmrc.matchAll(/^\s*(?:@[\w.-]+:)?registry\s*=\s*(\S+)/gm)) {
    const h = hostOf(m[1] ?? "");
    if (h) hosts.add(h);
  }
  const yarnrc = read(path.join(root, ".yarnrc.yml")) ?? "";
  for (const m of yarnrc.matchAll(/npmRegistryServer:\s*["']?([^"'\s]+)/g)) {
    const h = hostOf(m[1] ?? "");
    if (h) hosts.add(h);
  }
  return hosts;
}

/** The URLs a lockfile resolves packages from, with their line numbers. */
export function lockfileSources(text: string, name: string): { url: string; line: number }[] {
  const re =
    name === "yarn.lock"
      ? /^\s+resolved\s+"?([^"\s]+)"?/
      : name === "pnpm-lock.yaml"
        ? /tarball:\s*["']?([^"'\s,}]+)/
        : /"resolved":\s*"([^"]+)"/;
  const out: { url: string; line: number }[] = [];
  text.split("\n").forEach((l, i) => {
    const m = re.exec(l);
    if (m?.[1]) out.push({ url: m[1], line: i + 1 });
  });
  return out;
}

/** Findings for one lockfile (repo-relative `rel` under `root`). Grouped by host, so a bad mirror is one line, not thousands. */
export function lockfileProblems(root: string, rel: string): Finding[] {
  const text = read(path.join(root, rel));
  if (text === null) return [];
  const hosts = allowedHosts(root);
  const groups = new Map<string, { kind: "insecure" | "host" | "git"; label: string; url: string; line: number; count: number }>();
  for (const { url, line } of lockfileSources(text, path.posix.basename(rel))) {
    let kind: "insecure" | "host" | "git";
    let label: string;
    if (/^(git\+|git:|github:|gitlab:|bitbucket:|ssh:)/.test(url)) {
      kind = "git";
      label = "git";
    } else if (url.startsWith("http://")) {
      kind = "insecure";
      label = hostOf(url) ?? url;
    } else if (url.startsWith("https://")) {
      const h = hostOf(url);
      if (!h || hosts.has(h)) continue;
      kind = "host";
      label = h;
    } else continue; // file:, link:, workspace: and other local sources are not downloads
    const key = `${kind}:${label}`;
    const g = groups.get(key);
    if (g) g.count++;
    else groups.set(key, { kind, label, url, line, count: 1 });
  }
  return [...groups.values()].map((g) =>
    g.kind === "insecure"
      ? { message: `${g.count} package(s) resolved over plain http from ${g.label}`, file: rel, line: g.line, hint: "use https: over http anyone on the network can swap the package; regenerate the lockfile from an https registry" }
      : g.kind === "host"
        ? { message: `${g.count} package(s) resolved from ${g.label}, which is not an allowed registry`, file: rel, line: g.line, hint: "if this registry is yours, add it to the project's .npmrc (registry= or @scope:registry=); otherwise the lockfile may have been edited to fetch code from somewhere else" }
        : { severity: "warn" as const, message: `${g.count} package(s) resolved from git instead of a registry (first: ${g.url})`, file: rel, line: g.line, hint: "git sources are pinned to a commit, not checked against a registry; prefer a published version when there is one" },
  );
}

/**
 * Lines in CI files that install npm dependencies with `npm install` (or `npm i`) and no package name: unlike `npm ci`, that
 * rewrites the lockfile instead of failing when it does not match package.json. Global installs and installs of a named
 * tool (`npm install -g npm@11`, `npm install some-cli`) are not dependency installs and are ignored.
 */
export function ciNpmInstalls(text: string): number[] {
  const lines: number[] = [];
  text.split("\n").forEach((l, i) => {
    const code = l.replace(/(^|\s)#.*$/, "");
    for (const m of code.matchAll(/(?:^|[\s;&|("'`])npm\s+(?:install|i|add)\b([^;&|)"'`\n]*)/g)) {
      const args = (m[1] ?? "").trim().split(/\s+/).filter(Boolean);
      if (args.some((a) => a === "-g" || a === "--global" || a.startsWith("--prefix"))) continue;
      if (args.some((a) => !a.startsWith("-"))) continue;
      lines.push(i + 1);
      break;
    }
  });
  return lines;
}
