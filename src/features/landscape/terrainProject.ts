import { newId } from '@/model/factory'
import { availableDocumentPath } from '@/project/documentPaths'
import { folderFor } from '@/project/roleFolders'
import type { GroundPaint } from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import { exrFromHeightmap } from '@/shared/domain/openExr'
import { encodePng } from '@/shared/domain/png'
import { createTerrainFiles } from '@/runtime/terrainFiles'
import { onProjectChange, projectFs } from '@/stores/project'
import { joinPath, type FileSystem } from '@/vfs/types'

/**
 * Where the editor keeps a terrain's files, and the one decoded copy of them. A heightmap or a
 * weights picture is never rewritten in place: each generation or stroke writes a new file and the
 * scene points at it, so undoing points back at the previous one, which is still there — the same
 * rule AI Desktop Studio follows (a new asset per save, `derivedFrom` the last).
 */

export const editorTerrainFiles = createTerrainFiles(path => projectFs().read(path))

/** A terrain's samples along each side, once its heightmap is read; null before. */
export function resolutionOf(terrain: {
  heightmap: { assetId: string }
}): { x: number; z: number } | null {
  const samples = editorTerrainFiles.heightmap(terrain.heightmap.assetId)
  return samples ? { x: samples.width, z: samples.height } : null
}

// Another project's files are other files, whatever their paths.
onProjectChange(() => editorTerrainFiles.clear())

/**
 * The folder of a new terrain, in the `terrain` role's: named as its actor is, then `-2`, `-3`…
 * past the folders already there, as a new document is. A terrain made before keeps the folder it
 * was given (`Landscape_5207rq`): its scene names the heightmap by its path, whatever the name.
 */
export async function terrainFolder(name: string, files: FileSystem): Promise<string> {
  const root = await folderFor('terrain', files)
  const held = await files.list(root).catch(() => [])
  return availableDocumentPath(name, root, '', { taken: held.map(entry => entry.path), files })
}

/** Writes a heightmap as OpenEXR float32 and keeps it decoded; returns its project path. */
export async function writeHeightmap(folder: string, samples: HeightmapSamples): Promise<string> {
  const path = joinPath(folder, `${newId('height')}.exr`)
  editorTerrainFiles.putHeightmap(path, samples)
  await projectFs().write(path, exrFromHeightmap(samples))
  return path
}

/**
 * Reserves a project path for ground weights and keeps them decoded under it at once, so what
 * reads that path is served from memory while the file is written; `written` settles when it is.
 */
export function reserveGroundWeights(
  folder: string,
  paint: GroundPaint,
): { path: string; written: Promise<void> } {
  const path = joinPath(folder, `${newId('weights')}.png`)
  editorTerrainFiles.putGroundPaint(path, paint)
  return { path, written: projectFs().write(path, encodePng(paint)) }
}

/** Writes the ground weights as an RGBA PNG and keeps them decoded; returns its project path. */
export async function writeGroundWeights(folder: string, paint: GroundPaint): Promise<string> {
  const { path, written } = reserveGroundWeights(folder, paint)
  await written
  return path
}
