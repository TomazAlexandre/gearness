# gearness

[![CI](https://github.com/TomazAlexandre/gearness/actions/workflows/ci.yml/badge.svg)](https://github.com/TomazAlexandre/gearness/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/gearness)](https://www.npmjs.com/package/gearness)
[![node](https://img.shields.io/node/v/gearness)](package.json)
[![license](https://img.shields.io/github/license/TomazAlexandre/gearness)](LICENSE)
<!-- gearness:badge -->
[![harness score](https://img.shields.io/badge/harness-100%2F100_A-brightgreen)](https://github.com/TomazAlexandre/gearness)
<!-- /gearness:badge -->
[![M8ven Score](https://m8ven.ai/badge/mcp/tomazalexandre/gearness)](https://m8ven.ai/mcp/tomazalexandre/gearness?s=readme)

**Harness engineering como código.** Crie, valide, pontue e evolua o *harness* que torna agentes de IA confiáveis no seu repositório.

*Gear* (engrenagem) para o *harness* dos seus agentes. 🇺🇸 [Read in English](README.md)

![demo do gearness: init, inferência de arquitetura, hook do Claude Code pegando uma violação de camada, regra aprendida, nota](https://raw.githubusercontent.com/TomazAlexandre/gearness/main/docs/demo.gif)

```text
$ npx gearness init && npx gearness doctor

  Harness score  76/100  grade B   (loja-api)

  Context        █████████████░░░░░░░  63%
  Verification   ████████████████████ 100%
  Architecture   ████████████░░░░░░░░  60%
  Agent tooling  ████████████████████ 100%
  Safety         ████████████████████ 100%
  Feedback loop  ████████████████░░░░  81%

  Highest-impact fixes
  1. +30.0 pts 1 unfilled TODO(gearness) marker(s) - AGENTS.md (+2 more)
     ↳ replace with concrete facts about this codebase - this is where most of the value is
  2. +3.2 pts no architecture boundaries declared - harness.yaml
     ↳ declare at least one rule like `from: src/ui/**` / `deny: [src/db/**]` under `boundaries`
  3. +2.0 pts no agent hook or pre-commit hook runs gearness
     ↳ run `gearness install` - agents get feedback seconds after an edit instead of minutes later in CI
  4. +1.6 pts no ratchet entries yet - .harness/ratchet.yaml
     ↳ next time an agent repeats a mistake, run `gearness ratchet add`
  5. +1.6 pts no eval tasks yet - .harness/evals
     ↳ create one with `gearness eval new <id>`

  Agents  claude ✓   cursor ✓   copilot ✓   codex ✓
```

## Por quê

`Agente = Modelo + Harness`. O modelo é o mesmo para todo mundo; o harness - instruções, documentação, checagens,
ciclos de feedback e guardrails ao redor dele - é o que faz o agente acertar **no seu código**. A maioria das equipes
monta isso no improviso: um `AGENTS.md` que só cresce, um `CLAUDE.md` que diverge das regras do Cursor sem ninguém
perceber, links quebrados e o mesmo erro do agente corrigido à mão pela décima vez.

O gearness transforma o harness em um artefato que você **declara, verifica, mede e bloqueia no CI**, como testes ou infraestrutura.

- **Determinístico.** Sem chamadas a LLM nem rede. Roda no CI em menos de um segundo.
- **Agnóstico de agente.** `AGENTS.md` é a fonte única; os arquivos do Claude Code, Cursor e Copilot são gerados a partir dele. O Codex lê o `AGENTS.md` nativamente.
- **Não destrutivo.** Nunca sobrescreve arquivos escritos à mão. Instruções existentes de `CLAUDE.md`, Copilot e Cursor são importadas, não perdidas.
- **Mede, não só gera.** Nota de 0 a 100 em seis pilares, com as correções de maior impacto primeiro.
- **Prova que funciona.** O `gearness eval` roda tarefas reais com o seu agente e compara versões do harness sobre o mesmo código.
- **Impõe a arquitetura.** Fronteiras entre camadas são verificadas nos imports reais (TS/JS, Python, Go).
- **Atua durante o trabalho do agente.** Um hook do Claude Code e um servidor MCP dão feedback segundos após cada edição, não minutos depois no CI.
- **Detecta e corrige documentação desatualizada.** Caminhos, links e âncoras mortos são apontados; renomeações são corrigidas automaticamente pelo histórico do git.
- **Infere a sua arquitetura.** Propõe as fronteiras entre camadas que o código já respeita, verificadas, e desenha o grafo.
- **Aprende com os erros.** Violações capturadas durante o trabalho viram regras aprendidas, para os agentes não repetirem.
- **Escala para monorepos e equipes.** Harness por workspace, regras customizadas e pacotes de regras compartilháveis.

## Começando

```bash
npx gearness init       # detecta a stack e gera o harness
# preencha os marcadores TODO(gearness) com conhecimento real do seu código
npx gearness doctor     # nota + principais correções
npx gearness lint       # problemas no estilo eslint (sai com 1 se houver erros)
npx gearness install    # hook do Claude Code + pre-commit + servidor MCP, para o agente ter feedback enquanto trabalha
npx gearness boundaries suggest --write   # trava a arquitetura que você já tem
```

Requer Node.js 22+ em Linux, macOS ou Windows. Fala inglês e português do Brasil: `npx gearness init --lang pt-BR` cria os arquivos em português, grava `language: pt-BR` no `harness.yaml` e, a partir daí, as mensagens, o feedback do hook e as recusas do guard saem em português (veja [configuração](docs/configuration.md#language)). Num terminal em português, o `init` pergunta o idioma. Detecta projetos Node, Python, Go, Java, Rust e .NET, além de
alvos de Makefile, justfile e Taskfile. Monorepo? `npx gearness init --workspaces`.

## O que o `init` cria

| Arquivo | Para que serve |
|---|---|
| `harness.yaml` | Descrição declarativa do harness: comandos, documentos de contexto, agentes, gates |
| `AGENTS.md` | Ponto de entrada dos agentes - um **mapa** curto, não um manual |
| `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md` | Contexto mais profundo, lido quando necessário (revelação progressiva) |
| `docs/STATUS.md` | Passagem de bastão entre sessões: ler primeiro, atualizar por último |
| `.harness/ratchet.yaml` | Histórico de falhas do agente transformadas em guardrails duradouros |
| `.github/workflows/gearness.yml` | Gate no CI: lint + nota mínima |
| `CLAUDE.md`, `.cursor/rules/gearness.mdc`, `.github/copilot-instructions.md`, … | Adaptadores gerados para os agentes que você usa (Claude Code, Cursor, Copilot, Gemini CLI, Windsurf, Cline; o Codex lê o `AGENTS.md` nativamente) |

Se o `AGENTS.md` ainda não existe, o `init` copia para ele o conteúdo de qualquer `CLAUDE.md`, `.github/copilot-instructions.md`, `.cursorrules`, `GEMINI.md` ou `.windsurfrules` escrito à mão (na seção "Imported instructions", ou "Instruções importadas" num harness em português) e regenera esses arquivos como adaptadores. A partir daí, faça as suas edições no `AGENTS.md`. Se o `AGENTS.md` já existe, ele é mantido como está e os adaptadores escritos à mão não são tocados.

## Comandos

| Comando | O que faz |
|---|---|
| `gearness init` | Gera o harness. `--workspaces`, `--stack`, `--agents`, `--no-ci`, `--dry-run`, `--force` |
| `gearness lint` | Lista problemas no repositório e nos workspaces. `--fix`, `--format text\|json\|github\|sarif` |
| `gearness doctor` | Nota por pilar e principais correções. `--ci` bloqueia, `--base <ref> --no-regress` barra PRs que pioram o harness, `--markdown` |
| `gearness sync` | Regenera os adaptadores a partir do `AGENTS.md`. `--check` para CI, `--force` para substituir arquivos escritos à mão |
| `gearness ratchet add` | Registra uma falha do agente e o guardrail que agora a impede |
| `gearness ratchet list` | Mostra o histórico e a proporção de guardrails mecânicos |
| `gearness check [arquivos]` | Checagem rápida dos arquivos alterados. `--staged` para pre-commit, `--hook claude` para o Claude Code |
| `gearness install` | Instala hooks e o servidor MCP no repositório. `--only`, `--command`, `--uninstall`, `--guard-shell` (recusa também escritas via shell em arquivos `protected`) |
| `gearness guard --host <agente>` | Hook do agente: recusa edições em caminhos `protected` antes que aconteçam. No Claude Code também confere, no fim de cada turno, se algum arquivo protegido mudou por outro caminho (um script, um build). Claude Code (verificado no agente real); experimental para Cursor e Codex |
| `gearness guard check <caminho...>` | O guard recusaria uma edição nesses caminhos? Mostra o glob `protected` que casou. `--command "<shell>"` para um comando de shell, `--json`; sai com 1 se algum estiver protegido |
| `gearness mcp` | Servidor MCP (stdio) para os agentes consultarem o harness enquanto trabalham |
| `gearness eval` | Roda tarefas de avaliação com um agente. `--runs`, `--parallel`, `--baseline <ref>`, `--agent`, `--min-pass-rate` |
| `gearness eval new <id>` / `list` / `report` | Cria, lista tarefas ou mostra a tendência da taxa de acerto |
| `gearness boundaries suggest` | Infere as fronteiras de arquitetura pelos imports, verificadas no código. `--write` |
| `gearness graph` | Grafo de dependências entre módulos: Mermaid, DOT ou JSON, com violações e ciclos destacados |
| `gearness context [caminho]` | Raio-X de contexto: o que cada agente carrega para um caminho, custo em tokens, duplicações |
| `gearness learn` | Transforma erros repetidos dos agentes em regras aprendidas. `--apply`, `--min` |
| `gearness explain <regra>` | O que uma regra verifica e o que ela encontrou neste repositório |
| `gearness badge` | Gera um badge com a nota para o README; `--write [arquivo]` o atualiza no lugar, `--check` falha se estiver desatualizado |
| `gearness rules` | Lista as regras (nativas e customizadas), pilares e pesos |

Códigos de saída: `0` ok · `1` problemas encontrados ou gate reprovado · `2` erro de uso ou de configuração.

## A catraca (ratchet)

O hábito central do harness engineering: quando o agente erra duas vezes, não corrija a saída - mude o sistema para que
o erro fique difícil de repetir, e nunca deixe essa correção sumir em silêncio.

```bash
# Melhor: um guardrail mecânico (regra de lint, teste, tipo, hook, CI). Ele precisa já existir.
gearness ratchet add --fix lint --artifact eslint.config.js \
  --failure "Agente importou a camada de banco direto no controller"

# Quando ainda não dá para automatizar: uma regra aprendida, escrita no AGENTS.md e sincronizada com todos os agentes.
gearness ratchet add --fix doc \
  --failure "Agente editou código gerado" --rule "Nunca edite src/generated; rode npm run codegen"
```

O `lint` passa a falhar se um artefato registrado for apagado ou se uma regra aprendida for removida do `AGENTS.md`.
O `ratchet list` mostra quantas das suas lições são mecânicas - o número que você quer ver subir com o tempo.

## Durante o trabalho do agente

```text
$ gearness install
  + claude  .claude/settings.json added
  + git     .git/hooks/pre-commit added
  + mcp     .mcp.json added
```

A partir daí, segundos depois de o Claude Code editar um arquivo que cruza uma fronteira ou vaza uma chave, ele lê:

```text
gearness: this change breaks the repository's harness rules.
- src/ui/page.tsx:1 imports ../db/pool (crosses src/ui/** ✗ src/db/**) - UI talks to services only [architecture/boundaries]
  fix: go through the allowed layer instead of importing across the boundary
```

…e corrige antes de seguir. Pelo servidor MCP, o agente também pode perguntar `harness_can_import` antes de escrever um
import e `harness_check_files` antes de dar a tarefa como concluída. Veja [docs/integrations.md](docs/integrations.md).

O `install` reescreve os arquivos de configuração JSON que edita (`.claude/settings.json`, `.mcp.json`, …) com indentação de 2 espaços: comentários não são mantidos e um array curto pode ser espalhado em várias linhas. As suas configurações são preservadas; só a formatação muda.

## Inferência da arquitetura que você já tem

```text
$ gearness boundaries suggest --write

  Architecture inferred from imports (6 modules under src, 9 cross-module imports)
  3 boundaries that the code already respects (verified: 0 violations today)
  ✓ added 3 boundaries to harness.yaml
```

Ninguém precisa escrever regras de camadas à mão: o gearness lê o grafo de imports, propõe que "camadas de baixo nunca
importam as de cima" para cada dependência de mão única, verifica que cada proposta tem zero violações hoje e aponta
ciclos em vez de escondê-los. `--strict` congela o grafo inteiro, então um agente não consegue criar um novo acoplamento
(nem pular uma camada) sem uma mudança deliberada no `harness.yaml`. Testes ficam de fora automaticamente.
`gearness graph --markdown` desenha tudo como um diagrama Mermaid, com as violações em vermelho.
Veja [docs/configuration.md](docs/configuration.md#boundaries).

## Raio-X de contexto

```text
$ gearness context packages/api/src/index.ts

  claude    ~894 tokens always loaded
    ● CLAUDE.md                                   52  repository root
    ● AGENTS.md                                  425  imported by CLAUDE.md
    ● packages/api/CLAUDE.md                      52  nested in packages/api/
    ● packages/api/AGENTS.md                     365  imported by packages/api/CLAUDE.md
    ○ docs/ARCHITECTURE.md                       172  linked from the entry file
  copilot   ~878 tokens always loaded
    ● .github/copilot-instructions.md            457  repository-wide
    ● .github/instructions/packages-api.…        421  applyTo packages/api/**
  windsurf  ~468 tokens always loaded
    ● .windsurf/rules/gearness.md                468  trigger: always_on
```

O que cada agente realmente carrega para um caminho, seguindo as regras documentadas de cada ferramenta: arquivos
aninhados, `@imports`, regras por glob, `applyTo`. Mostra o custo em tokens, instruções duplicadas e lacunas (acima: o
Windsurf não recebe nenhuma regra específica do workspace).

## Um harness que aprende

Cada violação capturada pelos hooks e pelo MCP é registrada localmente. `gearness learn` encontra o que os agentes
erram repetidamente e `--apply` transforma isso em regras aprendidas no `AGENTS.md`, para a próxima sessão acertar de
primeira. Veja [docs/learning.md](docs/learning.md).

## Evals: prove que o harness ajuda

```text
$ gearness eval --baseline main --runs 3

  task                         current   main          Δ
  add-health-endpoint          3/3       1/3           +67%
  fix-pagination-bug           2/3       2/3           0%

  Pass rate  current 83%   main 50%   Δ +33 pp
```

Cada execução acontece em um git worktree descartável, com o **mesmo código** e um **harness diferente**. Assim, a
diferença vem da mudança no harness. As tarefas são arquivos YAML com um prompt, um comando de checagem e os arquivos
que o agente não pode tocar. Funciona com Claude Code, Codex, Aider, Gemini CLI ou qualquer comando.
Veja [docs/eval.md](docs/eval.md).

Um harness realmente faz o agente errar menos? Estamos medindo isso às claras: o protocolo, um executor reproduzível e um
modo voluntário para repetir o estudo no seu próprio repositório estão em [study/](study/README.md). Os resultados serão
publicados lá, sejam quais forem.

## Fronteiras de arquitetura

```yaml
boundaries:
  - from: "src/ui/**"
    deny: ["src/db/**", "axios"]
    message: a UI passa pelos services
```

```text
src/ui/page.tsx
  :1    error  imports ../db/client (crosses src/ui/** ✗ src/db/**) - a UI passa pelos services
```

## Regras customizadas

Coloque um arquivo em `.harness/rules/` ou compartilhe regras como pacote npm - veja [docs/plugins.md](docs/plugins.md).

## Pontuação

Vinte e quatro regras em seis pilares - **contexto**, **verificação**, **arquitetura**, **ferramentas de agente**,
**segurança** e **ciclo de feedback** - cada uma valendo pontos. Um harness recém-criado tira cerca de 75: a estrutura
existe, o conhecimento ainda não. Veja [docs/rules.md](docs/rules.md) para todas as regras e
[docs/principles.md](docs/principles.md) para o raciocínio por trás delas.

## CI

O `init` adiciona `.github/workflows/gearness.yml`. Ou use a action diretamente:

```yaml
- uses: actions/checkout@v7
- uses: TomazAlexandre/gearness@v1
  with:
    min-score: 80   # opcional, substitui gates.minScore
```

Nos pull requests, o workflow gerado também compara com a branch base e falha se o harness piorou
(`doctor --base origin/main --no-regress`). A action anota os problemas direto no diff do PR, pode manter um comentário
de relatório sempre atualizado no PR (`comment: true`), escreve um relatório em markdown no resumo do job, pode gerar
SARIF para o code scanning (`sarif: true`) e expõe a nota em `steps.<id>.outputs.score`.
Coloque a nota no seu README com `gearness badge`. Para mantê-la atualizada, ponha duas linhas marcadoras onde o badge
deve aparecer e deixe o gearness preencher:

```markdown
<!-- gearness:badge -->
<!-- /gearness:badge -->
```

`gearness badge --write` atualiza o que está entre elas e mais nada, e `gearness badge --check` sai com 1 quando o badge
não bate mais com a nota, para um passo do CI manter tudo honesto.

## Configuração

Veja [docs/configuration.md](docs/configuration.md); um JSON Schema dá autocompletar no VS Code e no JetBrains. Exemplo mínimo:

```yaml
version: 1
project:
  name: loja-api
stack: node
commands:
  test: npm run test
  lint: npm run lint
context:
  entry: AGENTS.md
  docs: [docs/ARCHITECTURE.md, docs/CONVENTIONS.md]
  status: docs/STATUS.md
agents: [claude, cursor, copilot, codex]
gates:
  minScore: 70
```

## Roadmap

- [x] `init`, `lint`, `doctor`, `sync`, `ratchet`, GitHub Action
- [x] `gearness eval` com baselines, arquivos proibidos e gates de taxa de acerto
- [x] Regras customizadas e pacotes de plugins
- [x] Fronteiras de arquitetura (TS/JS, Python, Go)
- [x] Monorepos, Gemini CLI / Windsurf / Cline, Rust / .NET, just / Taskfile, Windows
- [x] Hook do Claude Code, pre-commit, servidor MCP; anotações do GitHub e SARIF; detecção de documentação desatualizada
- [x] Aliases de caminho do TypeScript, fronteiras em Java / Kotlin / C#; evals em paralelo e tendências; JSON Schema
- [x] Inferência e grafo de arquitetura, raio-X de contexto, ciclo de aprendizado, gate de regressão, correção de docs após renomeações
- [ ] Presets oficiais de regras (Next.js, Django, Spring, serviços em Go)
- [x] Caminhos `protected` recusados antes da edição: hook do Claude Code, mais hooks experimentais do Cursor e do Codex (`install --only cursor|codex`)
- [x] Hook do Claude Code (incluindo `guard --shell`) verificado num Claude Code real, headless, no Windows (`npm run e2e:claude`)
- [ ] Hook do Gemini CLI, e confirmar os hooks do Cursor e do Codex dentro dos agentes reais
- [ ] Plugins opcionais com LLM (sugerir um guardrail para uma entrada do ratchet, rascunhar o ARCHITECTURE.md)

## Veja em 60 segundos

O GIF lá em cima é este script, gravado do jeito que está:

```bash
npm run demo
```

A demo cria um pequeno app em camadas, infere e congela a arquitetura dele, instala o hook do Claude Code, simula um
agente importando o banco a partir da UI (pego na hora, duas vezes), aprende uma regra com isso e mostra o grafo, o
raio-X de contexto e a nota.

## Segurança e estabilidade

- Encontrou uma vulnerabilidade? Reporte em privado: veja [SECURITY.md](SECURITY.md).
- O que o versionamento semântico cobre, o que é experimental e como as versões do Node.js são suportadas: veja [docs/STABILITY.md](docs/STABILITY.md).
- Vindo da 0.x? Rode `npx gearness@1 install` uma vez: ele troca `gearness@0` por `gearness@1` nos hooks e nas entradas de MCP que ele mesmo criou. No workflow criado pelo `init`, troque `gearness@0` por `gearness@1` (e `@v0` por `@v1` na action).

## Contribuindo

Issues e PRs são bem-vindos - veja [CONTRIBUTING.md](CONTRIBUTING.md). Este repositório usa o próprio gearness:
comece pelo [AGENTS.md](AGENTS.md).

## Patrocínio

O gearness é gratuito, tem licença MIT e é mantido no meu tempo livre. Se ele economiza tempo do seu time ou impede
um agente de mexer em arquivos que não devia, considere [patrocinar o projeto](https://github.com/sponsors/TomazAlexandre). O patrocínio paga o tempo dos
novos presets, dos hooks de agentes e das versões, e empresas podem ter ajuda para montar o próprio harness.

## Licença

MIT © [Tomaz Alexandre](https://github.com/TomazAlexandre)
