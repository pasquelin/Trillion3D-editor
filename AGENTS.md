# Trillion3D Editor — agent contract

A game editor that runs as a web page (React, no Electron) on the Trillion3D WebGPU engine:
A professional game editor's layout and power, a clear look of its own, and every capability open to AI
agents first. These instructions apply to every agent.

## The goal

Build an editor as good as the best professional ones, in which a person or an AI makes a quality video
game in the browser — levels, 3D models, materials, lights, sky, physics, scripts, GUI, play
mode, export — on Trillion3D, with every setting the engine offers.

What the author asked for, and what every change is measured against:

1. **AI first.** Every capability is one action in the registry (`src/core/actions`), exposed
   over MCP (`bridge/`) and WebMCP (`src/mcp/webmcp.ts`). A button calls an action; nothing the
   UI can do is out of an agent's reach. An agent must be able to build and ship a game alone.
2. **The whole engine, 100 %.** Every engine setting, quality group, debug view, per-object,
   per-material, per-light and per-body field, module (the five the engine lists today: the sky, the stats, the physics, the particles, the terrain;
   the editor already follows, by name, the animation, the audio, the image effects and the
   foliage, and those to come), and compiler
   option is reachable in the UI and by action. `public/engine/schema.json` is generated from the
   engine's own tables (`pnpm engine:schema`); forms draw from it, never from a hand-written list.
   What the engine lacks goes into `docs/fr/ecarts-moteur.md` (Constat / En attendant / À ajouter
   au moteur), and may be added to the engine itself (see Engine below).
3. **The best UX and UI, on the editor's own path.** The editor began as a port of AI Desktop
   Studio (`/Users/pasquelin/Applications/AI Desktop Studio/src/renderer/src`) and now goes its own
   way (the author's decision, 7 November 2026): ADS is a reference worth reading, not a model to
   copy, and whatever makes the editor clearer and easier wins over matching it. A person must
   never be lost. Shared components stay shared, so a pattern looks and behaves the same across
   the editor. Every tooltip EXPLAINS its control; a tooltip that repeats the label is a defect.
   15 languages (ar de en es fr hi id it ja ko pt ru tr vi zh). `docs/fr/audit-iso.md` is the
   history of the port and of where the editor already differs.
4. **A professional editor's layout and patterns, with a better UX.** Same panels in the same places (Place
   Actors left, Outliner and Details right, Content Browser and Output Log at the bottom, viewport
   centre), same names, same shortcuts. The header is ONE line (mark | menu bar | engine readout | project — level);
   Play and Stop sit at the end of the viewport's snap bar. Tools live in toolbars (the
   viewport's tool column follows the editor mode), panels hold settings and follow the mode too.
   No duplicated command: one entry point per action, the rest are shortcuts.
5. **Templates and demos.** The templates, scenes, demos and the robot mascot ("Hero") came from
   ADS; they are the editor's own now and evolve with it. Keeping a project movable to ADS is no
   longer a goal. `docs/fr/audit-parite.md` is the history of that port.
6. **Modes**: level editing, terrain (procedural, paint), code editor, GUI editor.

## Commands

The commands are listed in `README.md` ("Quick start"); the gate is rule 4 of the Protocol.
`pnpm dev` prepares the runtime (engine checkout, engine bundle, schema, player) then serves Vite
on :5199; `pnpm dev:fast` is Vite only, when the runtime is already prepared. The MCP bridge is
`pnpm bridge` (HTTP, 127.0.0.1:5198) or `pnpm mcp` (stdio). `pnpm check:joined` runs the engine's
own gate on the editor's program: it refuses a spread, an `Object.keys` or a JSON of an engine
object, whose members are on its prototype, and an engine object declared as a type that drops
its brand.

Vite serves with `COOP: same-origin` and `COEP: credentialless` (the engine's threaded physics
needs cross-origin isolation). The first visit runs a GPU benchmark: the canvas stays blank a
few seconds, which is not a bug. Never rebuild `public/player` by hand before an export: the dev
server and `vite build` rebuild it from the sources whenever its stamp is stale
(`scripts/fresh-player.ts`).

## Protocol

What stands is written here; an order the author gives in a session holds for that mission and
wins over this file. He judges what he sees in the editor, and decides the missions and a
release. Every technical choice is the lead session's alone: take the best, say it in one line, go
on.

**The machine** is one computer and one GPU for every session and the author's own work; overload
has crashed it. One heavy job at a time (the gate, a test run, a build, Chrome), and none while
another session times the GPU: it asks for a quiet machine and says when the GPU is free. Every
vitest run is capped: four workers for the lead, one for a sub-agent. One Vite server, on port
5199: the author's when it runs, reused and never killed. In Chrome, one tab of your own with the
engine in it, never several, closed when read.

