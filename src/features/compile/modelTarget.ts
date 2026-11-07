import { compiledManifestIn, modelHolding } from '@/model/compiledModel'
import { isModelSource, MODEL_EXTENSIONS } from '@/model/project'
import { projectFs } from '@/stores/project'
import { basename, dirname, joinPath, normalizePath, type FileSystem } from '@/vfs/types'
import { modelFolderOf } from './jobs'
import { readModelSettings } from './modelSettings'

/**
 * Which model a path names, as an agent or a menu names it: the model's folder (`Models/Robot`),
 * a file inside it (its manifest), or the source it is compiled from (`Models/Robot.glb`).
 */

export type ModelRef = {
  /** The model's folder, where its settings and its compiled cache live. */
  folder: string
  /** The source it is compiled from; null when none is found. */
  source: string | null
  /** Whether the folder holds a compiled model yet. */
  compiled: boolean
}

async function isFile(fs: FileSystem, path: string): Promise<boolean> {
  return (await fs.stat(path))?.kind === 'file'
}

/**
 * The source of the model `folder`: the one its settings name, else one inside the folder (its
 * own name first), else one beside it under the folder's name — `Models/Robot.glb` for
 * `Models/Robot`, where a compile of it writes.
 */
async function sourceOf(fs: FileSystem, folder: string): Promise<string | null> {
  const recorded = (await readModelSettings(folder)).source
  if (recorded && (await isFile(fs, recorded))) return recorded
  const name = basename(folder)
  if ((await fs.stat(folder))?.kind === 'folder') {
    const inside = (await fs.list(folder)).filter(
      entry => entry.kind === 'file' && isModelSource(entry.path),
    )
    const own = inside.find(entry => entry.name.replace(/\.[^.]+$/, '') === name)
    if (own ?? inside[0]) return (own ?? inside[0]).path
  }
  for (const extension of MODEL_EXTENSIONS) {
    const beside = joinPath(dirname(folder), `${name}${extension}`)
    // A sky's export folder stands beside the sky: its `.gltf` is no model.
    if (isModelSource(beside) && (await isFile(fs, beside))) return beside
  }
  return null
}

export async function resolveModel(path: string): Promise<ModelRef> {
  const fs = projectFs()
  const clean = normalizePath(path)
  const named = isModelSource(clean) && (await isFile(fs, clean)) ? clean : null
  const folder = (await modelHolding(fs, clean)) ?? (named ? modelFolderOf(named) : clean)
  const source = named ?? (await sourceOf(fs, folder))
  if (!source && !(await fs.stat(folder)))
    throw new Error(
      `No model at ${path}: name a compiled model's folder (files.list shows it as kind model), a file inside it, or a model source such as Models/Robot.glb.`,
    )
  return { folder, source, compiled: (await compiledManifestIn(fs, folder)) !== null }
}
