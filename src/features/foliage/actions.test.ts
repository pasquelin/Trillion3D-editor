import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { addActors } from '@/model/edits'
import { emptyLevel, meshActor } from '@/model/factory'
import { foliageOf, setFoliageInstances } from '@/model/foliageEdits'
import { createCellEdit, instanceCount, parseRefKey, refKey } from '@/model/foliageInstances'
import {
  editLevel,
  jumpLevelHistory,
  openLevel,
  redoLevel,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ok } from '@/testing/actions-fixtures'
import { GRASS_BLADE_DEFAULTS } from '#engine/packages/sdk-browser/src/modules/terrain/grass/varietyDefaults.ts'
import { FOLIAGE_ACTIONS } from './actions'
import { FOLIAGE_BRUSH } from './foliageDefaults'
import { beginInstanceDrag, poseInstanceDrag, selectionBounds } from './foliageOps'
import { selectedCount, useFoliageStore } from './foliageStore'
import { paletteMenuRows } from './paletteMenuRows'
import { i18n } from '@/i18n/i18n'

const MESH = 'Models/Pine/native/full/manifest.json'

/** A 40 m floor whose top is at y = 0: what a stroke lands on without a terrain. */
function floored() {
  const floor = meshActor('box', 'Floor', {
    position: [0, -0.5, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  })
  return addActors(emptyLevel('Main'), [{ ...floor, size: { width: 40, height: 1, depth: 40 } }])
}

const count = () => {
  const level = useLevelStore.getState().level
  return level
    ? foliageOf(level).types.reduce((sum, type) => sum + instanceCount(type.instances), 0)
    : 0
}

beforeAll(() => registerActions(FOLIAGE_ACTIONS))

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', floored())
  useFoliageStore.setState({
    tool: null,
    active: [],
    current: null,
    selection: {},
    radius: FOLIAGE_BRUSH.radius.value,
    paintDensity: FOLIAGE_BRUSH.paintDensity.value,
  })
})

describe('the foliage actions', () => {
  it('adds a type checked for painting, and refuses a mesh that is not a compiled model', async () => {
    await ok('foliage.addType', { mesh: MESH })
    const { active, current } = useFoliageStore.getState()
    expect(active).toHaveLength(1)
    expect(current).toBe(active[0])
    expect((await runAction('foliage.addType', { mesh: 'Models/pine.glb' })).ok).toBe(false)
  })

  it('paints a stroke on the floor as one undo step', async () => {
    await ok('foliage.addType', { mesh: MESH })
    await ok('foliage.paint', {
      points: [
        [-5, 0],
        [5, 0],
      ],
      radius: 3,
      paintDensity: 1,
    })
    expect(count()).toBeGreaterThan(0)
    undoLevel()
    expect(count()).toBe(0)
  })

  it('leaves a locked type alone', async () => {
    const type = await ok('foliage.addType', { mesh: MESH })
    const id = typeof type === 'object' && type && 'id' in type ? String(type.id) : ''
    await ok('foliage.updateType', { id, locked: true })
    await ok('foliage.paint', { points: [[0, 0]], radius: 5, paintDensity: 1 })
    expect(count()).toBe(0)
  })

  it('selects every instance, then deletes the selection', async () => {
    await ok('foliage.addType', { mesh: MESH })
    await ok('foliage.paint', { points: [[0, 0]], radius: 5, paintDensity: 1 })
    const painted = count()
    const selected = await ok('foliage.select', { mode: 'all' })
    expect(selected).toEqual({ selected: painted })
    await ok('foliage.removeSelected', {})
    expect(count()).toBe(0)
  })

  it('lassoes what it passes over, and writes nothing when that is selected already', async () => {
    await ok('foliage.addType', { mesh: MESH })
    await ok('foliage.paint', { points: [[0, 0]], radius: 5, paintDensity: 1 })
    const lasso = { mode: 'points', points: [[0, 0]], radius: 10 }
    expect(await ok('foliage.select', lasso)).toEqual({ selected: count() })
    const selection = useFoliageStore.getState().selection
    await ok('foliage.select', lasso)
    expect(useFoliageStore.getState().selection).toBe(selection)
    expect(await ok('foliage.select', { ...lasso, deselect: true })).toEqual({ selected: 0 })
  })

  it('grows a procedural volume, and takes what it grew away with it', async () => {
    const type = await ok('foliage.addType', { mesh: MESH })
    const id = typeof type === 'object' && type && 'id' in type ? String(type.id) : ''
    const volume = await ok('foliage.addVolume', {
      origin: { x: -15, z: -15 },
      size: { x: 30, z: 30 },
      types: [id],
    })
    const volumeId = typeof volume === 'object' && volume && 'id' in volume ? String(volume.id) : ''
    await ok('foliage.resimulate', { id: volumeId })
    expect(count()).toBeGreaterThan(0)
    await ok('foliage.removeVolume', { id: volumeId })
    expect(count()).toBe(0)
  })
})

