import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { layersOf, terrainOf } from '@/model/worldEdits'
import {
  heightmapFromPng,
  heightmapFromRaw16,
  png16FromHeightmap,
  raw16FromHeightmap,
} from '@/shared/domain/heightmapFiles'
import { encodePng } from '@/shared/domain/png'
import { openLevel, requireLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { TERRAIN_ACTIONS } from './actions'
import { HEIGHTMAP_ELEVATION } from './heightmapOptions'
import { fitHeightmap } from './heightmapTransfer'
import { heightAt } from './landscape-fixtures'
import { SCULPT_ACTIONS } from './sculptActions'
import { editorTerrainFiles } from './terrainProject'

let fs: FileSystem

/** A slope from 0 at x = 0 to 1 at the far edge. */
const ramp = (width: number, height: number) => {
  const values = new Float32Array(width * height)
  for (let z = 0; z < height; z++)
    for (let x = 0; x < width; x++) values[z * width + x] = x / (width - 1)
  return { width, height, values }
}

beforeAll(() => {
  if (!actionNamed('terrain.importHeightmap')) registerActions(TERRAIN_ACTIONS)
  if (!actionNamed('terrain.exportHeightmap')) registerActions(SCULPT_ACTIONS)
})

beforeEach(() => {
  fs = memoryFileSystem()
  useProjectStore.setState({ fs })
  editorTerrainFiles.clear()
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

describe('16-bit heightmap files', () => {
  it('round-trips a PNG and a RAW at full 16-bit precision', () => {
    const slope = ramp(65, 33)
    for (const back of [
      heightmapFromPng(png16FromHeightmap(slope)),
      heightmapFromRaw16(raw16FromHeightmap(slope), 65),
    ]) {
      expect([back.width, back.height]).toEqual([65, 33])
      back.values.forEach((value, at) => expect(value).toBeCloseTo(slope.values[at] ?? 0, 4))
    }
  })

  it('reads the first channel of an 8-bit colour PNG, and asks a RAW that is no square its width', () => {
    const pixels = new Uint8ClampedArray(4 * 4 * 4).fill(255)
    pixels[0] = 0
    const read = heightmapFromPng(encodePng({ width: 4, height: 4, pixels }))
    expect(read.values[0]).toBe(0)
    expect(read.values[1]).toBe(1)
    expect(() => heightmapFromRaw16(new Uint8Array(65 * 33 * 2))).toThrow('give its width')
  })

  it('fits a resolution to whole components: kept, resampled, padded or cropped', () => {
    const odd = ramp(100, 100)
    expect(() => fitHeightmap(odd, 64, 'keep')).toThrow('resample, pad or crop it to 129 × 129')
    expect(fitHeightmap(odd, 64, 'resample').width).toBe(129)
    expect(fitHeightmap(odd, 64, 'pad').width).toBe(129)
    expect(fitHeightmap(odd, 64, 'crop').width).toBe(65)
    const resampled = fitHeightmap(odd, 64, 'resample')
    expect(resampled.values[128]).toBeCloseTo(1)
    expect(resampled.values[64]).toBeCloseTo(0.5)
  })
})

describe('import and export as actions', () => {
  it('makes a new terrain from a 16-bit PNG with the default heights and spacing', async () => {
    await fs.write('Terrain/hills.png', png16FromHeightmap(ramp(100, 100)))
    const result = await runAction('terrain.importHeightmap', {
      path: 'Terrain/hills.png',
      fit: 'resample',
    })
    expect(result.ok).toBe(true)
    const terrain = layersOf(requireLevel())[0]
    if (terrain?.kind !== 'relief') throw new Error('no terrain')
    expect(terrain.elevation).toEqual(HEIGHTMAP_ELEVATION)
    expect(terrain.size).toEqual({ x: 128, z: 128 })
    expect(await heightAt(terrain.id, terrain.origin.x + 128, 0)).toBeCloseTo(256, 1)
  })

  it('lays a RAW under an existing terrain, keeping its heights, and refuses a size that shears sculpt', async () => {
    await runAction('terrain.create', { size: { x: 64, z: 64 }, resolution: 129 })
    const id = layersOf(requireLevel())[0]?.id ?? ''
    await fs.write('Terrain/one.r16', raw16FromHeightmap(ramp(129, 129)))
    expect((await runAction('terrain.importHeightmap', { id, path: 'Terrain/one.r16' })).ok).toBe(
      true,
    )
    expect(terrainOf(requireLevel(), id).elevation).toEqual({ min: 0, max: 10 })
    await runAction('terrain.sculpt', {
      id,
      tool: 'raise',
      points: [[0, 0]],
      radius: 3,
      strength: 0.1,
      falloff: 0,
    })
    await fs.write('Terrain/two.r16', raw16FromHeightmap(ramp(65, 65)))
    const refused = await runAction('terrain.importHeightmap', { id, path: 'Terrain/two.r16' })
    expect(refused.ok).toBe(false)
  })

  it('refuses a size that would shear a painted mask, stored by component as a sculpt is', async () => {
    await runAction('terrain.create', { size: { x: 64, z: 64 }, resolution: 129 })
    const id = layersOf(requireLevel())[0]?.id ?? ''
    const painted = await runAction('terrain.sculpt', {
      id,
      tool: 'paintMask',
      points: [[0, 0]],
      radius: 3,
      strength: 1,
      falloff: 0,
    })
    expect(painted.ok).toBe(true)
    expect(terrainOf(requireLevel(), id).edits.some(edit => edit.sculpt?.chunks.length)).toBe(false)
    await fs.write('Terrain/big.png', png16FromHeightmap(ramp(257, 257)))
    const refused = await runAction('terrain.importHeightmap', { id, path: 'Terrain/big.png' })
    expect(refused.ok ? '' : refused.error).toContain('would shear the sculpted or painted')
  })

  it('exports the relief as drawn, edit layers included, and reads it back the same', async () => {
    await runAction('terrain.create', { size: { x: 32, z: 32 }, resolution: 65 })
    const id = layersOf(requireLevel())[0]?.id ?? ''
    await runAction('terrain.sculpt', {
      id,
      tool: 'raise',
      points: [[0, 0]],
      radius: 4,
      strength: 0.5,
      falloff: 0,
    })
    const result = await runAction('terrain.exportHeightmap', { id, format: 'png' })
    if (!result.ok) throw new Error(result.error)
    expect(result.data).toMatchObject({ elevation: { min: 0, max: 10 }, clipped: 0 })
    const path = String(Reflect.get(Object(result.data), 'path'))
    expect(path.endsWith('-combined.png')).toBe(true)
    const back = heightmapFromPng(await fs.read(path))
    expect(back.values[32 * 65 + 32]).toBeCloseTo(0.5, 3)
    expect(back.values[0]).toBe(0)
  })

  it('exports one edit layer alone: what it adds, centred on half grey in 16 bits', async () => {
    await runAction('terrain.create', { size: { x: 32, z: 32 }, resolution: 65 })
    const id = layersOf(requireLevel())[0]?.id ?? ''
    const second = await runAction('terrain.addEdit', { id, name: 'Hills' })
    if (!second.ok) throw new Error(second.error)
    const [first, hills] = terrainOf(requireLevel(), id).edits
    const raise = (editId: string | undefined, x: number) =>
      runAction('terrain.sculpt', {
        id,
        ...(editId ? { editId } : {}),
        tool: 'raise',
        points: [[x, 0]],
        radius: 3,
        strength: 0.2,
        falloff: 0,
      })
    await raise(first?.id, -8)
    await raise(hills?.id, 8)
    const result = await runAction('terrain.exportHeightmap', {
      id,
      format: 'png',
      content: 'edit',
      editId: hills?.id,
    })
    if (!result.ok) throw new Error(result.error)
    expect(result.data).toMatchObject({ elevation: { min: -10, max: 10 }, clipped: 0 })
    const path = String(Reflect.get(Object(result.data), 'path'))
    expect(path.endsWith('-Hills.png')).toBe(true)
    const back = heightmapFromPng(await fs.read(path))
    // Raised 0.2 of the span under its own brush, nothing under the other layer's.
    expect(back.values[32 * 65 + 48]).toBeCloseTo(0.6, 3)
    expect(back.values[32 * 65 + 16]).toBeCloseTo(0.5, 3)
    const exr = await runAction('terrain.exportHeightmap', {
      id,
      format: 'exr',
      content: 'edit',
      editId: hills?.id,
    })
    expect(exr.ok && exr.data).toMatchObject({ elevation: { min: 0, max: 10 } })
    expect((await runAction('terrain.exportHeightmap', { id, content: 'edit' })).ok).toBe(false)
  })
})
