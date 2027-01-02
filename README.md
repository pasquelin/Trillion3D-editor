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
| `pnpm validate`                                 | Types, the engine objects' gate (`check:joined`), tests and format          |
| `pnpm test`                                     | Every test file, each in a worker of its own, as the CI runs them           |
| `pnpm test:fast`                                | The same tests, sooner: the files without a DOM share their workers         |
| `pnpm test:changed`                             | Of those, the files a change since `develop` reaches                        |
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
| [`audit-formulaires.md`](docs/fr/audit-formulaires.md) | Every form held to one row pattern, and the cure |

The engine's own documentation is on [trillion3d.com](https://www.trillion3d.com). To contribute, read
[`CONTRIBUTING.md`](CONTRIBUTING.md) and [`AGENTS.md`](AGENTS.md).

## Deploy

The editor is published at https://editor.trillion3d.com, on the server of the Trillion3D site,
from its own folder. `.github/workflows/deploy.yml` builds it (`pnpm build`) on every push to
`main`; on a push to `main`, or a manual run asked to deploy, it also publishes it:

```bash
gh workflow run deploy.yml -f deploy=true --ref main
```

The build first checks that the pinned engine commit is on GitHub: if it is not, the run fails with
that reason and nothing is published. It then builds the model compiler a page runs
(`trillion3d-compiler.wasm`, which the engine does not commit) from a whole checkout of that commit,
its physics submodules included, with the engine's recipe (`build:compiler-wasm`): stable Rust and
its `wasm32-wasip1-threads` target, wasi-sdk 34.0 (checked against its SHA-256) and the runner's
CMake. The module is cached under the pinned commit, so only a run whose pin moved compiles it (the
Rust dependencies are cached too); `pnpm build` receives it through `TRILLION3D_COMPILER_WASM` and
refuses it unless it was built from the pinned sources. The deploy job gzips the text files,
transfers `dist/` with `rsync --delete-delay --delay-updates` to the editor's folder (leaving
`.well-known/` alone), then
checks that the published page, its service worker, a hashed script and the engine's WebAssembly
answer 200 with the headers below. The isolation headers it asks for are read from
`vite.config.ts` (`ISOLATION`), the ones the dev and preview servers send.

