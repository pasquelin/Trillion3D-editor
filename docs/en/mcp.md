# Driving the editor with an AI agent (MCP)

Every capability of Trillion3D Editor is an **action**, and every action is an MCP tool
(`level.addActor` → `level_addActor`). A renamed action still answers to its earlier name, as an
action or a tool (`physicsAsset.create` and `physicsAsset_create` are `ragdollAsset.create`), so an
agent that kept them is not lost. An agent reaches them through the **MCP bridge**, a small
Node process on your machine that sits between the agent and the editor page:

```
agent ──MCP──▶ bridge (127.0.0.1:5198) ──WebSocket──▶ editor page (localhost:5199) ──▶ actions
```

The bridge listens on the loopback interface only. The editor page connects to it by itself and
keeps retrying quietly; the status bar shows **AI connected** once it is linked. Without a bridge,
the browser logs each failed try in its console: click the AI status in the status bar and untick
**Connect Claude** (the same choice as Settings › Way in (MCP)), and the page stops looking.
Ticked again, it looks again at once.

## 1. Start the editor and the bridge

```sh
pnpm dev       # the editor, http://localhost:5199 (open it in Chrome or Edge: WebGPU)
pnpm bridge    # the bridge, MCP at http://127.0.0.1:5198/mcp
```

`pnpm bridge` prints its addresses and whether it found the model compiler. You can skip it when
the agent starts the bridge itself over stdio (`pnpm mcp`, below).

## 2. Connect an agent

Use `127.0.0.1`, not `localhost`: the bridge does not listen on IPv6.

### Claude Code

HTTP, with `pnpm bridge` running:

```sh
claude mcp add --transport http trillion3d http://127.0.0.1:5198/mcp
```

Or stdio: Claude Code starts the bridge itself. Node 22.18 or later runs the TypeScript directly:

```sh
claude mcp add trillion3d -- node /path/to/Trillion3D-Editor/bridge/server.ts --stdio
```

When another bridge already holds the port (a `pnpm bridge`, or a second Claude Code session),
the stdio process forwards to it, and takes the port over if that bridge stops.

### Claude Desktop

In `claude_desktop_config.json` (Settings › Developer › Edit Config):

```json
{
  "mcpServers": {
    "trillion3d": {
      "command": "node",
      "args": ["/path/to/Trillion3D-Editor/bridge/server.ts", "--stdio"]
    }
  }
}
```

Claude Desktop does not read your shell's `PATH`. If it starts an older Node, give the full path
from `which node` as `command`.

### Cursor and other clients

