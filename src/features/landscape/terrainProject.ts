import { newId } from '@/model/factory'
import { availableDocumentPath } from '@/project/documentPaths'
import { folderFor } from '@/project/roleFolders'
import type { GroundPaint } from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import { exrFromHeightmap } from '@/shared/domain/openExr'
import { encodePng } from '@/shared/domain/png'
import { createTerrainFiles } from '@/runtime/terrainFiles'
import { projectFs, useProjectStore } from '@/stores/project'
import { joinPath } from '@/vfs/types'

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
useProjectStore.subscribe((state, previous) => {
  if (state.fs !== previous.fs) editorTerrainFiles.clear()
})

/**
 * The folder of a new terrain, in the `terrain` role's: named as its actor is, then `-2`, `-3`…
 * past the folders already there, as a new document is. A terrain made before keeps the folder it
 * was given (`Landscape_5207rq`): its scene names the heightmap by its path, whatever the name.
 */
export async function terrainFolder(name: string): Promise<string> {
  const root = await folderFor('terrain')
  const held = await projectFs()
    .list(root)
    .catch(() => [])
  return availableDocumentPath(
    name,
    root,
    '',
    held.map(entry => entry.path),
  )
}

/** Writes a heightmap as OpenEXR float32 and keeps it decoded; returns its project path. */
export async function writeHeightmap(folder: string, samples: HeightmapSamples): Promise<string> {
  const path = joinPath(folder, `${newId('height')}.exr`)
  editorTerrainFiles.putHeightmap(path, samples)
  await projectFs().write(path, exrFromHeightmap(samples))
  return path
}

/** Writes the ground weights as an RGBA PNG and keeps them decoded; returns its project path. */
export async function writeGroundWeights(folder: string, paint: GroundPaint): Promise<string> {
  const path = joinPath(folder, `${newId('weights')}.png`)
  editorTerrainFiles.putGroundPaint(path, paint)
  await projectFs().write(path, encodePng(paint))
  return path
}