describe('a gizmo drag on the selection', () => {
  it('moves the selected instances in one undo step, and with Alt moves copies', async () => {
    await ok('foliage.addType', { mesh: MESH })
    await ok('foliage.placeSingle', { at: [1, 1] })
    await ok('foliage.select', { mode: 'all' })
    const drag = beginInstanceDrag('foliage:gizmo:test', false)
    if (!drag) throw new Error('no drag')
    poseInstanceDrag(drag, {
      offset: { x: 5, y: 0, z: 0 },
      rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      scale: { x: 1, y: 1, z: 1 },
    })
    poseInstanceDrag(drag, {
      offset: { x: 6, y: 0, z: 0 },
      rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      scale: { x: 1, y: 1, z: 1 },
    })
    const level = useLevelStore.getState().level
    const type = level ? foliageOf(level).types[0] : undefined
    const moved = type
      ? createCellEdit(type.instances)
          .all()
          .map(({ instance }) => instance.x)
      : []
    expect(moved).toEqual([7])
    undoLevel()
    expect(count()).toBe(1)
    const copy = beginInstanceDrag('foliage:gizmo:alt', true)
    if (!copy) throw new Error('no drag')
    poseInstanceDrag(copy, {
      offset: { x: 3, y: 0, z: 0 },
      rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      scale: { x: 1, y: 1, z: 1 },
    })
    expect(count()).toBe(2)
  })
})

describe('a gizmo drag taken back', () => {
  /** Where the selected instances stand, by the refs the selection holds. */
  const selectedAt = () => {
    const level = useLevelStore.getState().level
    const type = level ? foliageOf(level).types[0] : undefined
    if (!type) throw new Error('no type')
    const cells = createCellEdit(type.instances)
    const keys = useFoliageStore.getState().selection[type.id] ?? []
    return keys
      .map(key => {
        const ref = parseRefKey(key)
        return ref ? cells.get(ref)?.x : undefined
      })
      .sort()
  }

  const dragBy = (x: number) => {
    const drag = beginInstanceDrag('foliage:gizmo:back', false)
    if (!drag) throw new Error('no drag')
    // Step by step, as the handles do: the last is what stands.
    for (const part of [x / 2, x])
      poseInstanceDrag(drag, {
        offset: { x: part, y: 0, z: 0 },
        rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
        scale: { x: 1, y: 1, z: 1 },
      })
  }

  /** A, B and C in one cell; the two last selected, so the slots slide when they leave it. */
  const threeWithTwoSelected = async () => {
    await ok('foliage.addType', { mesh: MESH })
    for (const x of [-1, -5, -9]) await ok('foliage.placeSingle', { at: [x, 1] })
    const level = useLevelStore.getState().level
    const type = level ? foliageOf(level).types[0] : undefined
    if (!type) throw new Error('no type')
    const keys = createCellEdit(type.instances)
      .all()
      .filter(({ instance }) => instance.x < -2)
      .map(({ ref }) => refKey(ref))
    useFoliageStore.setState({ selection: { [type.id]: keys } })
  }

  it('selects again what it selected, and redo what the drag left selected', async () => {
    await threeWithTwoSelected()
    expect(selectedAt()).toEqual([-5, -9])
    // Across the cell's edge: their slots are not the ones they had.
    dragBy(10)
    expect(selectedAt()).toEqual([1, 5])
    expect(undoLevel()).toBe(true)
    expect(selectedAt()).toEqual([-5, -9])
    expect(redoLevel()).toBe(true)
    expect(selectedAt()).toEqual([1, 5])
    expect(undoLevel()).toBe(true)
    expect(selectedAt()).toEqual([-5, -9])
  })

  it('holds through a jump of the Undo History over a later edit too', async () => {
    await threeWithTwoSelected()
    dragBy(10)
    await ok('foliage.updateType', {
      id: foliageOf(useLevelStore.getState().level ?? floored()).types[0]?.id,
      enabled: false,
    })
    const past = useLevelStore.getState().history.past.length
    expect(jumpLevelHistory(past - 2)).toBe(true)
    expect(selectedAt()).toEqual([-5, -9])
    expect(jumpLevelHistory(past)).toBe(true)
    expect(selectedAt()).toEqual([1, 5])
  })
})

