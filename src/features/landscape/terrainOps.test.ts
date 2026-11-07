import { beforeEach, describe, expect, it } from 'vitest'
import { emptyLevel } from '@/model/factory'
import { parseLevel } from '@/model/level'
import { layersOf, terrainOf } from '@/model/worldEdits'
import { heightmapFromExr } from '@/shared/domain/openExr'
import { decodePng } from '@/shared/domain/png'
import { DEFAULT_RELIEF_NOISE } from '@/shared/domain/reliefNoise'
import { openLevel, requireLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { dabsOf } from '@/engine/brushStroke'
import { heightAt } from './landscape-fixtures'
import {
  checkGrain,
  createTerrain,
  generateTerrain,
  paintGround,
  sculptTerrain,
  strokeEdit,
  type SculptStroke,
} from './terrainOps'
import { editorTerrainFiles } from './terrainProject'

let fs: FileSystem

beforeEach(() => {
  fs = memoryFileSystem()
  useProjectStore.setState({ fs })
  editorTerrainFiles.clear()
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

describe('dabsOf', () => {
  it('lays the first point, then one dab every quarter radius along the path', () => {
    expect(
      dabsOf(
        [
          [0, 0],
          [2, 0],
        ],
        2,
      ),
    ).toEqual([
      [0, 0],
      [0.5, 0],
      [1, 0],
      [1.5, 0],
      [2, 0],
    ])
  })
})

describe('a landscape made, sculpted and painted', () => {
  it('writes a flat OpenEXR heightmap and one edit layer, centred on the origin', async () => {
    const terrain = await createTerrain({ size: { x: 16, z: 16 }, resolution: 17 })

    expect(terrain.origin).toEqual({ x: -8, z: -8 })
    expect(terrain.edits).toHaveLength(1)
    const samples = heightmapFromExr(await fs.read(terrain.heightmap.assetId))
    expect([samples.width, samples.height]).toEqual([17, 17])
    expect(samples.values.every(value => value === 0)).toBe(true)
    // What an agent or the desktop studio reads back is a valid level.
    expect(parseLevel(JSON.parse(JSON.stringify(requireLevel()))).ok).toBe(true)
  })

  it('raises under the brush, in one undo step for the whole stroke', async () => {
    const terrain = await createTerrain({ size: { x: 16, z: 16 }, resolution: 17 })
    const stroke: Omit<SculptStroke, 'dabs'> = { tool: 'raise', radius: 2, amount: 0.1, falloff: 0 }
    await sculptTerrain(terrain.id, null, { ...stroke, dabs: [[0, 0]] }, 'g1')
    await sculptTerrain(terrain.id, null, { ...stroke, dabs: [[0.5, 0]] }, 'g1')

    // Two dabs of 0.1 over an elevation span of 10 m: 2 m where both landed.
    expect(await heightAt(terrain.id, 0, 0)).toBeCloseTo(2)
    expect(await heightAt(terrain.id, 6, 6)).toBe(0)
    undoLevel()
    expect(await heightAt(terrain.id, 0, 0)).toBe(0)
  })

  it('lowers, smooths and flattens on the combined height', async () => {
    const terrain = await createTerrain({ size: { x: 16, z: 16 }, resolution: 17 })
    const brush = { radius: 3, amount: 0.1, falloff: 0 }
    await sculptTerrain(terrain.id, null, { tool: 'lower', dabs: [[0, 0]], ...brush }, 'a')
    expect(await heightAt(terrain.id, 0, 0)).toBeCloseTo(-1)

    await sculptTerrain(
      terrain.id,
      null,
      { tool: 'flatten', dabs: [[0, 0]], ...brush, amount: 1, target: 3 },
      'b',
    )
    expect(await heightAt(terrain.id, 0, 0)).toBeCloseTo(3)

    await sculptTerrain(
      terrain.id,
      null,
      { tool: 'raise', dabs: [[0, 0]], radius: 0.6, amount: 0.5, falloff: 0 },
      'c',
    )
    const peak = await heightAt(terrain.id, 0, 0)
    await sculptTerrain(
      terrain.id,
      null,
      { tool: 'smooth', dabs: [[0, 0]], radius: 2, amount: 1, falloff: 0 },
      'd',
    )
    expect(await heightAt(terrain.id, 0, 0)).toBeLessThan(peak)
  })

  it('refuses a locked terrain with its reason', async () => {
    const terrain = await createTerrain({})
    useLevelStore.setState(state => ({
      level: state.level && {
        ...state.level,
        world: {
          layers: layersOf(state.level).map(layer =>
            layer.kind === 'relief'
              ? { ...layer, locked: { sculpt: true, placement: false } }
              : layer,
          ),
        },
      },
    }))
    expect(() => strokeEdit(requireLevel(), terrain.id)).toThrow('sculpting locked')
  })

  it('paints one ground channel and saves the weights as a PNG beside the heightmap', async () => {
    const terrain = await createTerrain({ size: { x: 16, z: 16 }, resolution: 17 })
    const painted = await paintGround(terrain.id, {
      channel: 'g',
      dabs: [[0, 0]],
      radius: 2,
      amount: 1,
      falloff: 0,
    })

    expect(
      painted.groundWeights?.startsWith(
        terrain.heightmap.assetId.split('/').slice(0, -1).join('/'),
      ),
    ).toBe(true)
    const image = decodePng(await fs.read(painted.groundWeights ?? ''))
    const centre = ((image.height >> 1) * image.width + (image.width >> 1)) * 4
    // Red is where an untouched weights picture starts; green is written alone, red left as it
    // was — the studio's rule: the splat normalises, so the centre shows half of each.
    expect([...image.pixels.slice(centre, centre + 4)]).toEqual([255, 255, 0, 0])
    expect([...image.pixels.slice(0, 4)]).toEqual([255, 0, 0, 0])
    expect(terrainOf(requireLevel(), terrain.id).groundWeights?.assetId).toBe(painted.groundWeights)
  })

  it('generates hills into a new file and keeps the old one for undo', async () => {
    const terrain = await createTerrain({ size: { x: 32, z: 32 }, resolution: 33 })
    const first = terrain.heightmap.assetId
    const hills = await generateTerrain(
      terrain.id,
      { ...DEFAULT_RELIEF_NOISE, seed: 7, scale: 16 },
      {
        elevation: { min: 0, max: 20 },
      },
    )

    expect(hills.heightmap.assetId).not.toBe(first)
    const samples = heightmapFromExr(await fs.read(hills.heightmap.assetId))
    expect(Math.max(...samples.values)).toBeCloseTo(1)
    expect(Math.min(...samples.values)).toBeCloseTo(0)
    undoLevel()
    expect(terrainOf(requireLevel(), terrain.id).heightmap.assetId).toBe(first)
    expect(await fs.stat(first)).not.toBeNull()
  })
})

describe('the components a grain cuts a landscape into', () => {
  const HALF_A_COMPONENT =
    'At 256 quads a component, 129 samples a side are no whole number of components (k × 256 + 1 samples): give 257, or components'

  it('are whole when the grain comes with the resolution, as with components', async () => {
    await expect(createTerrain({ grain: 256 })).rejects.toThrow(HALF_A_COMPONENT)
    expect((await createTerrain({ grain: 32 })).grain).toBe(32)
  })

  it('stay whole when a terrain changes its grain', async () => {
    const terrain = await createTerrain({})

    await expect(checkGrain(terrain.id, 256)).rejects.toThrow(HALF_A_COMPONENT)
    await expect(checkGrain(terrain.id, 32)).resolves.toBeUndefined()
  })

  it('keep a sculpted terrain from changing its grain, which would cut its sculpt anew', async () => {
    const terrain = await createTerrain({})
    const stroke: SculptStroke = {
      tool: 'raise',
      radius: 2,
      amount: 0.1,
      falloff: 0,
      dabs: [[0, 0]],
    }
    await sculptTerrain(terrain.id, null, stroke, 'g1')

    await expect(checkGrain(terrain.id, 32)).rejects.toThrow('would shear')
  })

  it('keep a painted terrain from a new resolution, which would lay its mask on other samples', async () => {
    const terrain = await createTerrain({})
    const paint: SculptStroke = { tool: 'paint', radius: 2, amount: 1, falloff: 0, dabs: [[0, 0]] }
    await sculptTerrain(terrain.id, null, paint, 'p1')

    await expect(
      generateTerrain(terrain.id, DEFAULT_RELIEF_NOISE, { resolution: 65 }),
    ).rejects.toThrow('would shear the sculpted or painted')
  })
})
