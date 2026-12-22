# Contributing to Trillion3D Editor

[`AGENTS.md`](AGENTS.md) holds the goal, the commands and the code conventions; this page says what a
change has to respect, and how it comes in.

## What a change respects

- **Every capability is an action.** A button calls an action of the registry (`src/core/actions`);
  nothing the interface can do is out of an agent's reach.
- **A look of its own.** AI Desktop Studio, which the editor began as a port of, is a reference
  worth reading, never a model to copy: what makes the editor clearer wins. Where the two differ is
  listed in [`docs/fr/audit-iso.md`](docs/fr/audit-iso.md).
- **One pattern for panels.** Shared components only, by the rules of
  [`docs/fr/regles-panneaux.md`](docs/fr/regles-panneaux.md). Anything new in the interface is asked of
  the author first.
- **What depends on something inactive is greyed.** It takes no change and its tooltip says what to
  turn on ([`docs/fr/dependances.md`](docs/fr/dependances.md)).
- **Every word in the 15 languages.** A key is written in French and English, then goes through the
  translation pipeline; the 13 others are built (`pnpm i18n:assemble`, `i18n:round`, `i18n:check`,
  `i18n:apply`).
- **The engine at its pin.** What the engine lacks goes into
  [`docs/fr/ecarts-moteur.md`](docs/fr/ecarts-moteur.md), and is added to the engine itself. Never edit
  `.engine/` or `.engine-types/`.

## Code

- TypeScript strict, in English: no `any`, `type` rather than `interface`, every `as` carries a comment
  giving its reason. Comments say why, briefly. No dead exports.
- Zod for every input that crosses a boundary.
- One test per changed behaviour, and a check in the real page for what a test cannot prove: look,
  layout, engine rendering.

## Tests

- While you work, run the test files you touched, or `pnpm test:changed`: the files your change since
  `origin/develop` reaches through its imports.
- `pnpm test:fast` runs every file sooner: the files without a DOM share their workers.
- The CI runs the full suite, each file isolated, on every pull request and at the merges into
  `develop`. That run decides whether `develop` is green.
- `pnpm test:changed` does not see a file a test reads from the disk without importing it, nor the
  contents of `.engine/` and `public/engine/`, which git ignores.

## Contribution workflow

The path of a change through GitHub.

1. Open an issue from the template, or name the one the change closes.
2. Run the tests of what you changed (`pnpm test:changed`). The CI of the pull request runs every
   gate: types, the engine objects' gate (`check:joined`), tests and format.
3. Open the pull request as a draft, from the template: what changed, the proof, and what is not
   proven. Its CI tests it meanwhile.
4. Before it leaves its draft, run a simplification pass and a code review, and say in it what they
   found.
