import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

/**
 * Languages for what people read: CLI output, diagnostics, hook and guard messages, and the files `init` creates.
 * Machine output (--json, SARIF, GitHub annotations), rule ids and exit codes never change with the language.
 *
 * Messages are keyed by their English text, with `{name}` placeholders. English needs no catalog, so a key missing
 * from a catalog falls back to English instead of breaking.
 */
export const LANGUAGES = ["en", "pt-BR"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Accepts the usual spellings: en, en-US, pt, pt-br, pt_BR... Unknown or empty → undefined. */
export function normalizeLanguage(value: unknown): Language | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase().replace("_", "-");
  if (!v) return undefined;
  if (v === "en" || v.startsWith("en-")) return "en";
  if (v === "pt" || v.startsWith("pt-")) return "pt-BR";
  return undefined;
}

/** The operating system's language, when it is one gearness speaks. */
export function systemLanguage(): Language | undefined {
  for (const v of [process.env.LC_ALL, process.env.LC_MESSAGES, process.env.LANG]) {
    const l = normalizeLanguage(v?.split(".")[0]);
    if (l) return l;
  }
  try {
    return normalizeLanguage(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return undefined;
  }
}

let active: Language = "en";
let forced: Language | undefined;

/** The language messages are printed in. */
export function setLanguage(l: Language): void {
  active = l;
}
export function getLanguage(): Language {
  return active;
}
/** A language chosen for this run (--lang or GEARNESS_LANG). It wins over `language:` in any harness.yaml. */
export function forceLanguage(l: Language | undefined): void {
  forced = l;
}
/** The language for a harness: the one forced for this run, else the harness's own, else English. */
export function languageFor(config?: { language?: Language }): Language {
  return forced ?? config?.language ?? "en";
}

/** Reads `language:` from the harness.yaml in `cwd`, tolerating any problem (an invalid file is reported elsewhere). */
export function configLanguage(cwd: string): Language | undefined {
  try {
    const raw: unknown = YAML.parse(fs.readFileSync(path.join(cwd, "harness.yaml"), "utf8"));
    return typeof raw === "object" && raw !== null ? normalizeLanguage((raw as Record<string, unknown>).language) : undefined;
  } catch {
    return undefined;
  }
}

type Vars = Record<string, string | number>;
const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text);

/** A message in a given language. */
export function msgIn(lang: Language, key: string, vars?: Vars): string {
  return fill(lang === "pt-BR" ? PT[key] ?? key : key, vars);
}
/** A message in the active language. */
export function msg(key: string, vars?: Vars): string {
  return msgIn(active, key, vars);
}

/** Translates a diagnostic message or hint produced in English (by rules, config checks, notes...) into `lang`. */
export function localizeIn(lang: Language, text: string): string {
  if (lang === "en" || !text) return text;
  if (PT_TEXT[text] !== undefined) return PT_TEXT[text];
  for (const [re, to] of PT_PATTERNS) {
    const m = re.exec(text);
    if (m) return to(...m.slice(1).map((x) => x ?? ""));
  }
  // "<prefix>: <known message>", e.g. a workspace note or `commands.test: <problem>`.
  const p = /^([^\s:][^:]*): ([\s\S]+)$/.exec(text);
  if (p) {
    const rest = localizeIn(lang, p[2]);
    if (rest !== p[2]) return `${p[1]}: ${rest}`;
  }
  return text;
}
/** Translates a diagnostic message or hint into the active language. */
export function localize(text: string): string {
  return localizeIn(active, text);
}

/** A rule's description in the active language (custom rules keep their own). */
export function ruleDescription(rule: { id: string; description: string }): string {
  return active === "pt-BR" ? RULE_PT[rule.id] ?? rule.description : rule.description;
}

// ------------------------------------------------------------------------------------------------- Portuguese (Brazil)

/** Words people see as fixed labels: severities, file actions, adapter states, pillars. */
const PT_WORDS: Record<string, string> = {
  error: "erro",
  "warn ": "aviso",
  "info ": "info ",
  note: "nota",
  fixed: "corrigido",
  none: "nenhum",
  created: "criado",
  overwritten: "sobrescrito",
  kept: "mantido",
  "would-create": "seria criado",
  added: "adicionado",
  updated: "atualizado",
  unchanged: "sem mudança",
  removed: "removido",
  manual: "manual",
  missing: "faltando",
  drifted: "desatualizado",
  unmanaged: "escrito à mão",
  "in-sync": "em dia",
  native: "nativo",
  Context: "Contexto",
  Verification: "Verificação",
  Architecture: "Arquitetura",
  "Agent tooling": "Ferramentas",
  Safety: "Segurança",
  "Feedback loop": "Ciclo de feedback",
  custom: "customizada",
  learned: "aprendida",
  task: "tarefa",
  current: "atual",
  overall: "geral",
  grade: "conceito",
};

