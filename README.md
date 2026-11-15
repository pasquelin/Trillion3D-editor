<div align="center">

# Trillion3D Editor

### A game editor in the browser, on the Trillion3D WebGPU engine, with every capability open to AI agents

[![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-2b2d30?logo=typescript&logoColor=3178c6)](tsconfig.json)
[![WebGPU](https://img.shields.io/badge/WebGPU-Trillion3D%20engine-2b2d30?logo=webgpu&logoColor=6fa8dc)](https://github.com/pasquelin/Trillion3D)
[![Node 22](https://img.shields.io/badge/Node-%E2%89%A522.18-2b2d30?logo=node.js&logoColor=6da95f)](#quick-start)
[![pnpm](https://img.shields.io/badge/pnpm-12-2b2d30?logo=pnpm&logoColor=f69220)](#quick-start)
[![Quality](https://github.com/pasquelin/Trillion3D-editor/actions/workflows/quality.yml/badge.svg)](https://github.com/pasquelin/Trillion3D-editor/actions/workflows/quality.yml)
[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial-2b2d30)](#licence)

**[Trillion3D ↗](https://www.trillion3d.com)** · **[Quick start](#quick-start)** · **[Documentation](#documentation)**

</div>

## What it is

A web page, with no Electron, in which a person or an AI makes a video game: levels, terrain, 3D
models, materials, lights, sky, physics, scripts, GUI, play mode and export.

- **AI first.** Every capability is one action in a registry (`src/core/actions`), exposed over MCP
  (`bridge/`) and WebMCP (`src/mcp/webmcp.ts`). A button calls an action, so nothing the interface
  can do is out of an agent's reach.
- **The whole engine.** Forms draw from `public/engine/schema.json`, generated from the engine's own
  tables, never from a hand-written list. What the engine lacks is listed in
  [`docs/fr/ecarts-moteur.md`](docs/fr/ecarts-moteur.md).
- **Modules.** The engine's features (sky, stats, physics) are switched on or off for a whole project
  in Edit › Modules…; the surfaces and actions tagged with a module follow it (see
  [`architecture.md`](docs/fr/architecture.md), « Les modules »).
- **A look of its own.** Shared components, one pattern for every panel, and 15 languages (ar de en
  es fr hi id it ja ko pt ru tr vi zh).
- **The document is the truth.** The level file (`src/model/level.ts`) is the single source; the
  engine scene is its projection. An edit is an action, an action is one undo step.

## Quick start

Needs Node 22.18 or later, pnpm 12, and a browser with WebGPU.

```bash
pnpm install
pnpm dev        # prepares the runtime, then serves the editor on http://localhost:5199
```

The first visit runs a GPU benchmark: the canvas stays blank for a few seconds.

| Command                                         | What it does                                                                |
| ----------------------------------------------- | --------------------------------------------------------------------------- |
| `pnpm dev`                                      | Prepares the runtime (engine checkout, bundle, schema, player), then Vite   |
| `pnpm dev:fast`                                 | Vite only, when the runtime is already prepared                             |
| `pnpm bridge` / `pnpm mcp`                      | The MCP bridge on 127.0.0.1:5198 (HTTP) / over stdio                        |
| `pnpm validate`                                 | Types, tests and format                                                     |
| `pnpm engine:schema`                            | Regenerates `public/engine/schema.json` from the engine tables              |
| `pnpm i18n:assemble`                            | Builds the 13 translated languages from French and English                  |
| `pnpm i18n:round` / `i18n:check` / `i18n:apply` | Translates the lines that changed: the parts, the checker, the merge back   |

## The engine

The engine is pinned: `package.json` names its commit (`trillion3d.commit`), and `pnpm engine` checks
it out under `.engine/`. Neither `.engine/` nor `public/engine/` is tracked.

| Variable                | What it does                                                                |
| ----------------------- | --------------------------------------------------------------------------- |
| `TRILLION3D_REPOSITORY` | Where to fetch the pinned commit from, instead of the folder `package.json` names |
| `TRILLION3D_ENGINE`     | Links `.engine` to a local engine checkout, to work against a changing engine |

## Documentation

French first, in [`docs/fr/`](docs/fr).

| Document                                            | What it holds                                  |
| --------------------------------------------------- | ---------------------------------------------- |
| [`guide.md`](docs/fr/guide.md)                      | Using the editor                               |
| [`architecture.md`](docs/fr/architecture.md)        | How it is built, for contributors              |
| [`scripts.md`](docs/fr/scripts.md)                  | The `@game` script API                         |
| [`mcp.md`](docs/fr/mcp.md) ([English](docs/en/mcp.md)) | Connecting an AI                            |
| [`bibliotheque.md`](docs/fr/bibliotheque.md)        | The template library                           |
| [`regles-panneaux.md`](docs/fr/regles-panneaux.md)  | The one visual pattern every panel follows     |
| [`dependances.md`](docs/fr/dependances.md)          | What is greyed, and why                        |
| [`ecarts-moteur.md`](docs/fr/ecarts-moteur.md)      | What the engine lacks                          |

The engine's own documentation is on [trillion3d.com](https://www.trillion3d.com). To contribute, read
[`CONTRIBUTING.md`](CONTRIBUTING.md) and [`AGENTS.md`](AGENTS.md).

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE): noncommercial use, study, research and personal projects are
free; any commercial use needs a separate licence from the copyright holder. Third-party dependencies
and the Trillion3D engine keep their own licences.
