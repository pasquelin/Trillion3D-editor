import { z } from 'zod'
import { defineAction, runPart, type ActionDef } from '@/core/actions/registry'
import { openFile } from '@/features/document/documentKinds'
import { settleSequenceEditor } from '@/features/sequenceEditor/sequenceEditorTrail'
import {
  dropDocuments,
  KEPT,
  LeavingAnswer,
  wasKept,
} from '@/features/shell/Document/unsavedDocuments'
import { revealPanel } from '@/features/shell/panels'
import { modelHolding } from '@/model/compiledModel'
import { isModelImage, modelImageFile } from '@/model/modelImage'
import { assetKindOf, type AssetKind } from '@/model/project'
import { movedHint } from '@/project/layoutMigration'
import { noProject, projectFs, useProjectStore } from '@/stores/project'
import { decoder, normalizePath } from '@/vfs/types'
import { bytesToBase64 } from '@shared/base64'
import { revealEntry } from './contentStore'
import { listEntries } from './fileOps'

/** Reading the project's files: listing, reading, opening, showing one in the Content Browser. */

const MB = 1024 * 1024
const TEXT_LIMIT = 5 * MB
const BASE64_LIMIT = 20 * MB
const LIST_LIMIT = 2000

const TEXT_KINDS = new Set<AssetKind>([
  'level',
  'script',
  'data',
  'text',
  'gui',
  'inputMap',
  'animationGraph',
  'levelSequence',
  'particleSystem',
  'dataTable',
  // glTF is JSON, and a sky's holds no binary: an agent reads it as text.
  'skybox',
  'hlodLayer',
  'ragdollAsset',
])

export async function existingFile(path: string) {
  const clean = normalizePath(path)
  const entry = await projectFs().stat(clean)
  if (!entry)
    throw new Error(
      `No file at ${clean}.${movedHint(path, useProjectStore.getState().roles)} Call files.list to see what exists.`,
    )
  return entry
}