/** Exported only for the catalog test. */
export const PT: Record<string, string> = {
  ...PT_WORDS,
  "(repository)": "(repositório)",
  "--stack must be one of {list}": "--stack precisa ser um destes: {list}",
  'unknown agent "{agent}" (use {list})': 'agente desconhecido "{agent}" (use {list})',
  Detected: "Detectado",
  Workspaces: "Workspaces",
  Imported: "Importado",
  "existing instructions from {files} into {entry}": "instruções existentes de {files} para o {entry}",
  Next: "Próximos passos",
  "Fill the {marker} markers in {entry} and docs/ - real project knowledge is the whole point.":
    "Preencha os marcadores {marker} no {entry} e em docs/ - o conhecimento real do projeto é o que importa.",
  "Declare an architecture boundary in harness.yaml and create an eval task: {cmd}.": "Declare uma fronteira de arquitetura no harness.yaml e crie uma tarefa de eval: {cmd}.",
  "{cmd} so agents get feedback while they work (Claude Code hook, pre-commit, MCP).": "{cmd} para os agentes receberem feedback enquanto trabalham (hook do Claude Code, pre-commit, MCP).",
  "{doctor} for your score. When an agent repeats a mistake: {ratchet}.": "{doctor} para ver a sua nota. Quando um agente repetir um erro: {ratchet}.",
  "regenerated {file}": "{file} regenerado",
  "updated renamed paths in {file}": "caminhos renomeados atualizados em {file}",
  "--format must be text, json, github or sarif": "--format precisa ser text, json, github ou sarif",
  "✓ harness is clean": "✓ o harness está limpo",
  "✖ {n} error(s)": "✖ {n} erro(s)",
  "✓ 0 errors": "✓ 0 erros",
  "{n} warning(s), {info} info": "{n} aviso(s), {info} info",
  "Harness score": "Nota do harness",
  "capped at {max}: {reason} (would be {uncapped} without the cap)": "limitada a {max}: {reason} (seria {uncapped} sem o limite)",
  "Highest-impact fixes": "Correções de maior impacto",
  "(+{n} more)": "(+{n} outras)",
  "Nothing to fix. Keep ratcheting.": "Nada para corrigir. Continue girando a catraca.",
  Agents: "Agentes",
  "Harness score: {score}/100 ({grade})": "Nota do harness: {score}/100 ({grade})",
  "Capped at {max}: {reason} (would be {uncapped} without the cap).": "Limitada a {max}: {reason} (seria {uncapped} sem o limite).",
  "new harness": "harness novo",
  "Compared with {ref}: {base} → {score} ({delta}) · {introduced} new finding(s) · {resolved} resolved":
    "Comparado com {ref}: {base} → {score} ({delta}) · {introduced} problema(s) novo(s) · {resolved} resolvido(s)",
  "Introduced by this change": "Introduzidos por esta mudança",
  Pillar: "Pilar",
  Score: "Nota",
  Workspace: "Workspace",
  Errors: "Erros",
  "invalid config": "configuração inválida",
  "{n} error(s)": "{n} erro(s)",
  "Generated by {link}": "Gerado pelo {link}",
  "vs {ref}": "vs {ref}",
  "{n} new": "{n} novo(s)",
  "{n} resolved": "{n} resolvido(s)",
  "invalid harness.yaml": "harness.yaml inválido",
  "✖ gate failed: {failures}. Run `{tool} lint` for details.": "✖ o gate reprovou: {failures}. Rode `{tool} lint` para ver os detalhes.",
  "✓ gate passed (score {score} ≥ {min})": "✓ o gate passou (nota {score} ≥ {min})",
  "✓ adapters in sync": "✓ adaptadores em dia",
  "reads {entry} natively": "lê o {entry} nativamente",
  "up to date": "em dia",
  "is hand-written; merge it into the entry file, then use --force": "foi escrito à mão; junte o conteúdo ao arquivo de entrada e depois use --force",
  "{entry} not found": "{entry} não encontrado",
  "No entries yet. Record one with {cmd}.": "Nenhuma entrada ainda. Registre uma com {cmd}.",
  "{n} entries, {mech} mechanical ({pct}%).": "{n} entradas, {mech} mecânicas ({pct}%).",
  "Mechanical guardrails beat written rules.": "Guardrails mecânicos valem mais que regras escritas.",
  'unknown ratchet subcommand "{sub}" (use add or list)': 'subcomando de ratchet desconhecido "{sub}" (use add ou list)',
  'usage: {tool} ratchet add --failure "<what went wrong>" --fix <{kinds}> [--artifact <file> | --rule "<text>"]':
    'uso: {tool} ratchet add --failure "<o que deu errado>" --fix <{kinds}> [--artifact <arquivo> | --rule "<texto>"]',
  "--fix must be one of {list}": "--fix precisa ser um destes: {list}",
  "recorded {id} ({fix} → {artifact})": "{id} registrado ({fix} → {artifact})",
  "rule added to {entry} and agent adapters re-synced": "regra adicionada ao {entry} e adaptadores dos agentes sincronizados",
  "tip: if this rule can be checked by a linter or test, do that instead - agents can ignore prose, not CI.":
    "dica: se essa regra puder ser checada por um linter ou teste, prefira isso - um agente pode ignorar texto, não o CI.",
  "usage: {tool} eval new <task-id>": "uso: {tool} eval new <id-da-tarefa>",
  "Write a realistic prompt and a check command that only passes when the task is done right.":
    "Escreva um prompt realista e um comando de checagem que só passe quando a tarefa for feita do jeito certo.",
  "No tasks yet. Create one with {cmd}.": "Nenhuma tarefa ainda. Crie uma com {cmd}.",
  'unknown eval subcommand "{sub}" (use run, new, list or report)': 'subcomando de eval desconhecido "{sub}" (use run, new, list ou report)',
  "--runs must be a positive integer": "--runs precisa ser um inteiro positivo",
  "--parallel must be a positive integer": "--parallel precisa ser um inteiro positivo",
  "Pass rate": "Taxa de acerto",
  Failures: "Falhas",
  "(current harness)": "(harness atual)",
  "{task} run {run}: {reason}": "{task} execução {run}: {reason}",
  "Full results in {dir}/. Agents are nondeterministic: use --runs 3+ before drawing conclusions.":
    "Resultados completos em {dir}/. Agentes não são determinísticos: use --runs 3 ou mais antes de tirar conclusões.",
  "✖ pass rate {rate}% < {min}%": "✖ taxa de acerto {rate}% < {min}%",
  "No results in {dir}/ yet. Run `{tool} eval` first.": "Nenhum resultado em {dir}/ ainda. Rode `{tool} eval` primeiro.",
  "Eval trend (last {n} runs)": "Tendência dos evals (últimas {n} execuções)",
  Date: "Data",
  Agent: "Agente",
  Overall: "Geral",
  "Eval trend": "Tendência dos evals",
  "(last {n} runs, current harness)": "(últimas {n} execuções, harness atual)",
  "Since {date}:": "Desde {date}:",
  "Run more evals to see a trend.": "Rode mais evals para ver uma tendência.",
  "--hook supports: claude": "--hook aceita: claude",
  "--staged needs git: {why}": "--staged precisa do git: {why}",
  "--staged needs a git repository": "--staged precisa de um repositório git",
  "nothing to check": "nada para checar",
  "✓ {n} file(s) pass the harness checks": "✓ {n} arquivo(s) passam nas checagens do harness",
  "✖ {n} error(s) - commit blocked by the harness": "✖ {n} erro(s) - commit bloqueado pelo harness",
  "--host is required and accepts: {list}": "--host é obrigatório e aceita: {list}",
  "--only accepts {list}": "--only aceita {list}",
  "What this does": "O que isso faz",
  "every edit by Claude Code is checked; violations go straight back to the agent to fix":
    "toda edição do Claude Code é checada; as violações voltam direto para o agente corrigir",
  "staged files are checked before each commit, for humans and agents alike": "os arquivos do commit são checados antes de cada commit, de pessoas e de agentes",
  "agents can ask the harness: overview, verify commands, can-I-import, check my files":
    "os agentes podem consultar o harness: visão geral, comandos de verificação, posso-importar, checar meus arquivos",
  "Commit .claude/settings.json and the MCP files so the whole team gets them.": "Faça commit do .claude/settings.json e dos arquivos do MCP para o time inteiro receber.",
  "usage: {tool} explain <rule-id>   (see `{tool} rules`)": "uso: {tool} explain <id-da-regra>   (veja `{tool} rules`)",
  'unknown rule "{id}"': 'regra desconhecida "{id}"',
  "(no harness.yaml here, so no findings to show)": "(não há harness.yaml aqui, então não há problemas para mostrar)",
  "Disabled in harness.yaml (rules.disable).": "Desativada no harness.yaml (rules.disable).",
  "✓ No findings in this repository.": "✓ Nenhum problema neste repositório.",
  Findings: "Problemas encontrados",
  "({earned}/{weight} pts earned)": "({earned}/{weight} pts ganhos)",
  "Docs: {url} · disable with rules.disable: [{id}]": "Docs: {url} · desative com rules.disable: [{id}]",
  "Nothing to learn yet.": "Nada para aprender ainda.",
  "Violations caught by hooks, pre-commit and MCP are logged to {file};": "As violações pegas pelos hooks, pelo pre-commit e pelo MCP ficam em {file};",
  "eval failures come from .harness/eval-results/. Run `{tool} install` and come back after some agent sessions.":
    "as falhas de eval vêm de .harness/eval-results/. Rode `{tool} install` e volte depois de algumas sessões com agentes.",
  "What agents keep getting wrong": "O que os agentes continuam errando",
  "(seen {n}+ times)": "(visto {n} vezes ou mais)",
  "caught, not yet taught": "pego, ainda não ensinado",
  "not guarded": "sem proteção",
  "{n} day(s)": "{n} dia(s)",
  "→ rule:": "→ regra:",
  "{cmd} adds {n} learned rule(s) to {entry} and the ratchet log.": "{cmd} adiciona {n} regra(s) aprendida(s) ao {entry} e ao registro da catraca.",
  "Caught violations still cost the agent a failed attempt; teaching the rule up front saves it.":
    "Uma violação pega ainda custa ao agente uma tentativa perdida; ensinar a regra antes evita isso.",
  "✓ every recurring mistake is already a learned rule": "✓ todo erro recorrente já é uma regra aprendida",
  "added to {entry}, recorded in the ratchet log, adapters re-synced": "adicionado ao {entry}, registrado na catraca, adaptadores sincronizados",
  "✓ nothing new to learn": "✓ nada novo para aprender",
  'agent "{agent}" is not in harness.yaml agents ({list})': 'o agente "{agent}" não está em agents no harness.yaml ({list})',
  "Context X-ray": "Raio-X de contexto",
  "for {target} - what each agent loads before reading any code": "de {target} - o que cada agente carrega antes de ler qualquer código",
  "always loaded": "sempre carregados",
  "(nothing! this agent starts blind)": "(nada! este agente começa às cegas)",
  "⚠ duplicate:": "⚠ duplicado:",
  "● always loaded   ○ on demand   budget per entry file: {budget} tokens (context.maxEntryTokens)":
    "● sempre carregado   ○ sob demanda   orçamento por arquivo de entrada: {budget} tokens (context.maxEntryTokens)",
  "Approximation of each tool's documented loading rules; global/user-level files are not included.":
    "Aproximação das regras de carregamento documentadas de cada ferramenta; arquivos globais e do usuário não entram.",
  "--format must be mermaid, dot or json": "--format precisa ser mermaid, dot ou json",
  "no source files found": "nenhum arquivo de código encontrado",
  "Module dependencies under {root}. Red: boundary violations · dashed orange: cycles. Generated by gearness.":
    "Dependências entre módulos em {root}. Vermelho: violações de fronteira · laranja tracejado: ciclos. Gerado pelo gearness.",
  "usage: {tool} boundaries suggest [--strict] [--write] [--root <dir>] [--include-tests]": "uso: {tool} boundaries suggest [--strict] [--write] [--root <pasta>] [--include-tests]",
  "Architecture inferred from imports": "Arquitetura inferida pelos imports",
  "({modules} modules under {root}, {imports} cross-module imports)": "({modules} módulos em {root}, {imports} imports entre módulos)",
  Cycles: "Ciclos",
  "- these modules import each other, so neither can be layered yet:": "- estes módulos importam um ao outro, então nenhum dos dois pode virar camada ainda:",
  "✓ every inferred boundary is already declared": "✓ toda fronteira inferida já está declarada",
  "nothing to propose: no one-directional dependencies between modules": "nada para propor: não há dependências de mão única entre módulos",
  "{n} boundaries": "{n} fronteiras",
  "that the code already respects (verified: 0 violations today):": "que o código já respeita (verificado: 0 violações hoje):",
  "({n} candidate(s) dropped because unresolved imports would violate them)": "({n} candidata(s) descartada(s) porque imports não resolvidos as violariam)",
  "Lock them in with {cmd} - from then on, agents cannot erode the layering.": "Trave-as com {cmd} - a partir daí, os agentes não conseguem desgastar as camadas.",
  "✓ added {n} boundaries to {file}": "✓ {n} fronteiras adicionadas ao {file}",
  "{file} not found": "{file} não encontrado",
  "{file} has no badge block. Add these two lines where the badge should appear, then run again:":
    "{file} não tem o bloco do badge. Coloque estas duas linhas onde o badge deve aparecer e rode de novo:",
  "{file}: badge is up to date ({score}/100 {grade})": "{file}: o badge está em dia ({score}/100 {grade})",
  "{file}: badge is out of date (score is now {score}/100 {grade}). Run `{tool} badge --write`.":
    "{file}: o badge está desatualizado (a nota agora é {score}/100 {grade}). Rode `{tool} badge --write`.",
  "{file}: badge updated to {score}/100 {grade}": "{file}: badge atualizado para {score}/100 {grade}",
  "{file}: badge already up to date ({score}/100 {grade})": "{file}: o badge já estava em dia ({score}/100 {grade})",
  "--lang must be one of {list}": "--lang precisa ser um destes: {list}",
  'unknown command "{cmd}". Run `{tool} --help`.': 'comando desconhecido "{cmd}". Rode `{tool} --help`.',
  // check.ts: feedback for the agent after an edit
  "gearness: this change breaks the repository's harness rules.": "gearness: esta mudança quebra as regras do harness do repositório.",
  "fix: {hint}": "como corrigir: {hint}",
  "Fix these before continuing. The rules come from harness.yaml and AGENTS.md; do not work around them.":
    "Corrija isso antes de continuar. As regras vêm do harness.yaml e do AGENTS.md; não tente contorná-las.",
  // guard.ts: the denial an agent receives
  "gearness: {files} is protected by harness.yaml (protected: {globs}). Do not edit it: change the source it comes from, or ask the user to update `protected` if this really has to change.":
    "gearness: {files} é protegido pelo harness.yaml (protected: {globs}). Não edite: altere a origem de onde ele vem, ou peça ao usuário para atualizar `protected` se isso realmente precisar mudar.",
  "gearness: {files} are protected by harness.yaml (protected: {globs}). Do not edit them: change the source it comes from, or ask the user to update `protected` if this really has to change.":
    "gearness: {files} são protegidos pelo harness.yaml (protected: {globs}). Não edite: altere a origem de onde eles vêm, ou peça ao usuário para atualizar `protected` se isso realmente precisar mudar.",
  " and more": " e outros",
  // guard.ts: end-of-turn check (Claude Code Stop hook)
  "gearness: {files} changed during this turn and is protected by harness.yaml (protected: {globs}). Undo that change (change the source it comes from instead), or, if the user asked for it, say so in your answer.":
    "gearness: {files} mudou durante este turno e é protegido pelo harness.yaml (protected: {globs}). Desfaça essa mudança (altere a origem de onde ele vem), ou, se o usuário pediu, diga isso na sua resposta.",
  "gearness: {files} changed during this turn and are protected by harness.yaml (protected: {globs}). Undo those changes (change the source they come from instead), or, if the user asked for them, say so in your answer.":
    "gearness: {files} mudaram durante este turno e são protegidos pelo harness.yaml (protected: {globs}). Desfaça essas mudanças (altere a origem de onde eles vêm), ou, se o usuário pediu, diga isso na sua resposta.",
  // guard-check.ts
  'usage: gearness guard check <path...> [--command "<shell command>"] [--json]': 'uso: gearness guard check <caminho...> [--command "<comando de shell>"] [--json]',
  "no harness.yaml found in {dir} or any parent folder": "nenhum harness.yaml em {dir} nem nas pastas acima",
  "harness.yaml could not be loaded": "não foi possível carregar o harness.yaml",
  "No file writes detected in that command.": "Nenhuma escrita em arquivo detectada nesse comando.",
  'BLOCKED  {name}  matches protected glob "{glob}"': 'BLOQUEADO  {name}  casa com o glob protegido "{glob}"',
  "outside  {name}  not inside the repository, the guard ignores it": "fora       {name}  fora do repositório, o guard ignora",
  "allowed  {name}": "liberado   {name}",
  "No `protected` globs in harness.yaml: the guard refuses nothing.": "Nenhum glob em `protected` no harness.yaml: o guard não recusa nada.",
};