describe('a nudge that carries one selected instance into the next cell', () => {
  const placed = () => {
    const level = useLevelStore.getState().level
    const type = level ? foliageOf(level).types[0] : undefined
    if (!type) throw new Error('no type')
    return { type, all: createCellEdit(type.instances).all() }
  }

  it('keeps the selection on the moved instances, not on those the repack slid down', async () => {
    await ok('foliage.addType', { mesh: MESH })
    // A, B and C in the cell left of x = 0, in that order; A and B selected.
    for (const x of [-1, -5, -9]) await ok('foliage.placeSingle', { at: [x, 1] })
    const { type, all } = placed()
    const keys = all.filter(({ instance }) => instance.x > -7).map(({ ref }) => refKey(ref))
    useFoliageStore.setState({ selection: { [type.id]: keys } })
    // A crosses into the next cell, B stays: B slides into A's slot.
    await ok('foliage.transformSelected', { offset: [2, 0, 0] })
    await ok('foliage.transformSelected', { offset: [0, 0, 3] })
    const at = placed()
      .all.map(({ instance }) => [Math.round(instance.x), Math.round(instance.z)])
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))
    expect(at).toEqual([
      [-9, 1],
      [-3, 4],
      [1, 4],
    ])
  })

  it('keeps naming them through a Reapply that straightens one across the edge', async () => {
    await ok('foliage.addType', { mesh: MESH })
    const { type } = placed()
    // A leans so far that its foot stands right of x = 0; B and C stand upright left of it.
    const lean = 0.5
    const upright = { y: 0, z: 1, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, offset: 0, tag: 0 }
    const cells = createCellEdit(type.instances)
    cells.add({ ...upright, x: -0.2, y: Math.cos(lean), rz: lean, offset: 1 })
    const b = cells.add({ ...upright, x: -5 })
    cells.add({ ...upright, x: -9 })
    editLevel('test:lean', level => setFoliageInstances(level, type.id, { chunks: cells.chunks() }))
    useFoliageStore.setState({ selection: { [type.id]: [refKey(b)] } })
    await ok('foliage.reapply', { points: [[0, 1]], flags: ['alignToNormal'], radius: 1 })
    const after = createCellEdit(placed().type.instances)
    expect(after.all().some(({ instance }) => instance.x > 0)).toBe(true)
    const keys = useFoliageStore.getState().selection[type.id] ?? []
    const named = keys.flatMap(key => {
      const ref = parseRefKey(key)
      return ref ? [after.get(ref)?.x] : []
    })
    expect(named).toEqual([-5])
  })
})