export const FILE_READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'files.list',
    title: 'actions.files.list',
    description:
      "Lists the files and folders of a project folder (default: the project root, which holds the game's folders, each found by the role its marker gives it: Scenes, Scripts, Images, Models, Audio, GUI, Controls, Animations — plus Data and Terrain, found by name). Each entry has path, kind (file|folder|model), asset (level for a scene, script, texture, model, audio, data, text, gui, inputMap, animationGraph, other or folder), size in bytes (0 for a folder or a model) and modified (ms since epoch). A compiled model — a folder holding the compiler's native/…/manifest.json, e.g. Models/Hero — is ONE entry, kind model, with manifest: the path a model actor's source takes (level.addActor { kind: \"model\", patch: { source } }); what it holds (its sources, native/) is left out unless insideModels, and listing the model's own path as dir lists it. recursive lists everything below. The .trash folder is left out unless includeTrash; the editor's own dotted files (the manifest .project.json, the folder-role markers, .index/) are never listed. At most 2000 entries; truncated says when more exist.",
    input: z.object({
      dir: z.string().default('').describe('Project path of the folder, e.g. "Images"'),
      recursive: z.boolean().default(false),
      includeTrash: z.boolean().default(false),
      insideModels: z
        .boolean()
        .default(false)
        .describe("Lists a compiled model's own files and folders instead of the one model entry"),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ dir, recursive, includeTrash, insideModels }) => {
      const clean = normalizePath(dir)
      const folder = clean ? await projectFs().stat(clean) : null
      if (clean && folder?.kind !== 'folder') throw new Error(`No folder at ${clean}`)
      const entries = await listEntries(projectFs(), clean, {
        recursive,
        includeTrash,
        groupModels: !insideModels,
      })
      return {
        dir: clean,
        truncated: entries.length > LIST_LIMIT,
        entries: entries
          .slice(0, LIST_LIMIT)
          .map(({ path, kind, asset, size, modified, manifest }) =>
            manifest
              ? { path, kind: 'model', asset, size, modified, manifest }
              : { path, kind, asset, size, modified },
          ),
      }
    },
  }),
  defineAction({
    name: 'files.read',
    title: 'actions.files.read',
    description:
      'Reads a project file. as "text" (UTF-8; the default for scenes, scripts, JSON and text files, refused above 5 MB) or "base64" (the default for pictures, models, audio; refused above 20 MB). Returns path, size, modified and text or base64.',
    input: z.object({
      path: z.string().min(1).describe('Project path, e.g. "Scripts/Rotator.ts"'),
      as: z.enum(['text', 'base64']).optional(),
    }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path, as }) => {
      const entry = await existingFile(path)
      if (entry.kind === 'folder') throw new Error(`${entry.path} is a folder: call files.list`)
      const mode = as ?? (TEXT_KINDS.has(assetKindOf(entry.path)) ? 'text' : 'base64')
      const limit = mode === 'text' ? TEXT_LIMIT : BASE64_LIMIT
      if (entry.size > limit)
        throw new Error(
          `${entry.path} weighs ${entry.size} bytes, over the ${limit / MB} MB a ${mode} read returns`,
        )
      const bytes = await projectFs().read(entry.path)
      const { path: at, size, modified } = entry
      return mode === 'text'
        ? { path: at, size, modified, text: decoder.decode(bytes) }
        : { path: at, size, modified, base64: bytesToBase64(bytes) }
    },
  }),
  defineAction({
    name: 'files.open',
    title: 'actions.files.open',
    description:
      'Opens a project file in the editor, as a double-click in the Content Browser does: a .scene.json in the scene editor (as level.open does, saveFirst or discardUnsaved settling the open scene’s unsaved work), a script, JSON or text file in the code editor, a 3D model’s source file in its preview tab, compiled first when it is not yet, a picture in the image editor (PNG, JPEG, WebP, GIF, AVIF, and in floats a .hdr or .exr sky), a video or a KTX2 in the viewer (skybox.openPicture opens the sky made of a picture, as a double-click on a picture of the skyboxes folder does), a .ui.json in the GUI editor, a control map (.input.json) or an animation graph (.anim.json) in its own editor (Simple, Expert and JSON views), a Level Sequence (.seq.json) in a tab of its own — its own view of the open scene’s world when it works with that scene, else a stage of its own, no scene needed, its stand-ins with it, its tracks in the Sequence editor below — one at a time: one on the Sequence editor’s trail is gone back up to, in that tab’s place, asking nothing; any other starts a trail of its own, saveFirst or discardUnsaved settling first the unsaved work of every sequence the trail went into —, an avatar (.avatar.json) in its tab, and an image a glTF model carries (`Models/Car.glb#images/2.png`, model.listImages) in the image editor, as image.open does. A folder is shown in the Content Browser. A compiled model (its folder, or a file inside it) is selected in the Content Browser; place it in the scene with level.addActor { kind: "model", patch: { source: <its manifest> } } instead. A file whose editor is of an engine module the project switched off (a .physics.json while the physics is off, a sky while the sky is off, a .particles.json while the particles are off, modules.list) is refused, saying so: its file stays as it is.',
    input: LeavingAnswer.extend({ path: z.string().min(1) }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ path, ...answer }, source) => {
      // An image inside a model is no file of the project: the image editor reads it out of it.
      if (isModelImage(path)) {
        await runPart('image.open', { path }, source)
        return { path, opened: 'image' }
      }
      const entry = await existingFile(path)
      // A model is one asset, shown as a folder is: picked in the Content Browser.
      const shown =
        (await modelHolding(projectFs(), entry.path)) ??
        (entry.kind === 'folder' ? entry.path : null)
      if (shown !== null) {
        revealEntry(shown)
        revealPanel('content')
        return { path: shown, opened: 'contentBrowser' }
      }
      const kind = assetKindOf(entry.path)
      if (kind === 'level') {
        const opened = await runPart('level.open', { path: entry.path, ...answer }, source)
        return wasKept(opened) ? opened : { path: entry.path, opened: 'level' }
      }
      if (kind === 'levelSequence') {
        const dropped = await settleSequenceEditor(source, answer, entry.path)
        if (!dropped) return KEPT
        // In the tick the Sequence editor shows the next one: its view of the one left would read it back.
        dropDocuments(dropped)
      }
      const opened = openFile(entry.path)
      if (!opened) throw new Error(`No editor tab opens ${kind} files (${entry.path})`)
      return { path: entry.path, opened }
    },
  }),
  defineAction({
    name: 'files.reveal',
    title: 'actions.files.reveal',
    description:
      'Shows a file or folder to the user in the Content Browser: the panel opens, browses the folder holding it and selects it. A file inside a compiled model (its manifest, its sources) shows the model, which the browser draws as one asset; an image a glTF model carries (`Models/Car.glb#images/2.png`) shows the model file it is in. Changes no file. Returns the path shown.',
    input: z.object({ path: z.string().min(1) }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => {
      // An image inside a model is no file of the project: the file holding it is.
      const entry = await existingFile(modelImageFile(path))
      const shown = (await modelHolding(projectFs(), entry.path)) ?? entry.path
      revealEntry(shown)
      revealPanel('content')
      return { path: shown }
    },
  }),
]