/** Whole messages and hints, as rules and other modules write them in English. */
const PT_TEXT: Record<string, string> = {
  "no `test` command declared": "nenhum comando `test` declarado",
  "agents that cannot run tests cannot know they are done": "um agente que não consegue rodar testes não tem como saber se terminou",
  "no `lint` or `typecheck` command declared": "nenhum comando `lint` ou `typecheck` declarado",
  "static checks are the cheapest, fastest guardrail for agents": "checagens estáticas são o guardrail mais barato e mais rápido para agentes",
  "no CI pipeline runs the declared checks or the harness gate": "nenhum pipeline de CI roda as checagens declaradas nem o gate do harness",
  "add .github/workflows/gearness.yml (created by `gearness init`) or run your test command in CI":
    "adicione .github/workflows/gearness.yml (criado pelo `gearness init`) ou rode o seu comando de teste no CI",
  "no ratchet entries yet": "nenhuma entrada na catraca ainda",
  "next time an agent repeats a mistake, run `gearness ratchet add`": "na próxima vez que um agente repetir um erro, rode `gearness ratchet add`",
  "no architecture boundaries declared": "nenhuma fronteira de arquitetura declarada",
  "declare at least one rule like `from: src/ui/**` / `deny: [src/db/**]` under `boundaries`":
    "declare pelo menos uma regra como `from: src/ui/**` / `deny: [src/db/**]` em `boundaries`",
  "go through the allowed layer instead of importing across the boundary": "passe pela camada permitida em vez de importar através da fronteira",
  "no source files match any boundary `from` glob": "nenhum arquivo de código casa com o glob `from` de alguma fronteira",
  "check the globs; a boundary that matches nothing protects nothing": "confira os globs; uma fronteira que não casa com nada não protege nada",
  "`workspaces` globs match no directories": "os globs de `workspaces` não casam com nenhuma pasta",
  "add it to the Workspaces section": "adicione-o à seção Workspaces",
  "no agent hook or pre-commit hook runs gearness": "nenhum hook de agente ou de pre-commit roda o gearness",
  "run `gearness install` - agents get feedback seconds after an edit instead of minutes later in CI":
    "rode `gearness install` - os agentes recebem feedback segundos depois de uma edição, e não minutos depois no CI",
  "no eval tasks yet": "nenhuma tarefa de eval ainda",
  "create one with `gearness eval new <id>`": "crie uma com `gearness eval new <id>`",
  "this is a bug in the rule, not in your harness": "é um bug na regra, não no seu harness",
  "run `gearness init` or create it by hand": "rode `gearness init` ou crie o arquivo à mão",
  "move detail into docs/ and link to it from the Map section": "mova os detalhes para docs/ e aponte para eles na seção Mapa",
  "create it or remove it from context.docs": "crie o arquivo ou tire-o de context.docs",
  "`gearness lint --fix` updates the link": "o `gearness lint --fix` atualiza o link",
  "fix the path or remove the link": "corrija o caminho ou remova o link",
  "headings changed? update the anchor": "os títulos mudaram? atualize a âncora",
  "renamed or removed? update the doc so agents are not sent to a dead path": "foi renomeado ou removido? atualize o documento para os agentes não irem a um caminho que não existe",
  "`gearness lint --fix` updates the reference": "o `gearness lint --fix` atualiza a referência",
  "add it to the Map section with one line on when to read it": "adicione-o à seção Mapa, com uma linha dizendo quando ler",
  "add what an engineer new to this repository would need to know before touching it": "acrescente o que uma pessoa nova neste repositório precisaria saber antes de mexer nele",
  "replace with concrete facts about this codebase - this is where most of the value is": "troque por fatos concretos sobre este código - é aqui que está a maior parte do valor",
  "see context/entry-substance for the signs that are missing": "veja em context/entry-substance quais sinais estão faltando",
  "stale handoff notes mislead agents; update or trim it": "notas de passagem desatualizadas confundem os agentes; atualize ou enxugue",
  "fix the doc or add the script - an agent will try to run exactly this": "corrija o documento ou crie o script - um agente vai tentar rodar exatamente isso",
  "add it to the Commands table": "adicione-o à tabela de Comandos",
  "run `gearness sync`": "rode `gearness sync`",
  "run `gearness sync` (or `gearness lint --fix`)": "rode `gearness sync` (ou `gearness lint --fix`)",
  "merge its content into the entry file, then `gearness sync --force`": "junte o conteúdo dele ao arquivo de entrada e depois rode `gearness sync --force`",
  "remove it and rotate the credential": "remova e troque a credencial",
  "remove it and load it from the environment or a secret manager": "remova e leia de uma variável de ambiente ou de um cofre de segredos",
  "restore the guardrail or record why it was retired": "restaure o guardrail ou registre por que ele foi aposentado",
  "restore it, or replace it with a mechanical check and update the entry": "restaure a regra, ou troque por uma checagem mecânica e atualize a entrada",
  "no runnable command (build, test, lint) in code; agents cannot verify their own work": "nenhum comando executável (build, test, lint) em código; os agentes não conseguem verificar o próprio trabalho",
  "no pointer to an existing file or folder; link the docs and code areas that matter (progressive disclosure)":
    "nenhum apontamento para um arquivo ou pasta que existe; aponte os docs e as áreas do código que importam (revelação progressiva)",
  "states no rule (never, always, must, avoid...); a harness exists to say what agents must and must not do":
    "não declara nenhuma regra (nunca, sempre, deve, evite...); um harness existe para dizer o que os agentes devem e não devem fazer",
  "`entries` must be a list": "`entries` precisa ser uma lista",
  "package.json is not valid JSON; scripts were not detected": "o package.json não é um JSON válido; os scripts não foram detectados",
  "no `test` script in package.json - agents will have no way to verify behavior": "nenhum script `test` no package.json - os agentes não terão como verificar o comportamento",
  "no `lint` script in package.json - consider adding one; linters are the cheapest guardrail": "nenhum script `lint` no package.json - considere criar um; linters são o guardrail mais barato",
  "stack not detected - fill `commands` in harness.yaml by hand": "stack não detectada - preencha `commands` no harness.yaml à mão",
  "no workspaces found (package.json, pnpm-workspace.yaml, Cargo.toml, go.work)": "nenhum workspace encontrado (package.json, pnpm-workspace.yaml, Cargo.toml, go.work)",
  "not a git repository": "não é um repositório git",
  "experimental: Codex runs project hooks only once the project is trusted and you have reviewed this hook in /hooks.\nRestart Codex afterwards. Check it with: ask the agent to edit a protected file; the edit must be refused.":
    "experimental: o Codex só roda hooks do projeto depois que o projeto é marcado como confiável e você revisa este hook em /hooks.\nReinicie o Codex depois. Para conferir: peça ao agente para editar um arquivo protegido; a edição tem que ser recusada.",
  "experimental: Cursor must reload hooks (it watches the file). Check it with: ask the agent to edit a protected file; the edit must be refused.":
    "experimental: o Cursor precisa recarregar os hooks (ele observa o arquivo). Para conferir: peça ao agente para editar um arquivo protegido; a edição tem que ser recusada.",
  'doc fixes need --rule "<the rule agents must follow>"': 'correções do tipo doc precisam de --rule "<a regra que os agentes devem seguir>"',
  "gearness eval needs a git repository with at least one commit": "o gearness eval precisa de um repositório git com pelo menos um commit",
  "no task matches --task": "nenhuma tarefa casa com --task",
  "`version` must be 1": "`version` precisa ser 1",
  "`project.name` is required": "`project.name` é obrigatório",
  "root must be a mapping": "a raiz precisa ser um mapeamento",
  "`language` must be en or pt-BR": "`language` precisa ser en ou pt-BR",
  // context X-ray: why a file is loaded
  "repository root": "raiz do repositório",
  "personal (not committed)": "pessoal (fora do git)",
  "agent-requested (description)": "o agente pede (description)",
  "legacy root rules": "regras antigas na raiz",
  "repository-wide": "o repositório inteiro",
  "rules folder": "pasta de regras",
  "linked from the entry file": "citado no arquivo de entrada",
  // lockfile.ts
  "CI installs dependencies with `npm install`": "o CI instala as dependências com `npm install`",
  "use `npm ci`: it installs exactly what the lockfile says and fails when the lockfile and package.json disagree":
    "use `npm ci`: ele instala exatamente o que o lockfile diz e falha quando o lockfile e o package.json não batem",
  "use https: over http anyone on the network can swap the package; regenerate the lockfile from an https registry":
    "use https: por http qualquer um na rede pode trocar o pacote; gere o lockfile de novo a partir de um registry https",
  "if this registry is yours, add it to the project's .npmrc (registry= or @scope:registry=); otherwise the lockfile may have been edited to fetch code from somewhere else":
    "se esse registry é de vocês, coloque-o no .npmrc do projeto (registry= ou @escopo:registry=); senão, o lockfile pode ter sido editado para baixar código de outro lugar",
  "git sources are pinned to a commit, not checked against a registry; prefer a published version when there is one":
    "fontes git ficam presas a um commit, sem conferência de um registry; prefira uma versão publicada quando houver",
  "agents must not change it: if an agent did, undo the change; if a person regenerated it on purpose, go ahead":
    "os agentes não podem alterá-lo: se foi um agente, desfaça a mudança; se uma pessoa o regenerou de propósito, pode seguir",
  // learn: what agents keep getting wrong, and the rule that teaches it
  "hardcoded credentials": "credenciais escritas no código",
  "docs pointing to paths that do not exist": "docs apontando para caminhos que não existem",
  "Never write credentials, tokens or keys into code or docs; read them from environment variables":
    "Nunca escreva credenciais, tokens ou chaves no código ou nos docs; leia de variáveis de ambiente",
  "When you rename or move files, update every doc that cites them in the same change": "Ao renomear ou mover arquivos, atualize na mesma mudança todos os docs que os citam",
};