| Header                                               | On                               | Why                                                                                                                |
| ---------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Cross-Origin-Opener-Policy: same-origin`            | every answer                     | With the next one, the page is cross-origin isolated: the physics runs on several threads, the model compiler runs |
| `Cross-Origin-Embedder-Policy: credentialless`       | every answer                     | Keeps cross-origin images loadable without CORP headers                                                            |
| `Cache-Control: public, max-age=31536000, immutable` | `/assets/` (Vite's hashed names) | A new build writes new names                                                                                       |
| `Cache-Control: no-cache`                            | everything else                  | `index.html`, `project-sw.js` and the engine keep their names from build to build                                  |
| `Content-Type: application/wasm`                     | `.wasm`                          | The engine compiles its WebAssembly while it streams                                                               |

The editor is one page with no routes (the state lives in the browser, the only address parameter
is `?bridgePort=`), written once per language: English at the root, `/fr/`, `/de/`… each a folder
holding its `index.html` (`scripts/language-pages.ts`), which `try_files $uri $uri/` already serves.
An unknown path answers 404, and `/@project/…` is answered by the service worker, never by the
server.

What the server holds, as for the site:

- **The folder**, `/data/pasquelin/trillion3d-editor/`, beside the site's, owned by the deploy user
  and readable by nginx:

  ```bash
  sudo install -d -o <user> -g <user> -m 755 /data/pasquelin/trillion3d-editor
  ```

- **The nginx site**, `/etc/nginx/sites-available/editor.trillion3d.com`, linked into
  `sites-enabled/`, in two steps: its port 80 server alone first (`sudo nginx -t && sudo systemctl
  reload nginx`), so that the certificate can be asked; then the whole of it, tested and reloaded
  the same way. Each `location` carries both isolation headers: an `add_header` inside a
  `location` replaces the server's.

  ```nginx
  server {
      listen      80;
      listen      [::]:80;
      server_name editor.trillion3d.com;

      location /.well-known/acme-challenge/ { root /var/www/html; }
      location / { return 301 https://editor.trillion3d.com$request_uri; }
  }

  server {
      listen      443 ssl http2;
      listen      [::]:443 ssl http2;
      server_name editor.trillion3d.com;

      ssl_certificate     /etc/letsencrypt/live/editor.trillion3d.com/fullchain.pem;
      ssl_certificate_key /etc/letsencrypt/live/editor.trillion3d.com/privkey.pem;
      include /etc/letsencrypt/options-ssl-nginx.conf;
      ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

      root /data/pasquelin/trillion3d-editor;
      index index.html;

      # The `.gz` files the deploy writes beside each text file.
      gzip_static on;

      # A `types` block replaces the global table for this server: mime.types comes first.
      include /etc/nginx/mime.types;
      types {
          application/wasm        wasm;
          model/gltf+json         gltf;
          model/gltf-binary       glb;
      }
      default_type application/octet-stream;

      # One address a page: `/index.html` and `/fr/index.html` are the pages `/` and `/fr/` serve,
      # sent there for good, so a search engine indexes each page once. Read from `$request_uri`,
      # the address asked: `index` sends `/` to `/index.html` inside nginx, which never loops here.
      if ($request_uri ~ ^([^?]*/)index\.html(\?.*)?$) {
          return 301 $1$2;
      }

      # Vite's hashed files are kept a year — not on an error (no `always` on that header): a
      # missing file must not be remembered as missing.
      location /assets/ {
          add_header Cross-Origin-Opener-Policy same-origin always;
          add_header Cross-Origin-Embedder-Policy credentialless always;
          add_header Cache-Control "public, max-age=31536000, immutable";
          try_files $uri =404;
      }

      # The rest, named the same from build to build, is asked again on every visit. One page,
      # no routes: what is not a file is not found.
      location / {
          add_header Cross-Origin-Opener-Policy same-origin always;
          add_header Cross-Origin-Embedder-Policy credentialless always;
          add_header Cache-Control "no-cache" always;
          try_files $uri $uri/ =404;
      }
  }
  ```

- **The certificate**, asked once the port 80 server answers, from the web root the server's other
  sites use for the challenge (certbot's timer renews it and reloads nginx):

  ```bash
  sudo certbot certonly --webroot -w /var/www/html -d editor.trillion3d.com \
    --deploy-hook "systemctl reload nginx"
  ```

- **A deploy key restricted to that folder**, write-only, made once on any machine:

  ```bash
  ssh-keygen -t ed25519 -N '' -C github-actions-trillion3d-editor -f trillion3d-editor-deploy
  ```

  Its public half goes in the deploy user's `authorized_keys`:
  `command="/usr/bin/rrsync -wo /data/pasquelin/trillion3d-editor",restrict ssh-ed25519 AAAA… github-actions-trillion3d-editor`.

- **Four repository secrets**: `DEPLOY_SSH_KEY` (the private key), `DEPLOY_KNOWN_HOSTS` (the
  server's host key line), `DEPLOY_TARGET` (`<user>@<host>`) and `DEPLOY_SSH_PORT`. The last three
  hold the same values as the site's. Until they are set, the deploy job fails with the list of
  those missing; the build stays green. A run started before the secrets were set does not see
  them: rerun only its deploy job, `gh run rerun <id> --failed`.

  ```bash
  gh secret set DEPLOY_SSH_KEY < trillion3d-editor-deploy
  ssh-keyscan -p <port> -t ed25519 <host> | gh secret set DEPLOY_KNOWN_HOSTS
  gh secret set DEPLOY_TARGET --body '<user>@<host>'
  gh secret set DEPLOY_SSH_PORT --body '<port>'
  ```

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE): noncommercial use, study, research and personal projects are
free; any commercial use needs a separate licence from the copyright holder. Third-party dependencies
and the Trillion3D engine keep their own licences.
