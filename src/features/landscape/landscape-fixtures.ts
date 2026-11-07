import { layersOf, terrainOf } from '@/model/worldEdits'
import { getHeightAt } from '@/shared/domain/relief'
import { requireLevel } from '@/stores/level'
import { ok } from '@/testing/actions-fixtures'
import { editorTerrainFiles } from './terrainProject'

/** The combined height under world (x, z) of a terrain of the open level; NaN off it. */
export async function heightAt(id: string, x: number, z: number): Promise<number> {
  const terrain = terrainOf(requireLevel(), id)
  const samples = await editorTerrainFiles.loadHeightmap(terrain.heightmap.assetId)
  return getHeightAt([{ ...terrain, samples }], x, z) ?? NaN
}

/** A 32 m terrain, 65 samples a side, flat at 0 under a 10 m span, made by its action: its id. */
export async function flatTerrain(): Promise<string> {
  await ok('terrain.create', { size: { x: 32, z: 32 }, resolution: 65 })
  const level = requireLevel()
  return terrainOf(level, layersOf(level)[0]?.id ?? '').id
}
