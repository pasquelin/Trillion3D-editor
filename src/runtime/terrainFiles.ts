import type { GroundPaint } from '@/shared/domain/groundPaint'
import type { HeightmapSamples } from '@/shared/domain/heightmap'
import { heightmapFromExr } from '@/shared/domain/openExr'
import { decodePng } from '@/shared/domain/png'
import { onceByKey } from '@/helpers/onceByKey'
import { fetchBytes } from './assetRead'
import type { AssetSource } from './build'

/**
 * The decoded files a terrain is drawn from, by project path: heightmaps (OpenEXR float32) and
 * ground weights (RGBA PNG). One read per file, shared by the view, the brushes, the actions and
 * the physics; a file written by the editor goes in decoded (`put*`), so it is never read back.
 *
 * The weights are decoded by `png.ts`, never by a canvas: a canvas premultiplies alpha, and the
 * alpha channel of a weights picture is a fourth material, not a coverage.
 */
export type TerrainFiles = {
  heightmap(path: string): HeightmapSamples | undefined
  loadHeightmap(path: string): Promise<HeightmapSamples>
  putHeightmap(path: string, samples: HeightmapSamples): void
  groundPaint(path: string): GroundPaint | undefined
  loadGroundPaint(path: string): Promise<GroundPaint>
  putGroundPaint(path: string, paint: GroundPaint): void
  /** Forgets every decoded file: another project opened. */
  clear(): void
}

export function createTerrainFiles(read: (path: string) => Promise<Uint8Array>): TerrainFiles {
  const heightmaps = new Map<string, HeightmapSamples>()
  const paints = new Map<string, GroundPaint>()
  // `held` answers the synchronous asks of a frame; the loads, the asks that may wait.
  const loads = <T>(held: Map<string, T>, decode: (bytes: Uint8Array) => T) =>
    onceByKey(async path => {
      const value = decode(await read(path))
      held.set(path, value)
      return value
    })
  let heightmapLoads = loads(heightmaps, heightmapFromExr)
  let paintLoads = loads(paints, groundPaintOf)

  return {
    heightmap: path => heightmaps.get(path),
    loadHeightmap: path => heightmapLoads.get(path),
    putHeightmap(path, samples) {
      heightmaps.set(path, samples)
      heightmapLoads.set(path, samples)
    },
    groundPaint: path => paints.get(path),
    loadGroundPaint: path => paintLoads.get(path),
    putGroundPaint(path, paint) {
      paints.set(path, paint)
      paintLoads.set(path, paint)
    },
    clear() {
      heightmaps.clear()
      paints.clear()
      heightmapLoads = loads(heightmaps, heightmapFromExr)
      paintLoads = loads(paints, groundPaintOf)
    },
  }
}

function groundPaintOf(bytes: Uint8Array): GroundPaint {
  const image = decodePng(bytes)
  return { width: image.width, height: image.height, pixels: image.pixels }
}

/** Files read by URL, as the play mode and an exported game reach them. */
export function terrainFilesOf(assets: AssetSource): TerrainFiles {
  return createTerrainFiles(async path => fetchBytes(await assets.url(path)))
}
