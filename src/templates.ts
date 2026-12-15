import path from "node:path";
import type { HarnessConfig } from "./config.js";
import type { Language } from "./i18n.js";
import { MAJOR, PACKAGE, REPO_URL } from "./meta.js";
import { posix } from "./util.js";

export const PLACEHOLDER = "TODO(gearness)";
export const LEARNED_START = "<!-- gearness:learned-rules:start -->";
export const LEARNED_END = "<!-- gearness:learned-rules:end -->";
export const RATCHET_FILE = ".harness/ratchet.yaml";
export const WORKFLOW_FILE = ".github/workflows/gearness.yml";

const listJoin = (xs: string[], and = "and") => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${and} ${xs[xs.length - 1]}`);

const rel = (from: string, to: string) => posix(path.relative(path.dirname(from), to)) || ".";

const DOC_BLURB: Record<string, string> = {
  architecture: "modules, boundaries and data flow. Read before touching more than one module.",
  conventions: "code style, naming, patterns to follow and patterns to avoid.",
};

export function agentsMd(config: HarnessConfig, imported: { source: string; content: string }[] = [], workspaces: string[] = []): string {
  if (config.language === "pt-BR") return agentsMdPt(config, imported, workspaces);
  const entry = config.context.entry;
  const cmds = Object.entries(config.commands);
  const commandTable = cmds.length
    ? ["| Purpose | Command |", "|---|---|", ...cmds.map(([k, v]) => `| ${k} | \`${v}\` |`)].join("\n")
    : `${PLACEHOLDER}: list the commands that build, lint and test this project (and add them to harness.yaml).`;
  const verify = ["test", "lint", "typecheck"].filter((c) => config.commands[c]);
  const doneLine = verify.length
    ? `A task is **not done** until ${listJoin(verify.map((v) => `\`${v}\``))} pass${verify.length === 1 ? "es" : ""}.`
    : "A task is **not done** until the project's checks pass.";

  const map = config.context.docs.map((d) => {
    const key = path.basename(d, path.extname(d)).toLowerCase();
    const title = path.basename(d, path.extname(d)).replace(/[-_]/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
    return `- [${title}](${rel(entry, d)}) - ${DOC_BLURB[key] ?? "read when working in this area."}`;
  });
  if (config.context.status)
    map.push(`- [Status](${rel(entry, config.context.status)}) - work in progress and handoff notes. **Read first, update last.**`);

  const wsBlock = workspaces.length
    ? [
        "",
        "## Workspaces",
        "Each workspace has its own entry file with local commands and rules. Read the one for the code you are changing.",
        "",
        ...workspaces.map((w) => `- [${w}](${rel(entry, `${w}/${path.posix.basename(entry)}`)})`),
      ]
    : [];

  const importedBlock = imported.length
    ? [
        "",
        "## Imported instructions",
        `Moved here by \`gearness init\` so every agent reads the same rules. ${PLACEHOLDER}: merge into the sections above, then delete this section.`,
        ...imported.flatMap((i) => ["", `### From \`${i.source}\``, "", i.content.trim().replace(/^#{1,3} /gm, "#### ")]),
      ]
    : [];

  return [
    `# AGENTS.md - ${config.project.name}`,
    "",
    "> Entry point for AI coding agents. This file is a **map, not a manual**: keep it short and link to deeper docs.",
    `> It is the single source of truth for all agent tools. Edit it here, then run \`gearness sync\`.`,
    "",
    "## Project",
    config.project.description ?? `${PLACEHOLDER}: one paragraph on what this project does, for whom, and what must never break.`,
    "",
    "## Commands",
    doneLine,
    "",
    commandTable,
    "",
    "## Map",
    ...(map.length ? map : [`${PLACEHOLDER}: link the docs an agent should read for each area.`]),
    "",
    "## Working agreement",
    config.context.status
      ? `1. Read \`${config.context.status}\` before starting; update it before you stop.`
      : "1. Restate the goal and plan before making changes.",
    "2. Make small, reviewable changes. One concern per change.",
    "3. Do not edit generated files, lockfiles or vendored code unless the task requires it.",
    "4. When a check fails, fix the cause. Never disable, skip or weaken a check to make it pass.",
    "5. When unsure about a boundary or convention, read the linked doc instead of guessing.",
    "",
    "## Learned rules",
    "Added after real agent failures (history in `.harness/ratchet.yaml`). Do not remove without discussion.",
    "",
    LEARNED_START,
    LEARNED_END,
    ...wsBlock,
    ...importedBlock,
    "",
  ].join("\n");
}

export function architectureMd(name: string, lang: Language = "en"): string {
  if (lang === "pt-BR") return architectureMdPt(name);
  return `# Architecture - ${name}

> Read this before changing more than one module. Keep it current: an outdated map is worse than no map.

## Overview
${PLACEHOLDER}: two or three sentences on the system's purpose and its main moving parts.

## Modules
| Path | Responsibility | May depend on |
|---|---|---|
| \`${PLACEHOLDER}\` | | |

## Boundaries (enforced)
${PLACEHOLDER}: rules that must hold, e.g. "UI never imports from the database layer".
Prefer encoding each boundary as a lint rule or test, then link it here.

## Data flow
${PLACEHOLDER}: how a typical request or job moves through the system.

## Decisions
Record significant decisions as short ADRs (one file each, e.g. in an \`adr\` folder next to this doc) and link them here.
`;
}

export function conventionsMd(config: HarnessConfig): string {
  if (config.language === "pt-BR") return conventionsMdPt(config);
  return `# Conventions - ${config.project.name}

> The patterns agents should copy, and the ones they should not. Point to real files as examples.

## Do
- ${PLACEHOLDER}: e.g. "New endpoints follow \`src/api/users.ts\`."

## Don't
- ${PLACEHOLDER}: e.g. "Don't add new dependencies without noting why in the PR."

## Naming
${PLACEHOLDER}: files, functions, tests, branches.

## Tests
${config.commands.test ? `Run \`${config.commands.test}\`. ` : ""}${PLACEHOLDER}: where tests live and what every change must cover.
`;
}

export function statusMd(lang: Language = "en"): string {
  if (lang === "pt-BR") return statusMdPt();
  return `# Status

> Handoff file between work sessions (human or agent). Read first, update last. Keep under 40 lines.

## Current focus
Nothing in progress.

## Next steps
-

## Open questions / blockers
-

## Recently done
- Harness initialized with gearness.
`;
}

export function ratchetYaml(lang: Language = "en"): string {
  if (lang === "pt-BR")
    return `# Registro da catraca: toda falha de agente que não pode se repetir vira um artefato duradouro
# (uma regra de lint, um teste, um hook, um gate de CI ou uma regra escrita). Adicione entradas com \`gearness ratchet add\`.
entries: []
`;
  return `# Ratchet log: every agent failure that should never happen again becomes a durable artifact
# (a lint rule, a test, a hook, a CI gate or a documented rule). Add entries with \`gearness ratchet add\`.
entries: []
`;
}

export function workflowYml(lang: Language = "en"): string {
  const pt = lang === "pt-BR";
  const step = (en: string, ptText: string) => (pt ? ptText : en);
  return `${pt ? "# Gate do harness: mantém as instruções dos agentes válidas e a nota do harness acima de gates.minScore." : "# Harness gate: keeps agent instructions valid and the harness score above gates.minScore."}
# ${pt ? "Gerado pelo" : "Generated by"} gearness (${REPO_URL}).
name: harness

on:
  pull_request:
  push:
    branches: [main]

jobs:
  harness:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - name: ${step("Lint harness (inline PR annotations)", "Lint do harness (anotações no PR)")}
        run: npx --yes ${PACKAGE}@${MAJOR} lint --format github
      - name: ${step("Harness score gate", "Gate da nota do harness")}
        run: npx --yes ${PACKAGE}@${MAJOR} doctor --ci
      - name: ${step("Harness must not regress vs the base branch", "O harness não pode piorar em relação à branch base")}
        if: github.event_name == 'pull_request'
        run: npx --yes ${PACKAGE}@${MAJOR} doctor --ci --no-regress --base "origin/$GITHUB_BASE_REF"
      - name: ${step("Harness report", "Relatório do harness")}
        if: always()
        run: |
          if [ -n "$GITHUB_BASE_REF" ]; then base="--base origin/$GITHUB_BASE_REF"; fi
          npx --yes ${PACKAGE}@${MAJOR} doctor --markdown $base >> "$GITHUB_STEP_SUMMARY"
`;
}

export function evalTaskYaml(id: string, config: HarnessConfig): string {
  if (config.language === "pt-BR") return evalTaskYamlPt(id, config);
  const check = config.commands.test ?? `${PLACEHOLDER}: command that exits 0 only if the task was done right`;
  return `# Eval task for \`gearness eval\`. The agent gets \`prompt\` in a throwaway git worktree;
# the task passes when \`check\` exits 0 and no file matching \`forbid\` was changed.
id: ${id}
prompt: |
  ${PLACEHOLDER}: a realistic task your team gives agents, written the way you would write it.
# Optional: runs before the agent (e.g. install dependencies in the fresh worktree).
${config.commands.install ? `setup: ${JSON.stringify(config.commands.install)}` : "# setup: npm ci"}
check: ${JSON.stringify(check)}
forbid:
  - "${config.context.entry}"
timeoutSeconds: ${config.eval.timeoutSeconds}
`;
}

// ------------------------------------------------------------------------------------------- Portuguese (Brazil)
// Same structure and markers as the English files: the rules look for TODO(gearness) and the learned-rules markers,
// never for heading text, so a Portuguese harness scores exactly like an English one.

const DOC_PT: Record<string, { title: string; blurb: string }> = {
  architecture: { title: "Arquitetura", blurb: "módulos, fronteiras e fluxo de dados. Leia antes de mexer em mais de um módulo." },
  conventions: { title: "Convenções", blurb: "estilo de código, nomes, padrões a seguir e padrões a evitar." },
};

function agentsMdPt(config: HarnessConfig, imported: { source: string; content: string }[], workspaces: string[]): string {
  const entry = config.context.entry;
  const cmds = Object.entries(config.commands);
  const commandTable = cmds.length
    ? ["| Para quê | Comando |", "|---|---|", ...cmds.map(([k, v]) => `| ${k} | \`${v}\` |`)].join("\n")
    : `${PLACEHOLDER}: liste os comandos que fazem o build, o lint e os testes deste projeto (e adicione-os ao harness.yaml).`;
  const verify = ["test", "lint", "typecheck"].filter((c) => config.commands[c]);
  const doneLine = verify.length
    ? `Uma tarefa **não está pronta** até ${listJoin(verify.map((v) => `\`${v}\``), "e")} passar${verify.length === 1 ? "" : "em"}.`
    : "Uma tarefa **não está pronta** até as checagens do projeto passarem.";

  const map = config.context.docs.map((d) => {
    const key = path.basename(d, path.extname(d)).toLowerCase();
    const title = DOC_PT[key]?.title ?? path.basename(d, path.extname(d)).replace(/[-_]/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
    return `- [${title}](${rel(entry, d)}) - ${DOC_PT[key]?.blurb ?? "leia quando trabalhar nesta área."}`;
  });
  if (config.context.status)
    map.push(`- [Status](${rel(entry, config.context.status)}) - trabalho em andamento e notas de passagem. **Leia primeiro, atualize por último.**`);

  const wsBlock = workspaces.length
    ? [
        "",
        "## Workspaces",
        "Cada workspace tem o próprio arquivo de entrada, com comandos e regras locais. Leia o do código que você está mudando.",
        "",
        ...workspaces.map((w) => `- [${w}](${rel(entry, `${w}/${path.posix.basename(entry)}`)})`),
      ]
    : [];

  const importedBlock = imported.length
    ? [
        "",
        "## Instruções importadas",
        `Trazidas para cá pelo \`gearness init\` para todos os agentes lerem as mesmas regras. ${PLACEHOLDER}: junte com as seções acima e depois apague esta seção.`,
        ...imported.flatMap((i) => ["", `### De \`${i.source}\``, "", i.content.trim().replace(/^#{1,3} /gm, "#### ")]),
      ]
    : [];

  return [
    `# AGENTS.md - ${config.project.name}`,
    "",
    "> Ponto de entrada para agentes de IA. Este arquivo é um **mapa, não um manual**: mantenha-o curto e aponte para docs mais profundos.",
    "> Ele é a fonte única de verdade para todas as ferramentas de agente. Edite aqui e depois rode `gearness sync`.",
    "",
    "## Projeto",
    config.project.description ?? `${PLACEHOLDER}: um parágrafo sobre o que este projeto faz, para quem, e o que nunca pode quebrar.`,
    "",
    "## Comandos",
    doneLine,
    "",
    commandTable,
    "",
    "## Mapa",
    ...(map.length ? map : [`${PLACEHOLDER}: aponte os docs que um agente deve ler para cada área.`]),
    "",
    "## Acordo de trabalho",
    config.context.status
      ? `1. Leia \`${config.context.status}\` antes de começar; atualize antes de parar.`
      : "1. Reescreva o objetivo e o plano antes de fazer mudanças.",
    "2. Faça mudanças pequenas e fáceis de revisar. Um assunto por mudança.",
    "3. Não edite arquivos gerados, lockfiles ou código de terceiros, a menos que a tarefa exija.",
    "4. Quando uma checagem falhar, corrija a causa. Nunca desative, pule ou afrouxe uma checagem para ela passar.",
    "5. Na dúvida sobre uma fronteira ou convenção, leia o doc indicado em vez de adivinhar.",
    "",
    "## Regras aprendidas",
    "Adicionadas depois de falhas reais de agentes (histórico em `.harness/ratchet.yaml`). Não remova sem discutir.",
    "",
    LEARNED_START,
    LEARNED_END,
    ...wsBlock,
    ...importedBlock,
    "",
  ].join("\n");
}

function architectureMdPt(name: string): string {
  return `# Arquitetura - ${name}

> Leia antes de mudar mais de um módulo. Mantenha atualizado: um mapa desatualizado é pior que nenhum mapa.

## Visão geral
${PLACEHOLDER}: duas ou três frases sobre o propósito do sistema e as suas partes principais.

## Módulos
| Caminho | Responsabilidade | Pode depender de |
|---|---|---|
| \`${PLACEHOLDER}\` | | |

## Fronteiras (garantidas)
${PLACEHOLDER}: regras que precisam valer, ex.: "a UI nunca importa da camada de banco de dados".
Prefira transformar cada fronteira numa regra de lint ou num teste, e aponte para ela aqui.

## Fluxo de dados
${PLACEHOLDER}: como uma requisição ou tarefa típica passa pelo sistema.

## Decisões
Registre as decisões importantes como ADRs curtos (um arquivo cada, ex.: numa pasta \`adr\` ao lado deste doc) e aponte para eles aqui.
`;
}

function conventionsMdPt(config: HarnessConfig): string {
  return `# Convenções - ${config.project.name}

> Os padrões que os agentes devem copiar e os que não devem. Aponte para arquivos reais como exemplo.

## Faça
- ${PLACEHOLDER}: ex.: "Novos endpoints seguem \`src/api/users.ts\`."

## Não faça
- ${PLACEHOLDER}: ex.: "Não adicione dependências novas sem explicar o motivo no PR."

## Nomes
${PLACEHOLDER}: arquivos, funções, testes, branches.

## Testes
${config.commands.test ? `Rode \`${config.commands.test}\`. ` : ""}${PLACEHOLDER}: onde ficam os testes e o que toda mudança precisa cobrir.
`;
}

function statusMdPt(): string {
  return `# Status

> Passagem de bastão entre sessões de trabalho (de pessoas ou agentes). Leia primeiro, atualize por último. Mantenha abaixo de 40 linhas.

## Foco atual
Nada em andamento.

## Próximos passos
-

## Perguntas em aberto / bloqueios
-

## Feito recentemente
- Harness criado com o gearness.
`;
}

function evalTaskYamlPt(id: string, config: HarnessConfig): string {
  const check = config.commands.test ?? `${PLACEHOLDER}: comando que só sai com 0 se a tarefa foi feita do jeito certo`;
  return `# Tarefa de eval para o \`gearness eval\`. O agente recebe o \`prompt\` num git worktree descartável;
# a tarefa passa quando \`check\` sai com 0 e nenhum arquivo que casa com \`forbid\` foi alterado.
id: ${id}
prompt: |
  ${PLACEHOLDER}: uma tarefa realista que o seu time passa para agentes, escrita do jeito que vocês escreveriam.
# Opcional: roda antes do agente (ex.: instalar as dependências no worktree novo).
${config.commands.install ? `setup: ${JSON.stringify(config.commands.install)}` : "# setup: npm ci"}
check: ${JSON.stringify(check)}
forbid:
  - "${config.context.entry}"
timeoutSeconds: ${config.eval.timeoutSeconds}
`;
}