const SECRET_PT: Record<string, string> = {
  "AWS access key": "chave de acesso da AWS",
  "OpenAI/Anthropic-style API key": "chave de API no estilo OpenAI/Anthropic",
  "GitHub token": "token do GitHub",
  "Slack token": "token do Slack",
  "private key": "chave privada",
  "Google API key": "chave de API do Google",
  "Stripe live key": "chave de produção do Stripe",
  "npm token": "token do npm",
  "connection string with password": "string de conexão com senha",
};

const where = (w: string) => (w ? ` em ${w}` : "");

/** Messages with values inside, tried in order (more specific first). */
const PT_PATTERNS: [RegExp, (...m: string[]) => string][] = [
  [/^(\d+) package\(s\) resolved over plain http from (.+)$/, (n, h) => `${n} pacote(s) baixado(s) por http sem criptografia de ${h}`],
  [/^(\d+) package\(s\) resolved from (.+), which is not an allowed registry$/, (n, h) => `${n} pacote(s) baixado(s) de ${h}, que não é um registry permitido`],
  [/^(\d+) package\(s\) resolved from git instead of a registry \(first: (.+)\)$/, (n, u) => `${n} pacote(s) vindo(s) do git em vez de um registry (primeiro: ${u})`],
  [/^protected file in the commit \(protected: (.+)\)$/, (g) => `arquivo protegido no commit (protected: ${g})`],
  [/^entry file (.+) not found$/, (f) => `arquivo de entrada ${f} não encontrado`],
  [/^anchor #(.+) not found in (.+)$/, (a, f) => `âncora #${a} não encontrada em ${f}`],
  [/^(.+) not found - run `gearness init`$/, (f) => `${f} não encontrado - rode \`gearness init\``],
  [/^(\S+) not found$/, (f) => `${f} não encontrado`],
  [/^(\d+) lines \(limit (\d+)\); long entry files dilute what matters$/, (n, l) => `${n} linhas (limite ${l}); arquivos de entrada longos diluem o que importa`],
  [/^~(\d+) tokens \(limit (\d+)\); every agent pays this on every task$/, (n, l) => `~${n} tokens (limite ${l}); todo agente paga esse custo em toda tarefa`],
  [/^declared context doc (.+) is missing$/, (d) => `o documento de contexto declarado ${d} não existe`],
  [/^broken link to (.+) \(renamed to (.+)\)$/, (t, m) => `link quebrado para ${t} (renomeado para ${m})`],
  [/^broken link to (.+)$/, (t) => `link quebrado para ${t}`],
  [/^`(.+)` does not exist \(renamed to (.+)\)$/, (r, m) => `\`${r}\` não existe (renomeado para ${m})`],
  [/^`([^`]+)` does not exist$/, (r) => `\`${r}\` não existe`],
  [/^(\S+) is not referenced from (\S+)$/, (d, e) => `${d} não é citado no ${e}`],
  [
    /^only (\d+) line\(s\) of real content \(aim for 8 or more\): a thin entry file tells agents almost nothing$/,
    (n) => `só ${n} linha(s) de conteúdo real (o ideal é 8 ou mais): um arquivo de entrada magro não diz quase nada aos agentes`,
  ],
  [/^(\d+) section heading\(s\); organise it into at least 2 sections \(commands, conventions, map\.\.\.\)$/, (n) => `${n} título(s) de seção; organize em pelo menos 2 seções (comandos, convenções, mapa...)`],
  [/^(\d+) unfilled TODO\(gearness\) marker\(s\)$/, (n) => `${n} marcador(es) TODO(gearness) não preenchido(s)`],
  [
    /^no TODO\(gearness\) markers left, but the entry file shows only (\d+) of 5 signs of real project knowledge: removing the markers is not the same as filling them in$/,
    (n) => `não sobrou nenhum marcador TODO(gearness), mas o arquivo de entrada mostra só ${n} de 5 sinais de conhecimento real do projeto: apagar os marcadores não é o mesmo que preenchê-los`,
  ],
  [/^last updated (\d+) days ago$/, (n) => `atualizado pela última vez há ${n} dias`],
  [/^`(.+)` uses (\S+), but this repository uses (\S+) \((.+)\)$/, (s, t, p, l) => `\`${s}\` usa ${t}, mas este repositório usa ${p} (${l})`],
  [/^`(.+)`: (\S+) has no `(.+)` target$/, (s, f, n) => `\`${s}\`: o ${f} não tem o alvo \`${n}\``],
  [/^`(.+)`: uses (\S+) but there is no package\.json$/, (s, t) => `\`${s}\`: usa ${t}, mas não existe package.json`],
  [/^`(.+)`: package\.json has no `(.+)` script$/, (s, n) => `\`${s}\`: o package.json não tem o script \`${n}\``],
  [/^command `(.+)` \((.+)\) is not mentioned$/, (c, n) => `o comando \`${c}\` (${n}) não é citado`],
  [/^(\S+) adapter is missing$/, (a) => `o adaptador do ${a} não existe`],
  [/^(\S+) adapter is out of date with (\S+)$/, (a, e) => `o adaptador do ${a} está desatualizado em relação ao ${e}`],
  [/^(\S+) is hand-written and can diverge from (\S+)$/, (f, e) => `${f} foi escrito à mão e pode divergir do ${e}`],
  [/^possible (.+)$/, (l) => `possível ${SECRET_PT[l] ?? l}`],
  [/^entry (.+) is missing id\/failure\/fix\/artifact$/, (id) => `a entrada ${id} não tem id/failure/fix/artifact`],
  [/^(\S+): artifact (.+) no longer exists$/, (id, a) => `${id}: o artefato ${a} não existe mais`],
  [/^(\S+): learned rule was removed from (\S+)$/, (id, e) => `${id}: a regra aprendida foi removida do ${e}`],
  [/^imports (.+?) \(crosses (.+?) ✗ (.+?)\)(?: - ([\s\S]*))?$/, (s, f, d, m) => `importa ${s} (atravessa ${f} ✗ ${d})${m ? ` - ${m}` : ""}`],
  [/^workspace (\S+) has no harness\.yaml$/, (d) => `o workspace ${d} não tem harness.yaml`],
  [/^run `gearness init --cwd (.+)`$/, (d) => `rode \`gearness init --cwd ${d}\``],
  [/^workspace (\S+) is not linked from (\S+)$/, (d, e) => `o workspace ${d} não é citado no ${e}`],
  [/^rule crashed: ([\s\S]*)$/, (m) => `a regra falhou: ${m}`],
  [/^invalid YAML: ([\s\S]*)$/, (m) => `YAML inválido: ${m}`],
  [/^(.+) was imported into (\S+); delete it once you have merged the content$/, (f, e) => `${f} foi importado para o ${e}; apague-o depois de juntar o conteúdo`],
  [/^existing (\S+) kept; run `gearness lint` to see what it is missing$/, (e) => `o ${e} existente foi mantido; rode \`gearness lint\` para ver o que falta nele`],
  [/^score dropped (\S+) → (\S+) vs (.+)$/, (a, b, r) => `a nota caiu de ${a} para ${b} em relação a ${r}`],
  [/^(\d+) new error\(s\) vs (.+)$/, (n, r) => `${n} erro(s) novo(s) em relação a ${r}`],
  [/^invalid harness\.yaml(?: in (.+))?$/, (w) => `harness.yaml inválido${where(w)}`],
  [/^(\d+) error\(s\)(?: in (.+))?$/, (n, w) => `${n} erro(s)${where(w)}`],
  [/^score (\d+) < minScore (\d+)(?: in (.+))?$/, (s, m, w) => `nota ${s} < minScore ${m}${where(w)}`],
  [/^harness\.yaml already exists in (.+)\. Use --force to regenerate, or run `gearness doctor`\.$/, (d) => `o harness.yaml já existe em ${d}. Use --force para gerar de novo, ou rode \`gearness doctor\`.`],
  [/^(\S+) fixes need --artifact <file that enforces it>$/, (k) => `correções do tipo ${k} precisam de --artifact <arquivo que garante a regra>`],
  [/^artifact (.+) does not exist - build the guardrail first, then record it$/, (a) => `o artefato ${a} não existe - crie o guardrail primeiro e depois registre`],
  [/^no eval tasks in (.+) - create one with `gearness eval new <id>`$/, (d) => `nenhuma tarefa de eval em ${d} - crie uma com \`gearness eval new <id>\``],
  [/^unknown git ref "(.+)" \(in CI, check out with fetch-depth: 0\)$/, (r) => `ref do git desconhecida "${r}" (no CI, faça o checkout com fetch-depth: 0)`],
  [/^unknown git ref "(.+)"$/, (r) => `ref do git desconhecida "${r}"`],
  [/^--base needs git: ([\s\S]*)$/, (w) => `--base precisa do git: ${w}`],
  [/^gearness eval needs git: ([\s\S]*)$/, (w) => `o gearness eval precisa do git: ${w}`],
  [/^(\S+) already exists$/, (f) => `${f} já existe`],
  [/^plugin "(.+)" not found - install it \(npm i -D (.+)\) or remove it from `plugins`$/, (p, n) => `plugin "${p}" não encontrado - instale (npm i -D ${n}) ou remova de \`plugins\``],
  [/^duplicate rule id "(.+)"$/, (id) => `id de regra duplicado "${id}"`],
  [/^add this to (\S+):\n([\s\S]*)$/, (f, s) => `adicione isto ao ${f}:\n${s}`],
  [/^`stack` must be one of: (.+)$/, (l) => `\`stack\` precisa ser um destes: ${l}`],
  [/^unknown agent `(.+)` \(use: (.+)\)$/, (a, l) => `agente desconhecido \`${a}\` (use: ${l})`],
  [/^nested in (.+)$/, (d) => `aninhado em ${d}`],
  [/^imported by (.+)$/, (f) => `importado por ${f}`],
  [/^globs match \((.+)\)$/, (g) => `globs casam (${g})`],
  [/^(\S+) repeats (\S+)$/, (a, b) => `${a} repete ${b}`],
  [/^imports from (.+) inside (.+)$/, (d, f) => `importa de ${d} dentro de ${f}`],
  [/^changes (.+) during unrelated tasks$/, (f) => `altera ${f} em tarefas que não têm a ver com ele`],
  [/^Code under `(.+)\/` must not import from `(.+)\/`(?: - ([\s\S]*))?$/, (f, d, w) => `O código em \`${f}/\` não pode importar de \`${d}/\`${w ? ` - ${w}` : ""}`],
  [/^Do not modify `(.+)` unless the task explicitly asks for it$/, (f) => `Não altere \`${f}\`, a menos que a tarefa peça isso explicitamente`],
  [/^Agents repeatedly (.+) \((\d+)× over (\d+) days?\)$/, (p, n, d) => `Os agentes repetidamente: ${localizeIn("pt-BR", p)} (${n}× em ${d} dia(s))`],
];

