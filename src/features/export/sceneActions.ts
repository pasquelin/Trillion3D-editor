import { z } from 'zod'
import { defineAction, isPersonSource, type ActionDef } from '@/core/actions/registry'
import { loadEngine } from '@/engine/loadEngine'
import { projectModules } from '@/engine/openProjectModules'
import { downloadBytes } from '@/features/content/bytes'
import { editablePath, refuseTrash } from '@/features/content/fileGuards'
import { zipFiles } from '@/features/content/zip'
import { askConfirm } from '@/features/shell/dialogStore'
import { i18n } from '@/i18n/i18n'
import { writeLog } from '@/stores/editor'
import { noScene, requireLevel } from '@/stores/level'
import { aimAtProject, requireOpenProject, writableWhileOpen } from '@/stores/project'
import { contentTypeOf, editorAssets } from '@/vfs/projectUrls'
import type { FileSystem } from '@/vfs/types'
import type { OwnReason, SceneGltf, SceneLoss } from './sceneGltf'

/** The open scene as a glTF file another tool reads. */

/** The families a person reads the reasons under: one line each, never the engine's code. */
const FAMILIES: Readonly<Partial<Record<string, string>>> = {
  model: 'model',
  'actor-kind': 'actor-kind',
  behaviour: 'behaviour',
  'light-files': 'light-files',
  shadow: 'shadow',
  'camera-look': 'camera-look',
  'light-kind': 'light-kind',
  'material-file': 'material-file',
  'material-kind': 'material-replaced',
  'material-domain': 'material-replaced',
  'material-graph': 'material-replaced',
  'material-switch': 'material-changed',
  'material-map': 'material-changed',
  'material-side': 'material-changed',
  'material-blending': 'material-changed',
  'metal-rough-split': 'material-changed',
  'normal-scale': 'material-changed',
  'texture-transform': 'material-changed',
  'uv-set': 'material-changed',
  picture: 'picture',
  'texture-image': 'picture',
  landscape: 'landscape',
  scatter: 'scatter',
  foliage: 'foliage',
  surroundings: 'surroundings',
} satisfies Record<OwnReason, string> & Record<string, string>

/** How many names a line gives before it counts the rest. */
const NAMES_SHOWN = 6

/** The names of a line, each once, and how many more there are. */
function namesOf(losses: readonly SceneLoss[], field: boolean): string {
  const all = [...new Set(losses.flatMap(loss => (field ? loss.reason : (loss.actor ?? []))))]
  const shown = all.slice(0, NAMES_SHOWN).join(', ')
  const more = all.length - NAMES_SHOWN
  return more > 0 ? i18n.t('export.scene.more', { names: shown, more }) : shown
}

/** What the file does not hold, in a person's words: a line per kind of loss. */
export function lossLines(losses: readonly SceneLoss[]): string[] {
  const families = new Map<string, SceneLoss[]>()
  for (const loss of losses) {
    const family = FAMILIES[loss.reason] ?? 'other'
    families.set(family, [...(families.get(family) ?? []), loss])
  }
  return [...families].map(([family, held]) =>
    i18n.t(`export.scene.losses.${family}`, { names: namesOf(held, family === 'other') }),
  )
}

/** Writes the files into a project folder, refusing to replace any: all are checked first. */
async function writeInto(
  fs: FileSystem,
  folder: string,
  files: SceneGltf['files'],
): Promise<string[]> {
  const paths = [...files].map(([name, bytes]) => ({
    path: editablePath(folder ? `${folder}/${name}` : name),
    bytes,
  }))
  for (const { path } of paths) {
    refuseTrash(path)
    if (await fs.stat(path)) throw new Error(`${path} exists: choose another folder, or delete it`)
  }
  for (const { path, bytes } of paths) await fs.write(path, bytes)
  return paths.map(({ path }) => path)
}

/** Hands the files to the browser: the one file as it is, a `.gltf` and its `.bin` in a zip. */
async function download(files: SceneGltf['files']): Promise<string> {
  const [first] = files
  if (!first) throw new Error('The export wrote no file')
  const [name, bytes] = first
  if (files.size === 1) {
    downloadBytes(bytes, name, contentTypeOf(name))
    return name
  }
  const zip = name.replace(/\.gltf$/, '-gltf.zip')
  downloadBytes(await zipFiles(files), zip, 'application/zip')
  return zip
}

export const SCENE_EXPORT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'export.scene',
    title: 'actions.export.scene',
    description:
      "Writes the open scene, unsaved edits included, as a glTF 2.0 file another tool reads: format glb (one binary file, the default) or gltf (a .gltf and the .bin beside it, zipped when downloaded). It holds every actor's node, name, pose, parent and visibility, the shapes with their materials and pictures, the point, spot and directional lights, and the cameras. glTF cannot hold everything: `losses` lists each thing left out or written otherwise — reason, the actor's name, the field —: a compiled model (an empty node: its triangles are on the GPU; its source file is the one to share), a trigger, a fog sphere, a sound, a particle effect, a joint, a player start (empty nodes), physics and components, the landscape, the scattered props, the foliage, the sky and the image settings, a shadow switched off, a camera's focus, overscan and post-process, a material graph, a wireframe or flat-shaded material, an ambient, sky or rectangle light… Read it and tell the person. folder writes the files into a project folder instead of a download (no file is replaced). A person is shown the losses and asked first.",
    input: z.object({
      format: z.enum(['glb', 'gltf']).default('glb'),
      folder: z
        .string()
        .optional()
        .describe('A project folder to write into, e.g. "Exports"; "" is the root'),
      download: z
        .boolean()
        .default(true)
        .describe(
          'Without folder: hand the file to the browser; false only builds it and lists the losses',
        ),
    }),
    risk: 'files',
    module: 'gltfExport',
    unavailable: noScene,
    run: async ({ format, folder, download: handed }, source) => {
      const level = requireLevel()
      // The project the scene is of: its pictures are read, and its file written, there alone.
      const out = writableWhileOpen(aimAtProject())
      const [engine, { sceneAsGltf }] = await Promise.all([loadEngine(), import('./sceneGltf')])
      const { files, losses } = await sceneAsGltf(
        engine,
        level,
        editorAssets,
        projectModules(),
        format,
      )
      requireOpenProject(out)
      const lines = lossLines(losses)
      if (isPersonSource(source) && lines.length > 0) {
        const goes = await askConfirm(
          i18n.t('export.scene.title'),
          [i18n.t('export.scene.body'), ...lines].join(' '),
          i18n.t('export.scene.confirm'),
        )
        if (!goes) return { cancelled: true }
        requireOpenProject(out)
      }
      const written =
        folder !== undefined
          ? await writeInto(out, folder, files)
          : handed
            ? [await download(files)]
            : []
      if (written.length > 0)
        writeLog('info', 'export', i18n.t('export.scene.done', { file: written.join(', ') }))
      for (const line of lines) writeLog('warning', 'export', line)
      return {
        files: [...files].map(([name, bytes]) => ({ name, bytes: bytes.byteLength })),
        written,
        losses,
      }
    },
  }),
]
