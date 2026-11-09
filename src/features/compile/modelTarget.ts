import { compiledManifestIn, modelHolding } from '@/model/compiledModel'
import { isModelSource } from '@/model/project'
import { projectFs } from '@/stores/project'
import { normalizePath } from '@/vfs/types'
import { modelFolderOf, modelSourceIn } from './modelSource'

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

export async function resolveModel(path: string): Promise<ModelRef> {
  const fs = projectFs()
  const clean = normalizePath(path)
  const named = isModelSource(clean) && (await fs.stat(clean))?.kind === 'file' ? clean : null
  const folder = (await modelHolding(fs, clean)) ?? (named ? modelFolderOf(named) : clean)
  const source = named ?? (await modelSourceIn(fs, folder))
  if (!source && !(await fs.stat(folder)))
    throw new Error(
      `No model at ${path}: name a compiled model's folder (files.list shows it as kind model), a file inside it, or a model source such as Models/Robot.glb.`,
    )
  return { folder, source, compiled: (await compiledManifestIn(fs, folder)) !== null }
}