Streamable HTTP (`.cursor/mcp.json`, or your client's equivalent):

```json
{ "mcpServers": { "trillion3d": { "url": "http://127.0.0.1:5198/mcp" } } }
```

The stdio form above (`command` + `args`) also works in any client that spawns servers.

### Agents inside the browser

The page also offers every action to an agent that runs in the browser itself:

- **WebMCP**: when the browser has `document.modelContext` (or the older
  `navigator.modelContext`), each action is registered as a WebMCP tool.
- **`window.trillion3d`**, always there, for automation agents that run page scripts:
  `trillion3d.listActions()` and `await trillion3d.runAction('level.addActor', { kind: 'mesh', shape: 'box' })`.

## The editor published on a site

Published, the editor is only static files: each visitor opens it in their browser, and their own
Claude drives it through a bridge running on **their** computer. The site receives nothing, and a
visitor without Claude sees no trace of it.

1. In the published editor, **Help › Connect an AI** shows the command to copy. It already carries
   the site's address, read from the page itself:

   ```sh
   claude mcp add trillion3d -- npx -y @pasquelin/trillion3d-mcp --stdio --origin <site address>
   ```

2. Paste it once in a terminal: Claude Code then knows how to start the bridge.
3. Turn on **Connect Claude** in the same window. The browser keeps the choice; while it is off,
   the page looks for no bridge.

The bridge lets in the pages of the addresses given with `--origin` (and the development server)
only: another site open in the browser cannot plug into it. Chrome may ask once for local network
access, since the page reaches `127.0.0.1`.

The package is built with `pnpm bridge:package` (`packages/trillion3d-mcp/`); publishing it to npm
is done by hand.

## 3. What the agent sees

- Every editor action, with its JSON Schema, a description and its risk
  (`read`, `edit`, `files`, `destructive`; removed files go to `.trash/`).
- `bridge_status`: whether an editor is connected, its project, how many tools it offers, and
  whether the model compiler was found.
- `bridge_editor_url`: the editor's address; `{"open": true}` opens it in the default browser.
- Project paths, with no leading `/`, in AI Desktop Studio's layout: the folders at the root
  (`Scenes/Main.scene.json`, `Scripts/Rotator.ts`, `Images/brick.png`, `GUI/HUD.ui.json`,
  `Controls/character.input.json`, `Animations/character.anim.json`), each found by its role
  when it was renamed. The `level.*` actions keep their names and work on the scene (a
  `.scene.json` file). An old path (`Content/…`, `.level.json`) that leads nowhere any more gets
  an error that names the new one. A `files.move` makes every document naming the moved file
  follow it (scenes, interfaces, control maps, graphs, a model's `.compile.json`, the
  manifest, scripts' strings); `followed` lists them. An open document follows its file, tab,
  unsaved edits and history included. `from` may list several paths, moved together into the
  folder `to` in one batch.
- The centre's tabs: `editor.state` lists them (`documents`: kind, path, title, unsaved work).
  `editor.closeDocument {path, kind?, others?}` closes one (`"level"` for the scene, `kind` for one
  view of a file open twice, `others: true` for all the others). A tab holding unsaved work is
  never closed silently: the agent passes `saveFirst` or `discardUnsaved`, else the call is
  refused and nothing closes. Two views of one file both holding unsaved work among the tabs to
  close (without `kind`, or with `others: true`) are refused: saved one after the other, the
  second would write over the first; close them one at a time, with `kind`. The answer gives
  `closed`, `open` and, for a tab gone meanwhile, `notes`. Every action taking
  `saveFirst` / `discardUnsaved` is at least of risk `files`.
- A project zip: `project.importZip {base64, into}`. `into: "new"` (the default) makes it a new
  project, opened in place of this one; `into: "open"` lays its files into the open project,
  which stays open with its settings and unsaved work: each file in the folder of the same role
  (`Scenes`, `Models`…), the zip's manifest, role markers and collections left out. Nothing is
  overwritten: a name already taken gets a number (`lamp 2.glb`, with its model folder
  `lamp 2`) and the zip's scenes follow. Either way, the models its scenes name are then compiled
  (`compile.prepare`); the answer gives them in `models`. A person who drops a project zip, or
  goes through **File › Import Project (.zip)**, is asked.

Good first calls are `editor_state`, `editor_listActions` and `project_templates`. Agents check
their work with `viewport_screenshot`, which returns a picture. A refused action answers as a tool
error with its reason, in English. Every action an agent runs is written to the editor's Output Log.

`viewport_referenceImage { width?, height?, samples? }` draws the reference image of the view and
saves it as a PNG in the image folder. Each pixel is the mean of `samples`² whole frames (`samples` is
8 by default); the answer gives that total in `samplesPerPixel`. One side asked alone keeps the view's
shape. The drawing waits for the whole level to load. It takes up to several minutes. A long one
answers `{ taskId }`: `task_wait` follows it, `task_cancelLocalTask` stops it. Opening a
project, even the same one, stops it too.

If no editor page is connected, the agent still sees the full tool list (the bridge keeps the last
one it saw in `bridge/.cache/`), and each call answers with how to open the editor. A page that is
reloading is waited for for up to 5 seconds.

## One editor at a time

The bridge drives one page. The page you open last takes it over, and the previous one goes quiet
until you come back to it. A tab in the background never takes the bridge from a visible one: when
every open tab reloads at once, the visible one keeps the bridge.

To run a second editor with its own bridge, give the bridge another port and the page the same one:

```sh
T3D_BRIDGE_PORT=5298 pnpm bridge
# then open http://localhost:5199/?bridgePort=5298
```

## Model compiling

The editor turns `.glb`, `.gltf`, `.fbx`, `.obj`, `.usd`/`.usdz`, `.blend` and other models of the
project into the engine's streamed format. **By default the page compiles by itself**, with no
bridge: the engine's compiler built for WebAssembly (`prepareInBrowser`), fetched with the first
compile, its HLODs baked on the page's WebGPU. The bridge runs the native compiler
`trillion3d-compiler` when asked to (`runner: "bridge"`), or in the page's place when the page
cannot: editor published without the module, page not isolated, HLOD without WebGPU, not enough
memory (a page holds 3.5 GB) or GPU. The job's log says why. The bridge looks for the native
compiler in `TRILLION3D_COMPILER_BIN`, then in the Trillion3D checkout named in `package.json`
(`trillion3d.repository`, built with `pnpm run build:native` there).

- Actions: `compile.model {path, options?, place?, runner?}` (returns at once with a job id),
  `compile.wait`, `compile.jobs`, `compile.cancel`, `compile.retry`, `compile.options` (every
  option, from the engine's `COMPILER_OPTIONS_SCHEMA`), `compile.getDefaults` and
  `compile.setDefaults` (the project's defaults, saved in `.project.json` under `compiler`).
- Missing models: `compile.prepare {scope: "level" | "project"}` compiles every model the open
  scene (or every scene of the project) names and the project holds no compile of — a project
  imported as a zip brings the sources alone (`Models/Lamp.glb`), not the compiled folders
  (`Models/Lamp/native/full/manifest.json`). The source is the one the last compile recorded in
  `.compile.json`, else the model file of the folder's name, beside it or inside it. The compiles
  run one after another as one task (`task.wait`), the most used models first, under the
  **Preparing the models** window; each model appears in the scene as soon as it is compiled.
  Opening a scene does this for its own models, `project.importZip` for the whole project.
  Answers `task` (null when nothing was missing), `jobs`, `unsourced` (no source in the project)
  and `refused` (compiles refused, with why).
- Per-model settings (World Grid settings and HLOD Layers, for one model):
  `compile.getModelSettings` and `compile.setModelSettings` (its own options, in
  `<model folder>/.compile.json`, each replacing the project's whole option), `compile.setHlodLayers`
  and `compile.renameHlodLayer` (its HLOD layers), `compile.setPartitionGrids` and
  `compile.renameGrid` (its streaming grids), `compile.listObjects` and `compile.setObjectSettings`
  (each object, whatever the source's format, by its node's name, or by its rank `index` when no
  name is its own: HLOD layer, inclusion, keep as itself, spatial loading,
  runtime grid, draw distances, far field) and `compile.rebuild` (Build HLODs for that
  model). A model is named by its folder, a file inside it or its source. `model.open` opens a
  glTF model as a scene, in its own tab: its nodes are actors there, edited by the scene's
  actions; `mode` opens it in one of its modes (`editor.setMode`: `select` its mesh, `skeleton`,
  `animation`, `sculpt`). In its Animation mode the `character.*` actions show and retarget motions
  on it, naming the model by its glTF file. `runtimeGrid` also takes a preset distance (`VeryNear`,
  `Near`, `Medium`, `Far`, `VeryFar`, `Horizon`, `Distant`), made into a grid.
- A scene's loading and HLOD: HLOD layers are `.hlod.json` files (`hlodLayer.list`,
  `hlodLayer.get`, `hlodLayer.create`, `hlodLayer.createChain` — the engine's default chain —,
  `hlodLayer.set`, `hlodLayer.update`, `hlodLayer.save`, `hlodLayer.undo`, `hlodLayer.redo`);
  `level.getPartition`, `level.setDefaultHlodLayer` (the scene's default layer),
  `level.setHlodForever` (the last stand-ins at any distance), `level.setPartitionGrids` and
  `level.renamePartitionGrid` (its loading distances), `level.setActorPartition` (an actor's
  distance, a preset included, always loaded, its layer by path, its draw distances).
  `level.buildHlod` builds the scene's HLODs: its model actors compiled as one world
  (`.t3dworld`), one partition and one chain of stand-ins over every building, written to
  `<scene folder>/<name>_HLOD/`; it answers at once with the job (`compile.wait`) and `leftOut`,
  the actors left out with the reason. The edit view draws that world in place of the actors
  while none of them changed. `viewport.showHlodLevel {level}` forces a level everywhere in the
  view; `{level, actor}` shows that actor's stand-in alone, on the cell of the built world holding
  it (`standIn` says whether it has one).
- Long tasks of the editor itself (a sky export): `skybox.export` answers within 50 s, else with
  `{ taskId }`; `task.wait {taskId, seconds}` waits at most 50 s and answers the task as it
  stands, `tasks.list` lists those running and `task.cancelLocalTask {taskId}` stops one (what was
  already written stays).
- The result goes to `Models/<Name>/`; its `native/<scope>/manifest.json` is the `source`
  of a model actor: `level.addActor {"kind": "model", "patch": {"source": "…/manifest.json"}}`,
  or `place: true` on `compile.model`.
- In the editor: the **Compilation** window (jobs, progress, log, cancel, retry) and the
  **Compiler options** window.

In the page, the source and the files beside it are read from the project, the previous compiled
folder is handed back to the compiler (what did not change is kept) and only the changed files are
written. On the bridge, the page uploads the source files, the compiler runs there, and the page
downloads the compiled files. Both write the same `native/full/manifest.json`, one job at a time.
`compile.jobs` gives `runner` (`page` or `bridge`) and, for the page, `peakMemoryBytes`. A page
that closes cancels its jobs.

The page's module (`trillion3d-compiler.wasm`, 17 MB) is not versioned by the engine:
`pnpm engine:build` takes it from `TRILLION3D_COMPILER_WASM`, `.engine/` or the engine repository,
checks it against the pinned commit and refuses a missing module or one of another commit.
`TRILLION3D_COMPILER_WASM=none` publishes the editor without it; models then compile through the
bridge. A site that publishes the editor must send `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: credentialless` (or `require-corp`), as the dev server does.

## Engine modules

The engine's features are modules, switched on or off for the whole project (Edit › Modules…,
saved in `.project.json` under `modules`: only a module switched off is written there). The engine
lists five today: the sky, the stats overlay, the physics, the particles and the terrain. The editor
already follows four more by name: the animation (`animation`), the audio (`audio`), the image
effects (`effects`) and the foliage (`foliage`). `modules.list` returns them once the engine ships
with them, and `modules.set` refuses a name the engine does not have.

- `modules.list` (read): for each module, in the engine's order, `name`, `summary`, `requires`,
  `requiredBy`, `enabled` and `uses`, what the project's scenes and files hold of it, counted over
  every scene (the physics: `bodies`, `constraints`, `machines`, `ragdolls`, `ragdollAssets`,
  `characters`; the sky: `skies`, `hungSkies`, `skyFiles`; the particles: `effects`,
  `particleSystems`; the terrain: `landscapes`, `scatters`, `grass`; the animation:
  `sequencePlayers`, `sequences`, `animatedModels`, `animationGraphs`, `motions`, `filmCameras`;
  the audio: `ambientSounds`, `audioVolumes`, `soundFiles`; the fog: `fogSpheres`;
  the planar reflections: `mirrors`; the cube captures: `cubeCaptures`;
  the water: `waters`, `waterExclusions`; the image effects:
  `bloomScenes`, `blurScenes`, `focusScenes`, `focusCameras`; the foliage: `plantedScenes`, `unplantedScenes`, `foliageTypes`).
- `modules.set {name, enabled, withDependents?, acknowledgeUse?, saveFirst?, discardUnsaved?}`
  (risk `files`). Switching on also switches on the modules it requires. Switching off is refused,
  with the reason, while modules still on require it (unless `withDependents: true`, which switches
  them off with it) and while the project uses it, the counts given (unless `acknowledgeUse:
true`). The open tabs of its documents (a ragdoll asset, a sky, a particle system, an animation graph, a
  sequence, a sound take) are closed; a tab with unsaved work is
  refused and nothing closes, unless `saveFirst` (saves, then closes) or `discardUnsaved` (drops
  it). Nothing is deleted: what the project holds of the module stays saved and comes back when it
  is switched on again; the tabs are not reopened. The answer gives the word written for each module
  touched: `true` on, `false` off.
- **An action of a switched-off module is refused** (it stays listed), with an error saying the
  module is switched off for this project and how to switch it back on: `modules.set { "name": "…",
"enabled": true }`. This holds for `level.addActor` / `level.updateActor` (the kind or fields of a
  switched-off module), `level.duplicate` / `level.paste` (an actor of a kind of the module), `levelSequence.spawn` / `updateSpawn` (a particle effect), the `particleSystem.*`, `terrain.*` and
  `foliage.addGrass` / `updateGrass` / `removeGrass` actions (the grass actions, which are the
  terrain's), what judges the foliage placed against the ground of a scene that has a terrain
  (`foliage.reapply`, `foliage.resimulate`, `foliage.select` in `invalid` mode,
  `foliage.transformSelected` with `snapToGround`), `engine.setActorFields` (a body's or a
  vehicle's fields) and opening a panel or a file of the module. The modules added:
  - the animation refuses the `levelSequence.*` and `animationGraph.*` actions, a motion's
    notifies, `model.open` in Animation mode, the animation fields of `level.addActor` /
    `updateActor` (`animation`, `animator`, `cine` and a camera's focus), the Sequence Player,
    `project.update` on `game.startSequence`, and `gui.addElement` / `gui.updateElement` writing a
    button's « play a sequence » click (`playSequence`), `gui.duplicateElements` copying one; it lets a script ask for a sequence:
    `game.sequence` and `game.playSequence` then answer a still handle, never `null`;
  - the audio refuses every `sound.*` and `audio.*` action and the Sequence editor's audio-lane actions
    (sound clips); `game.sound` and `game.playSound` can still be called and do nothing;
  - the image effects refuse `level.updateSettings` when its `post` changes or takes away the bloom
    (`bloom`, `bloomKernel`), the motion blur (`motionBlur`) or the depth of field (`depthOfField`) — the exposure, the curve, the vignette, the
    sharpening and the materials are not concerned —, and a camera's depth-of-field fields, which
    also need the animation;
  - the foliage refuses the Foliage mode's actions, the grass apart (the terrain's); `foliage.list`
    is refused only when both the foliage and the terrain are off, and lists the grass alone when
    only the foliage is;
  - `engine.setSettings` reads each family's module from the engine's schema (`engine.schema`,
    `families[].module`) and refuses the call as soon as one of its fields is of a family whose
    module is off (the sky's quality, for one).

  A scene keeps what it holds of the module.

## Template library

`library.list { kind?, family?, search? }` lists the starting points without filling an agent's
context: with nothing, each kind, its families and their counts; with `kind`, the id and name of every
template of it; with `family` or `search`, the templates found and what each does. Each kind gives the
action that makes one (`{ action: "particleSystem.create", field: "template" }`). Without `name`, the
action names the file after its template in the editor's language ("Medium blast", then
"Medium blast-2"), as a tile does. Search before building: a muzzle flash, rain on the lens, a
dolly shot or a shooter HUD already exist.

## Data tables

A table (`Data/*.table.json`) has named rows and typed columns (`text`, `number`, `boolean`,
`color`, `asset`); `Name`, the first column, holds each row's key. A script reads it with
`game.data`. `dataTable_create` { template: `empty` | `items` | `enemies` } makes one,
`dataTable_list` and `dataTable_get` read it. `dataTable_addRow`, `setRow`, `renameRow`, `removeRow`,
`moveRow`, `addColumn`, `setColumn`, `removeColumn` and `set` are each one step `dataTable_undo` and
`dataTable_redo` take back and redo; `dataTable_save` writes the file. A name taken twice, a value of
the wrong type and removing `Name` are refused, with the reason.

`dataTable_importCsv` { csv | from } replaces the rows: the first line holds the column names, and an
unknown or a missing column refuses the whole import, saying which. `dataTable_exportCsv` { to? }
answers with the text, and writes it to a new file with `to`.

## Landscape (terrain)

The terrain is AI Desktop Studio's format (the scene's `world.layers`: an OpenEXR float32
heightmap, edit layers of packed deltas, masks, ground materials, scatters), so an agent builds it
alone: `terrain.create {size?, resolution?, elevation?, noise?}` (flat, or hills from noise),
`terrain.generate {id, seed, kind, scale, octaves, …}`, `terrain.sculpt {id, tool:
raise|lower|smooth|flatten|paintMask, points: [[x, z], …], radius, strength, falloff}` (one stroke,
one undo step), `terrain.setMask`, `terrain.addEdit`, `terrain.setGroundMaterials`,
`terrain.paint {id, channel, points, …}`, `terrain.addScatter` / `updateScatter` /
`paintScatterMask` / `deriveScatterMask`, `terrain.heightAt {x, z}`, `terrain.list`,
`terrain.setLayers` (the whole list, like ADS's `world.setLayers`). `editor.setMode {mode:
'landscape'}` and `terrain.setBrush` arm the brush for a person.

## Exporting a scene as glTF

`export_scene { format?: "glb" | "gltf", folder?, download? }` writes the open scene, unsaved edits
included. `folder` writes it into a project folder and replaces no file. `download: false` only builds
it. The answer gives `files`, `written` and `losses`: each loss has its reason (`reason`), the actor's
name (`actor`) and the field (`field`). Tell the person these losses. The `gltfExport` module switched
off refuses the action.

## Web export

`export_game` builds a zip that plays in any WebGPU browser: `index.html`, the engine (less the
files only the project's switched-off modules ask: without the physics, neither its worker nor its
WebAssembly), the game runtime, the project's content and every script compiled to JavaScript. `{"download": false}` only
builds and checks it (a script that does not compile refuses with its file and line). Unzip it and
serve the folder over HTTP, for example `npx serve .`.

## Settings

| Variable                  | Default              | Meaning                                                                            |
| ------------------------- | -------------------- | ---------------------------------------------------------------------------------- |
| `T3D_BRIDGE_PORT`         | `5198`               | The bridge's port (the page follows with `?bridgePort=`)                           |
| `T3D_BRIDGE_TOKEN`        | none                 | When set, `/mcp` and `/status` require `Authorization: Bearer <token>`             |
| `T3D_PORT`                | `5199`               | The editor's dev server port; the bridge lets that page in and points agents to it |
| `T3D_EDITOR_ORIGINS`      | none                 | More editor page origins, comma separated (e.g. `http://localhost:4173`)           |
| `T3D_CALL_TIMEOUT_MS`     | `60000`              | How long one call waits for the editor's answer                                    |
| `TRILLION3D_COMPILER_BIN` | the checkout's build | The native model compiler, the bridge's                                            |

`T3D_CALL_TIMEOUT_MS` can only raise the wait: under `60000`, the waits an action holds open
(`task.wait`, `compile.wait`, `job.waitForCloudGeneration`, `skybox.export`, up to 50 s) would be cut
off, so the bridge keeps `60000` and says so when it starts.

With a token, give it to the client: `claude mcp add --transport http trillion3d
http://127.0.0.1:5198/mcp --header "Authorization: Bearer $T3D_BRIDGE_TOKEN"`. The stdio form reads
the same variable from its environment.

Security: loopback only; the WebSocket only accepts the editor's origins; MCP requests from a web
page of another origin, or naming another host, are refused; compile uploads need the connected
page's own session token.

## Troubleshooting

- **"No Trillion3D Editor page is connected"**: open http://localhost:5199 (`pnpm dev`) and wait
  for **AI connected** in the status bar. `bridge_status` tells.
- **`port 5198 is already in use`**: a bridge is already running (`curl http://127.0.0.1:5198/status`).
- **A call times out**: the editor tab is probably in the background, where browsers pause
  drawing. Bring it to the front.
- **A call or a file is too large**: one message carries at most 64 MB (base64 included).

The wire between the page and the bridge is described in `src/mcp/protocol.ts`.