/** Rule descriptions (shown by `rules` and `explain`). */
const RULE_PT: Record<string, string> = {
  "context/entry-exists": "O arquivo de entrada (AGENTS.md) existe. Sem ele, os agentes começam toda tarefa às cegas.",
  "context/entry-size": "O arquivo de entrada é curto (em linhas e em tokens aproximados). Ele é um mapa que aponta para docs mais profundos, não uma enciclopédia.",
  "context/docs-exist": "Todo documento de contexto declarado no harness.yaml existe.",
  "context/broken-links": "Os links relativos (inline e de referência) e as âncoras #ancora funcionam. Os agentes seguem links ao pé da letra; um link morto é um beco sem saída.",
  "context/stale-references":
    "Os caminhos de arquivos e pastas citados nos docs de contexto (em `código`) ainda existem. Código renomeado com docs desatualizados manda os agentes para lugares que não existem mais.",
  "context/docs-referenced": "Todo doc de contexto é citado no arquivo de entrada, para os agentes o encontrarem (revelação progressiva).",
  "context/entry-substance":
    "O arquivo de entrada traz conhecimento real do projeto: conteúdo suficiente, seções, um comando executável, apontamentos para arquivos que existem e pelo menos uma regra explícita. Um título e um comando não são um harness.",
  "context/placeholders":
    "Os marcadores TODO(gearness) criados pelo init foram trocados por conhecimento real do projeto, e o arquivo de entrada mostra pelo menos 3 dos 5 sinais disso (veja context/entry-substance). Estrutura sem conteúdo não é um harness, e um arquivo sem nada para preencher também não.",
  "context/status-fresh": "O arquivo de status (passagem de bastão) foi atualizado nos últimos 30 dias.",
  "commands/defined": "Há um comando `test` e pelo menos uma checagem estática (`lint` ou `typecheck`) declarados, para os agentes verificarem o próprio trabalho.",
  "commands/resolvable": "Os comandos declarados apontam para scripts e alvos que existem (package.json, Makefile, justfile, Taskfile) e usam o gerenciador de pacotes do repositório.",
  "commands/docs-runnable": "Os comandos que os docs mandam os agentes rodarem existem e usam o gerenciador de pacotes deste repositório. Os agentes rodam o que os docs dizem, ao pé da letra.",
  "commands/documented": "Todo comando declarado aparece no arquivo de entrada, para os agentes saberem como verificar sem abrir o harness.yaml.",
  "tooling/adapters-in-sync": "Os arquivos de instrução de cada agente (CLAUDE.md, regras do Cursor, instruções do Copilot) batem com o arquivo de entrada.",
  "safety/no-secrets": "Os arquivos de contexto não têm credenciais. Tudo o que está neles é enviado aos provedores de modelos.",
  "feedback/ci-gate": "O CI roda as checagens do projeto ou o gate do harness a cada mudança, para o trabalho do agente ser verificado mecanicamente.",
  "feedback/ratchet-valid": "Cada entrada da catraca aponta para um artefato que existe, para lições aprendidas não sumirem em silêncio.",
  "feedback/ratchet-active": "O time registra as falhas dos agentes como correções duradouras (pelo menos uma entrada na catraca).",
  "architecture/boundaries": "As fronteiras de arquitetura declaradas valem nos imports reais (TS/JS, Python, Go). Fronteiras mecânicas impedem os agentes de pegar atalhos entre camadas.",
  "context/workspaces": "Num monorepo, todo workspace declarado tem o próprio harness e é citado no arquivo de entrada da raiz.",
  "feedback/agent-loop": "As checagens do harness rodam enquanto o agente trabalha (hook do Claude Code) ou antes de cada commit (hook do git), não só no CI.",
  "safety/lockfile-sources":
    "Todo pacote do lockfile vem por https de um registry permitido (npm, o espelho do yarn, ou um citado no .npmrc ou no .yarnrc.yml do projeto). Um lockfile editado à mão pode apontar uma dependência para qualquer URL.",
  "safety/ci-installs-from-lockfile":
    "Com um package-lock.json, o CI instala as dependências com `npm ci`, que falha quando o lockfile não bate com o package.json, e não com `npm install`, que o reescreve.",
  "feedback/evals-defined": "Existem tarefas de eval, para o time medir se as mudanças no harness realmente ajudam os agentes (`gearness eval`).",
};
