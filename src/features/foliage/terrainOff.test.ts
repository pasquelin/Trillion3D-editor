// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import type { FoliageType } from '@/model/foliage'
import { addFoliageType, addFoliageVolume } from '@/model/foliageEdits'
import { createCellEdit } from '@/model/foliageInstances'
import type { Level } from '@/model/level'
import type { FoliageGround, GroundHit } from '@/runtime/foliageGround'
import { randomStream } from '@/runtime/foliageRandom'
import { reliefLayer } from '@/shared/domain/world'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { FILTERS, UP } from './foliage-fixtures'
import { instanceOn, paintDab } from './foliageBrushOps'
import { foliageType, foliageVolume } from './foliageDefaults'
import { groundNow, strokeFoliage } from './foliageOps'
import { useFoliageStore } from './foliageStore'

/**
 * The Foliage mode while the project switches the terrain off: what judges or regrows the
 * instances a scene holds over a terrain is refused, nothing of them touched; a rule or a flag of
 * the terrain's acts nowhere, the type keeping it.
 */

const MESH = 'Models/Pine/native/full/manifest.json'
const OFF = /The terrain module is switched off/

/** A pine on the terrains' red layer, one instance of it standing at the origin. */
function pine(): FoliageType {
  const type = foliageType({ id: 'pine', mesh: MESH, placement: { landscapeLayers: ['r'] } })
  const cells = createCellEdit(type.instances)
  const hit: GroundHit = { y: 0, normal: UP, surface: 'staticMesh' }
  cells.add(instanceOn(type, 0, 0, hit, randomStream(1)))
  return { ...type, instances: { chunks: cells.chunks() } }
}

/** A scene with the pine, a volume growing it, and a terrain when `terrain`. */
function scene(terrain: boolean): Level {
  const hills = reliefLayer({ assetId: 'Terrain/Hills/height.exr' }, { id: 'hills' })
  const level = addFoliageVolume(
    addFoliageType(emptyLevel('Main'), pine()),
    foliageVolume({ id: 'wood', tag: 1, types: ['pine'] }),
  )
  return terrain ? { ...level, world: { layers: [hills] } } : level
}

/** Ground that holds everything at height 0, no layer painted anywhere. */
const unpainted: FoliageGround = {
  trace: () => ({ y: 0, normal: UP, surface: 'staticMesh' }),
  layerWeight: () => 0,
}

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

const foliageNow = () => useLevelStore.getState().level?.foliage

beforeAll(() => registerAllActions())

beforeEach(() => {
  const project = projectOfModules({ terrain: false })
  useProjectStore.setState({ project, fs: memoryFileSystem({}) })
  useFoliageStore.setState({ tool: null, reapply: [], active: ['pine'], selection: {} })
})

afterEach(() => useProjectStore.setState({ project: null, fs: null }))

describe('what judges or regrows the instances over a terrain, the terrain off', () => {
  // The ground reads no terrain then: what stands on it would be judged floating and lost.
  it.each([
    ['foliage.reapply', { points: [[0, 0]], flags: ['collisionWithWorld'] }],
    ['foliage.resimulate', { id: 'wood' }],
    ['foliage.select', { mode: 'invalid' }],
    ['foliage.transformSelected', { snapToGround: true }],
    ['foliage.setTool', { tool: 'reapply' }],
  ])('refuses %s %j, the scene’s instances untouched', async (name, input) => {
    openLevel('Scenes/Main.scene.json', scene(true))
    const before = foliageNow()

    expect(await said(name, input)).toMatch(OFF)
    expect(foliageNow()).toBe(before)
  })

  // Nothing of a terrain to lose: the scene holds none.
  it('lets them run on a scene without a terrain', async () => {
    openLevel('Scenes/Main.scene.json', scene(false))

    expect(await said('foliage.select', { mode: 'invalid' })).not.toMatch(OFF)
    expect(await said('foliage.setTool', { tool: 'reapply' })).not.toMatch(OFF)
  })
})

describe('a Reapply flag of the terrain’s, the terrain off', () => {
  it('is refused to an agent, asked or set', async () => {
    openLevel('Scenes/Main.scene.json', scene(false))

    const asked = { points: [[0, 0]], flags: ['landscapeLayers'] }
    expect(await said('foliage.reapply', asked)).toMatch(OFF)
    expect(await said('foliage.setTool', { reapply: ['landscapeLayers'] })).toMatch(OFF)
    expect(await said('foliage.setTool', { reapply: ['scale'] })).toBe('')
  })

  // The panel sends the flags it shows: the hidden one stays ticked, back with the module.
  it('is kept by the tool when the flags shown are set', async () => {
    openLevel('Scenes/Main.scene.json', scene(false))
    useFoliageStore.setState({ reapply: ['landscapeLayers'] })

    expect(await said('foliage.setTool', { reapply: ['scale'] })).toBe('')
    expect(useFoliageStore.getState().reapply).toEqual(['scale', 'landscapeLayers'])
  })

  // Ticked before the switch, hidden since: the stroke leaves it out rather than act by it.
  it('is left out of a stroke that holds it', () => {
    openLevel('Scenes/Main.scene.json', scene(false))
    useFoliageStore.setState({ reapply: ['landscapeLayers'] })

    const done = strokeFoliage(
      unpainted,
      { tool: 'reapply', dabs: [[0, 0]], random: randomStream(2) },
      'foliage:test',
    )

    expect(done.removed).toBe(0)
    const instances = foliageNow()?.types[0]?.instances ?? { chunks: [] }
    expect(createCellEdit(instances).all()).toHaveLength(1)
  })
})

describe('a type’s rule on the terrains’ paint, the terrain off', () => {
  // The Layers section hidden, its rule acts nowhere: a pine wanting the red layer grows on a box.
  it('is left out by the ground the project builds, the type keeping it', async () => {
    openLevel('Scenes/Main.scene.json', scene(false))
    const ground = await groundNow()
    const type = pine()
    const placed = (on: FoliageGround) =>
      paintDab({
        type,
        cells: createCellEdit({ chunks: [] }),
        brush: { x: 0, z: 0, radius: 3 },
        paintDensity: 1,
        filters: FILTERS,
        ground: on,
        random: randomStream(3),
      })

    expect(ground.unruled?.has('landscapeLayers')).toBe(true)
    expect(placed({ ...unpainted, unruled: ground.unruled })).toBeGreaterThan(0)
    expect(placed(unpainted)).toBe(0)
    expect(type.placement.landscapeLayers).toEqual(['r'])
  })
})