**Sub-agents** each write one small lot, its files named: ten at most, none for what the lead does
in a few steps, none to wait. A lot is written in the main checkout; lots written at once each
take a light tree, `.worktrees/lot-<name>` on a branch `lot-<name>` cut from `develop`, which goes
with its branch the moment the lot merges or stops. In it `node_modules`, `.engine`,
`.engine-types` and `public/player` are links to the main checkout, and `public/engine` is a copy:
the test runner reads no file outside the tree. Nothing is installed there and no `pnpm` command
runs, which would check the install again through the link: the binaries of `node_modules/.bin`
are called. No tree for a test, a review or a reference. An agent codes and
writes its tests, runs the type check and the test files it touched (`--maxWorkers=1`), and
commits nothing: the lead reviews, runs the gate, commits and merges. Every launch names the
model: `opus` for code and its reviews; `sonnet` for research, mechanical work (a rebase, a fix
already described) and every word a person reads, wording and translations
(`scripts/i18n/TRANSLATOR.md`); `haiku` only for small tasks that judge nothing (a list, a count,
a sort). Never the lead's top model (`fable`), so never a fork, which takes the lead's plan for
its own: a reviewer is a fresh agent told to review only.

1. A lot that is written is committed, its branch pushed and opened as a draft pull request to
   `develop` without asking; the lead goes on with other work while GitHub tests it. Reviewed
   (rule 7) and its CI green, never before, it is merged onto `develop`, its tree and branch
   removed. A release and `main` wait for the author's word. Commits carry no
   trailer, co-author, tool name or forced identity.
2. Kill only your own processes, by PID; never `pkill`, `killall` or a pattern.
3. `window.trillion3d.runAction(name, input)` drives the editor like an agent does. Projects live
   in the browser (OPFS + IndexedDB) and are shared between tabs: never delete one you did not
   create.
4. **Tests and checks are few.** Reading the code finds a cause; a run only confirms a change
   already built. While a lot is written, its own test files are the only tests run. **The gate is
   the CI of the pull request**, which runs the whole of `pnpm validate`: the full suite is not run
   here to prove a lot. A red is read in the CI's log, reproduced here by its one test file, cured
   and pushed again. What passed is not run again unless its code changed. What a
   test cannot prove (look, layout, engine rendering) is checked in the real app, once, by the
   lead, when the lot is ready.
5. Keep the request's scope; note follow-ups instead of widening it. A defect is no follow-up: one
   seen is fixed, with a test seen red then green.
6. Report in short, simple French: the result first, what he will see, then what is measured,
   assumed or unverified. A step that did not run is never called done.
7. **Before a lot merges**, on its whole diff: the `simplify` skill, then the `code-review` skill,
   by agents that wrote none of it. Every defect a round finds is fixed; the rounds repeat while
   one finds a serious defect (a crash, lost data, a visibly wrong result), then stop. Keep lots
   small: a big lot's review never comes back empty. Then the green CI (rule 4) and the merge (rule
   1); the new lines are translated in one round, on `develop`, once the lots are in.

A rule keeps its number: other files may cite it. Before you stop, nothing of yours is left: trees,
merged branches, your processes and your Chrome tab go; unmerged work stays on its branch, named
in your last word to the author.

## Engine

- The engine is pinned: `package.json` → `trillion3d.commit`. `pnpm engine` checks it out
  (sparse) into `.engine/` and emits its types into `.engine-types/` (mapped as `trillion3d`).
  Never edit `.engine/` or `.engine-types/`: they are rebuilt.
- The engine repository is `/Users/pasquelin/Applications/Trillion3D/Trillion3D-Motor` and has its own
  `AGENTS.md`. An engine addition or cure goes there, under those rules, asked of the session that
  holds the engine when one runs; then the pin moves here.
- A workaround here for what the engine lacks is an engine defect: listed in
  `docs/fr/ecarts-moteur.md`, asked of the engine, and removed with its entry the day the pin
  carries the cure.
- The runtime bundle is `public/engine/engine.js`, loaded with `loadEngine()`.
- Settings are written through the engine's own surfaces: `world.<member> = { field: value }`
  for families, `createWorld` options, `world.quality`, `world.modules` (`stats`, `sky`, `physics`, `particles`, `terrain` today; the editor already
  follows `animation`, `audio`, `effects` and `foliage` by name; its own word, the project's
  switched-off modules, is `world.modules.editor`),
  `scene.sky`, `world.diagnostic`. `src/engine/engineSettings.ts` merges project and level.

## Architecture