describe('the world collision through the brush', () => {
  it('paints on the floor and on a crate’s top, never into the crate', async () => {
    const crate = meshActor('box', 'Crate', {
      position: [0, 1, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
    })
    const level = useLevelStore.getState().level
    if (!level) throw new Error('no level')
    openLevel(
      'Scenes/Main.scene.json',
      addActors(level, [{ ...crate, size: { width: 4, height: 2, depth: 4 } }]),
    )
    await ok('foliage.addType', {
      mesh: MESH,
      placement: { collisionWithWorld: true },
      painting: { density: 200 },
    })
    await ok('foliage.paint', { points: [[0, 0]], radius: 6, paintDensity: 1 })
    const after = useLevelStore.getState().level
    const type = after ? foliageOf(after).types[0] : undefined
    const placed = type ? createCellEdit(type.instances).all() : []
    expect(placed.length).toBeGreaterThan(0)
    // On the crate's top, or beside it by more than half the 0.9-scaled stand-in box.
    for (const { instance } of placed) {
      const beside = Math.max(Math.abs(instance.x), Math.abs(instance.z)) >= 2 + 0.45
      const onTop = Math.abs(instance.y - 2) < 1e-6
      expect(beside || onTop).toBe(true)
    }
  })
})

describe('framing the selection', () => {
  it('holds the selected instances’ boxes, and nothing without a selection', async () => {
    await ok('foliage.addType', { mesh: MESH })
    await ok('foliage.placeSingle', { at: [4, -2] })
    const level = () => {
      const held = useLevelStore.getState().level
      if (!held) throw new Error('no level')
      return held
    }
    expect(selectionBounds(level())).toBeNull()
    await ok('foliage.select', { mode: 'all' })
    const box = selectionBounds(level())
    expect(box?.min.x).toBeLessThan(4)
    expect(box?.max.x).toBeGreaterThan(4)
    expect(box?.min.z).toBeLessThan(-2)
    expect(box?.max.z).toBeGreaterThan(-2)
    expect((await runAction('foliage.frame', {})).ok).toBe(false)
  })
})

const idOf = (value: unknown) =>
  typeof value === 'object' && value && 'id' in value ? String(value.id) : ''

/** The open level's foliage. */
const held = () => {
  const level = useLevelStore.getState().level
  if (!level) throw new Error('no level')
  return foliageOf(level)
}

describe('Fill on an actor', () => {
  it('covers the floor’s top, clears it with remove, in one undo step each', async () => {
    const floorId = useLevelStore.getState().level?.actors[0]?.id ?? ''
    await ok('foliage.addType', { mesh: MESH, painting: { density: 10 } })
    useFoliageStore.setState({ paintDensity: 1 })
    const filled = await ok('foliage.fill', { actorId: floorId })
    // The 40 m × 40 m top at 10 per 10 m × 10 m; its sides and bottom are too steep.
    expect(filled).toEqual({ added: 160, removed: 0 })
    expect(count()).toBe(160)
    expect(await ok('foliage.fill', { actorId: floorId, remove: true })).toEqual({
      added: 0,
      removed: 160,
    })
    undoLevel()
    expect(count()).toBe(160)
  })

  it('refuses an actor whose surface it does not cover, and a terrain and an actor together', async () => {
    const level = useLevelStore.getState().level
    if (!level) throw new Error('no level')
    const ball = { ...meshActor('sphere', 'Ball'), id: 'ball' }
    openLevel('Scenes/Main.scene.json', addActors(level, [ball]))
    await ok('foliage.addType', { mesh: MESH })
    expect((await runAction('foliage.fill', { actorId: 'ball' })).ok).toBe(false)
    expect((await runAction('foliage.fill', { actorId: 'ball', terrainId: 't' })).ok).toBe(false)
  })
})

describe('a settings patch', () => {
  it('changes the fields it names and leaves the others, those with a default too', async () => {
    const id = idOf(
      await ok('foliage.addType', {
        mesh: MESH,
        placement: { collisionWithWorld: true, averageNormal: true },
        instance: { enableDensityScaling: true },
      }),
    )
    await ok('foliage.updateType', {
      id,
      placement: { alignToNormal: false },
      instance: { cullDistance: { min: 10, max: 20 } },
      procedural: { maxAge: 4 },
    })
    const type = held().types[0]
    expect(type?.placement.collisionWithWorld).toBe(true)
    expect(type?.placement.averageNormal).toBe(true)
    expect(type?.instance.enableDensityScaling).toBe(true)
    expect(type?.procedural.scaleCurve).toEqual([
      { t: 0, value: 0 },
      { t: 1, value: 1 },
    ])
  })
})

describe('the blocking volumes', () => {
  it('blocks the volume it names until removed, and every one once that volume goes', async () => {
    const id = idOf(await ok('foliage.addType', { mesh: MESH }))
    const volume = idOf(
      await ok('foliage.addVolume', {
        origin: { x: -15, z: -15 },
        size: { x: 30, z: 30 },
        types: [id],
      }),
    )
    await ok('foliage.resimulate', { id: volume })
    const free = count()
    const blocking = idOf(
      await ok('foliage.addBlockingVolume', {
        origin: { x: -15, z: -15 },
        size: { x: 30, z: 30 },
        volume,
      }),
    )
    expect(useFoliageStore.getState().current).toBe(blocking)
    await ok('foliage.resimulate', { id: volume })
    expect(count()).toBe(0)
    await ok('foliage.updateBlockingVolume', { id: blocking, size: { x: 15, z: 30 } })
    await ok('foliage.resimulate', { id: volume })
    expect(count()).toBeGreaterThan(0)
    expect(count()).toBeLessThan(free)
    await ok('foliage.removeVolume', { id: volume })
    expect(held().blockingVolumes?.[0]?.volume).toBeNull()
    await ok('foliage.removeBlockingVolume', { id: blocking })
    expect(held().blockingVolumes).toEqual([])
    undoLevel()
    expect(held().blockingVolumes).toHaveLength(1)
    expect((await runAction('foliage.addBlockingVolume', { volume: 'none' })).ok).toBe(false)
  })
})

describe('the palette row’s menu', () => {
  it('selects the type’s instances, and removes the type', async () => {
    const id = idOf(await ok('foliage.addType', { mesh: MESH }))
    const type = () => held().types.find(one => one.id === id)
    const first = type()
    if (!first) throw new Error('no type')
    expect(paletteMenuRows(i18n.t, first).map(row => [row.key, row.disabled])).toEqual([
      ['select', true],
      ['remove', undefined],
    ])
    await ok('foliage.paint', { points: [[0, 0]], radius: 5, paintDensity: 1 })
    const painted = type()
    if (!painted) throw new Error('no type')
    const close = () => {}
    const [select, remove] = paletteMenuRows(i18n.t, painted)
    select?.onSelect(close)
    await flush()
    expect(selectedCount(useFoliageStore.getState())).toBe(count())
    remove?.onSelect(close)
    await flush()
    expect(held().types).toHaveLength(0)
    undoLevel()
    expect(held().types).toHaveLength(1)
  })
})

/** Lets the actions a menu row started finish. */
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('the grass action’s description', () => {
  it('cites each default of a variety of blades as the engine holds it', () => {
    const description = FOLIAGE_ACTIONS.find(
      action => action.name === 'foliage.updateGrass',
    )?.description
    const blades = description?.slice(description.indexOf('kind "blades"')) ?? ''
    const { blades: shape, ...variety } = GRASS_BLADE_DEFAULTS
    const { heightVariation, ...fields } = shape
    const defaults: Record<string, unknown> = { ...variety, ...fields, ...heightVariation }
    // A field, its unit or range, then its default in brackets: `clumping (0.5)`, `scale m (25)`.
    const cited = [...blades.matchAll(/([a-zA-Z]\w*)(?: m| 0–1)? \((\d+(?:\.\d+)?)(?: m)?[;):]/g)]
    expect(cited.length).toBeGreaterThan(15)
    for (const [, name, value] of cited)
      expect([name, Number(value)]).toEqual([name, defaults[name ?? '']])
    // The density and the two ranges, said their own way.
    expect(blades).toContain(`(${GRASS_BLADE_DEFAULTS.density};`)
    expect(blades).toContain(`height [min, max] m (${shape.height.join('–')})`)
    expect(blades).toContain(`width [min, max] m at the root (${shape.width.join('–')})`)
  })
})