| Path                       | Role                                                                                                                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/model/`               | The documents: `level.ts` (zod schema, single source of truth), `project.ts`, `edits.ts` (pure edits)                                                                                                                |
| `src/core/actions/`        | `defineAction` registry and `catalog.ts`: every capability, risk read/edit/files/destructive                                                                                                                         |
| `src/core/history.ts`      | Undo/redo (ported from ADS): coalesced snapshot commands                                                                                                                                                             |
| `src/stores/`              | zustand: `level`, `project`, `editor` (tools, debug, play, log, bridge)                                                                                                                                              |
| `src/engine/`              | The editor's world: `viewport.ts` (grid, outline, gizmo, picking), `gizmoTarget.ts` + `pivot.ts` (multi-selection, ported from ADS), `quadView.ts` + `panes.ts` (four views), `engineSchema.ts`, `engineSettings.ts` |
| `src/runtime/`             | The game, without React: level → engine scene (`build.ts`, `levelSync.ts`), play session, physics, scripts (`@game`, `game.d.ts`), HUD, input, exported player                                                       |
| `src/features/`            | One folder per panel or tool: shell, viewport, outliner, details, place, content, library, log, settings, code, play, export, compile, engine, project                                                               |
| `src/vfs/`, `src/project/` | Virtual file system (OPFS or a real folder via File System Access), project registry in IndexedDB                                                                                                                    |
| `src/mcp/`                 | Bridge client, WebMCP registration                                                                                                                                                                                   |
| `bridge/`                  | Node MCP server: HTTP + stdio, editor WebSocket, native model compiler jobs                                                                                                                                          |
| `src/templates/`           | The game templates                                                                                                                                                                                                   |
| `scripts/`                 | Engine checkout, engine bundle, schema generation, player bundle, translation pipeline (`i18n/`)                                                                                                                     |
| `docs/fr/`, `docs/en/`     | Documentation (French first)                                                                                                                                                                                         |

The level document is the truth; the engine scene is its projection. An edit is an action, an
action is one undo step (a drag is one step through its gesture id), and the viewport follows the
store.

## Code conventions

- TypeScript strict: no `any`, `type` rather than `interface`, no `as const`, every `as` carries
  a comment giving its reason.
- Prettier: 2 spaces, single quotes, no semicolons, width 100, `arrowParens: avoid`.
- Code and comments in English, and what an agent reads over MCP (an action's or a schema field's
  description); every UI string through i18n, in the 15 languages
  (`src/i18n/<language>/<section>.json`, one root per section, `fr` the reference): a new key is
  written in fr and en only, then `pnpm i18n:assemble`, a round translated by Sonnet sub-agents
  (`scripts/i18n/TRANSLATOR.md`), `pnpm i18n:apply` — the flow is in `docs/fr/architecture.md`
  (« Les langues »). The 13 others are built: edit them by hand only to correct a translation.
  The guards are `src/i18n/*.test.ts`, `src/known-keys.i18n.test.ts`,
  `src/dynamic-keys.i18n.test.ts`, `src/no-hardcoded-text.test.ts`,
  `scripts/i18n/assemble.test.ts`.
- async/await, `cn()` for classes, zod for every input that crosses a boundary.
- Comments say why, briefly. No commented-out code, no dead exports.
- Never write « Unreal » in code, comments, tests, action descriptions, UI strings, documents or
  file names: it is a reference, not something to cite. Say what the thing does. The navigation
  presets are named after what they do. Only the table of their former ids
  (`src/shared/domain/legacyNavigationPresets.ts`) keeps it; this rule and the translators' brief
  aside, no document names it. Nor is it cited under a veil (« the reference editor », « l’éditeur de
  référence », « the reference engine », « le moteur de référence », « another / foreign engine »,
  « other engines », `euphoria`, its tools `niagara` and `persona`), nor as « the reference » the
  editor is compared with (« as the reference does », « the reference’s … », « the reference
  Sequence editor », « a declared deviation », « comme / de / dans la référence », and in a help
  text « écart déclaré / assumé »), nor by a name of its source code in backticks or after `::`
  (a function's underscore suffix `ApplyPaintBucket_Add`, a type's one-letter prefix
  `FGrassVariety`, a flag's `b` prefix `bCastDynamicShadow`): the clause is deleted, never
  reworded. These are examples:
  every citation is forbidden; `src/no-unreal.test.ts` guards the forms above, across a line break
  too inside a comment (one after code included), a string cut by `+`, a template literal or a
  document's prose.

## Documentation

The engine's own documentation is https://www.trillion3d.com: `#/fr/learn` (course, guides),
`#/fr/api` (the reference of every class, function and option), `#/fr/examples` (runnable scenes
with their code), `#/fr/sandbox`. The Help menu and the `editor.help` action open them; read
them before guessing an engine API.

The editor's documents are in `docs/fr/`, listed in `README.md`. Read
`docs/fr/regles-panneaux.md` before touching a panel: one visual pattern (title row, bar, rule,
sections, lists, empty state), shared components only, no hand-written UI; anything new is asked
of the author first. `docs/fr/dependances.md` says what is greyed and why (rule 9 of that
pattern); `docs/fr/ecarts-moteur.md`, what the engine lacks; `docs/fr/architecture.md`, how the
editor is built; `docs/fr/audit-*.md`, the audits, one per domain.

## The way to write: ASD-STE100

Every answer to the maintainer, every agent's report and every text of rules follows the principles
of ASD-STE100 (Simplified Technical English, the aeronautics standard), applied to the text's language:
- One sentence, one idea. An instruction: 20 words at most. An explanation: 25 words at most.
- An instruction starts with its verb ("Run…", "Check…").
- Active voice. The subject says who does what.
- One word, one meaning. Always the same word for the same thing.
- No more than 3 nouns in a row. No jargon and no acronym without an explanation.
- A paragraph: 6 sentences at most. Steps go in a list or a table.
- The result first, then the useful detail. Nothing superfluous.
