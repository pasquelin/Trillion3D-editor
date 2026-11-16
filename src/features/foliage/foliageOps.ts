import type { FoliageType } from '@/model/foliage'
import type { Level } from '@/model/level'
import { landscapeBuilt } from '@/model/landscapeModule'
import { layersOf } from '@/model/worldEdits'
import {
  foliageOf,
  foliageTypeOf,
  foliageVolumeOf,
  setFoliageInstances,
} from '@/model/foliageEdits'
import { enabledTerrains } from '@/shared/domain/world'
import { editLevel, requireLevel } from '@/stores/level'
import { editorTerrainFiles } from '@/features/landscape/terrainProject'
import {
  clearArea,
  clearOn,
  eraseDab,
  fillArea,
  fillTriangles,
  invalidRefs,
  nearestRef,
  paintDab,
  placeSingle,
  reapplyDab,
  posedInstance,
  snapRefs,
  transformRefs,
  type InstanceMove,
} from './foliageBrushOps'
import {
  foliageGroundOf,
  loadFoliageGround,
  translucentActor,
  type FoliageGround,
} from '@/runtime/foliageGround'
import type { Random } from '@/runtime/foliageRandom'
import { OFF_GROUND_THRESHOLD } from './foliageDefaults'
import { actorSurface, staticColliders } from '@/runtime/foliageTrace'
import { projectModules } from '@/engine/openProjectModules'
import type { ProjectModules } from '@/engine/projectModules'
import { projectFs, useProjectStore } from '@/stores/project'
import { readText } from '@/vfs/types'
import {
  F,
  FOLIAGE_STRIDE,
  cellCount,
  cellFloats,
  cellKey,
  createCellEdit,
  parseRefKey,
  refKey,
  type FoliageInstance,
  type CellEdit,
  type InstanceRef,
} from '@/model/foliageInstances'
import { modelBoxOf } from '@/model/foliageBounds'
import {
  areaOf,
  boxAround,
  emptyBox,
  fromEuler,
  type Area,
  type WorldBox,
} from '@/runtime/foliageMath'
import type { XZ } from '@/engine/brushStroke'
import { containsXZ } from '@/shared/domain/relief'
import type { V3 } from '@shared/vec3'
import { resimulateVolume } from './foliageSimulation'
import { withoutKey } from '@shared/collections'
import { refusalOfModules } from '@/core/actions/registry'
import {
  fieldsOff,
  FOLIAGE_MODULES,
  groundJudgedModules,
  useFoliageStore,
  type ReapplyFlag,
} from './foliageStore'

/**
 * The foliage tools on the open level: each reads the ground, runs the pure brush of
 * `foliageBrushOps.ts` on the cells of every type it works on, and commits the cells it changed
 * as one step of the history (`gesture` merges the dabs of a stroke). The viewport's brush and the
 * `foliage.*` actions both come through here.
 */

/** What a stroke works on: the types it names, else the palette's checked ones. */
function typesFor(level: Level, ids?: readonly string[]): FoliageType[] {
  const wanted = ids ?? useFoliageStore.getState().active
  const named = foliageOf(level).types.filter(type => wanted.includes(type.id))
  if (!named.length)
    throw new Error(
      ids
        ? `None of these foliage types exists: ${ids.join(', ')}`
        : 'No foliage type is checked in the palette; pass types or check one with foliage.setTool',
    )
  // A type with no model paints nothing.
  const types = named.filter(type => type.mesh !== '')
  if (!types.length)
    throw new Error('These foliage types draw no model yet; give one with foliage.updateType')
  return types
}

/** The ground last read, and what it was read from: a stroke changes the foliage, never these. */
let groundHeld: { ground: FoliageGround; read: GroundSource } | null = null

type GroundSource = {
  world: Level['world']
  actors: Level['actors']
  files: number
  modules: ProjectModules
}

const groundSourceOf = (level: Level, modules: ProjectModules): GroundSource => ({
  world: level.world,
  actors: level.actors,
  // A heightmap or a material file written anew changes what the ground reads.
  files: useProjectStore.getState().filesRevision,
  // The rules the ground gives effect to follow the project's word on the modules.
  modules,
})

/**
 * The ground under the open level, its files read first: read again only when its terrains, its
 * actors, the project's files or its modules change, as each dab of a stroke asks for it — its
 * terrains as the view builds them (`landscapeBuilt`): none while the project switches the
 * terrain off, the placement rules on their paint then given no effect (`unruled`). The terrain's
 * decision alone (not `sceneBuilt`): the ground is the terrains and the actors under the brush,
 * which no other module's decision changes. What places new instances reads it as it is; what
 * judges those the scene holds is refused over a terrain meanwhile (`groundJudgedModules`).
 */
export async function groundNow(): Promise<FoliageGround> {
  const modules = projectModules()
  const level = landscapeBuilt(requireLevel(), modules)
  const held = groundHeld
  const now = groundSourceOf(level, modules)
  if (
    held &&
    held.read.world === now.world &&
    held.read.actors === now.actors &&
    held.read.files === now.files &&
    held.read.modules === now.modules
  )
    return held.ground
  await loadFoliageGround(level, editorTerrainFiles, readProjectText)
  const read = landscapeBuilt(requireLevel(), modules)
  const ground: FoliageGround = {
    ...foliageGroundOf(read, editorTerrainFiles),
    unruled: fieldsOff(FOLIAGE_MODULES.placement, modules),
  }
  groundHeld = { ground, read: groundSourceOf(read, modules) }
  return ground
}

/** A project file's text, for the material files the meshes wear. */
const readProjectText = (path: string): Promise<string> => readText(projectFs(), path)

/** Runs `work` on each type's cells and commits those it changed, in one history step. */
function commit(
  gesture: string,
  types: readonly FoliageType[],
  work: (type: FoliageType, cells: CellEdit) => void,
): void {
  const edits = types
    .filter(type => !type.locked && type.enabled)
    .map(type => {
      const cells = createCellEdit(type.instances)
      work(type, cells)
      return { type, cells }
    })
    .filter(({ cells }) => cells.changed())
  if (!edits.length) return
  editLevel(gesture, level =>
    edits.reduce(
      (next, { type, cells }) => setFoliageInstances(next, type.id, { chunks: cells.chunks() }),
      level,
    ),
  )
}

export type StrokeTool = 'paint' | 'erase' | 'reapply' | 'lasso'

export type StrokeInput = {
  tool: StrokeTool
  dabs: readonly XZ[]
  types?: readonly string[]
  /** Lasso: true takes the instances out of the selection (the Lasso with Shift). */
  deselect?: boolean
  random?: Random
  /** What this stroke already reapplied, shared by its calls (`FOLIAGE_Readjusted`). */
  done?: Set<string>
  /** Each type's cells as the stroke found them, for Reapply's density (`InstanceSnapshot`). */
  snapshots?: Map<string, CellEdit>
  /**
   * Lasso: each type's selection as this stroke holds it, shared by its calls: a move over what
   * is selected already copied the whole selection and wrote it back, redrawing every mark.
   */
  selecting?: Map<string, Set<string>>
  /** The brush for this stroke; absent, the Foliage panel's. */
  radius?: number
  paintDensity?: number
  eraseDensity?: number
  /** A pen's pressure, 0..1, scaling what Paint adds and Erase takes; 1 with a mouse. */
  pressure?: number
  /** What Reapply applies again; absent, the Foliage panel's. */
  flags?: readonly ReapplyFlag[]
}

/** One run of dabs of a brush tool; returns what it changed, per tool. */
export function strokeFoliage(
  ground: FoliageGround,
  input: StrokeInput,
  gesture: string,
): { added: number; removed: number; changed: number; selected: number } {
  const level = requireLevel()
  const state = useFoliageStore.getState()
  const types = typesFor(level, input.types)
  const random = input.random ?? Math.random
  const radius = input.radius ?? state.radius
  const result = { added: 0, removed: 0, changed: 0, selected: 0 }
  if (input.tool === 'lasso') {
    const selecting = input.selecting ?? new Map<string, Set<string>>()
    for (const type of types) {
      const cells = createCellEdit(type.instances)
      let keys = selecting.get(type.id)
      if (!keys) selecting.set(type.id, (keys = new Set(state.selection[type.id] ?? [])))
      let moved = false
      for (const [x, z] of input.dabs)
        for (const { ref } of cells.inside({ x, z, radius })) {
          const key = refKey(ref)
          if (input.deselect) moved = keys.delete(key) || moved
          else if (!keys.has(key)) {
            keys.add(key)
            moved = true
          }
        }
      if (moved) setSelection(type.id, [...keys])
      result.selected += keys.size
    }
    return result
  }
  const done = input.done ?? new Set<string>()
  const snapshots = input.snapshots ?? new Map<string, CellEdit>()
  // None of a module switched off, held from before though it be (`FOLIAGE_MODULES.reapply`).
  const flagsOff = fieldsOff(FOLIAGE_MODULES.reapply, projectModules())
  const flags = new Set((input.flags ?? state.reapply).filter(flag => !flagsOff.has(flag)))
  const follow: Record<string, string[]> = {}
  commit(gesture, types, (type, cells) => {
    for (const [x, z] of input.dabs) {
      const brush = { x, z, radius }
      if (input.tool === 'paint')
        result.added += paintDab({
          type,
          cells,
          brush,
          paintDensity: input.paintDensity ?? state.paintDensity,
          filters: state.filters,
          ground,
          random,
          pressure: input.pressure,
        })
      else if (input.tool === 'erase')
        result.removed += eraseDab({
          type,
          cells,
          brush,
          eraseDensity: input.eraseDensity ?? state.eraseDensity,
          random,
          pressure: input.pressure,
        })
      else {
        const filters = state.filters
        const snapshot = snapshots.get(type.id) ?? createCellEdit(type.instances)
        snapshots.set(type.id, snapshot)
        const reapplied = reapplyDab({
          type,
          cells,
          brush,
          flags,
          filters,
          ground,
          random,
          done,
          snapshot,
          pressure: input.pressure,
        })
        result.changed += reapplied.changed
        result.removed += reapplied.removed
        result.added += reapplied.added
      }
    }
    const held = state.selection[type.id]
    if (input.tool === 'reapply' && held) follow[type.id] = cells.packed(refsOf(held)).map(refKey)
  })
  // Reapply keeps the selection on its instances, wherever their slots went.
  if (input.tool === 'reapply')
    for (const [id, keys] of Object.entries(follow)) setSelection(id, keys)
  else if (result.removed || result.added) dropSelection(types.map(type => type.id))
  return result
}

/** Single Instance: one of each checked type at the point, or the next one in turn (Cycle). */
export function placeSingleAt(
  ground: FoliageGround,
  at: XZ,
  gesture: string,
  input: { types?: readonly string[]; random?: Random } = {},
): number {
  const level = requireLevel()
  const state = useFoliageStore.getState()
  const all = typesFor(level, input.types)
  const types = state.single === 'cycle' ? [all[state.cycle % all.length]].filter(isType) : all
  let placed = 0
  commit(gesture, types, (type, cells) => {
    if (
      placeSingle({
        type,
        cells,
        x: at[0],
        z: at[1],
        filters: state.filters,
        ground,
        random: input.random ?? Math.random,
      })
    )
      placed += 1
  })
  if (placed && state.single === 'cycle') useFoliageStore.setState({ cycle: state.cycle + 1 })
  return placed
}

const isType = (type: FoliageType | undefined): type is FoliageType => type !== undefined

/** The area of the terrain under a point, or of the named one. */
export function terrainArea(level: Level, at: XZ | null, terrainId?: string): Area | null {
  const terrains = enabledTerrains(layersOf(level))
  const terrain = terrainId
    ? terrains.find(one => one.id === terrainId)
    : at
      ? terrains.find(one => containsXZ(one, at[0], at[1]))
      : terrains[0]
  return terrain ? areaOf(terrain) : null
}

/**
 * Why a stroke of `tool` the viewport starts is refused now, as its action is (`foliage.reapply`'s
 * `module`): Reapply judging what stands over a terrain the ground cannot read
 * (`groundJudgedModules`). Null while it may run.
 */
export const strokeRefusal = (tool: StrokeTool) =>
  tool === 'reapply' ? refusalOfModules(groundJudgedModules()) : null

/** Fill (Paint Bucket) on a terrain: covers it, or with `remove` clears it. */
export function fillTerrain(
  ground: FoliageGround,
  area: Area,
  gesture: string,
  input: { types?: readonly string[]; remove?: boolean; random?: Random } = {},
): { added: number; removed: number } {
  const level = requireLevel()
  const state = useFoliageStore.getState()
  const result = { added: 0, removed: 0 }
  commit(gesture, typesFor(level, input.types), (type, cells) => {
    if (input.remove) result.removed += clearArea(cells, area)
    else
      result.added += fillArea({
        type,
        cells,
        area,
        paintDensity: state.paintDensity,
        filters: state.filters,
        ground,
        random: input.random ?? Math.random,
      })
  })
  if (result.removed || result.added)
    dropSelection(typesFor(level, input.types).map(type => type.id))
  return result
}

/**
 * Fill (Paint Bucket) on a box or plane actor: its faces covered, or with `remove` the instances
 * standing on it taken away. Refused on any other actor, and on a see-through one while the
 * Translucent filter is off.
 */
export function fillActor(
  ground: FoliageGround,
  actorId: string,
  gesture: string,
  input: { types?: readonly string[]; remove?: boolean; random?: Random } = {},
): { added: number; removed: number } {
  const level = requireLevel()
  const state = useFoliageStore.getState()
  const actor = level.actors.find(one => one.id === actorId)
  if (!actor) throw new Error(`No actor with id ${actorId}; call level.list`)
  const colliders = staticColliders(level, translucentActor)
  const surface = actorSurface(colliders, actorId)
  if (!surface)
    throw new Error(`Fill covers a terrain, a box or a plane; ${actor.name} is none of them`)
  const translucent = colliders.find(one => one.actorId === actorId)?.translucent
  if (!input.remove && translucent && !state.filters.translucent)
    throw new Error(`${actor.name} is see-through: turn the Translucent filter on to fill it`)
  const types = typesFor(level, input.types)
  const result = { added: 0, removed: 0 }
  const holds = (point: V3) => surface.holds(point, OFF_GROUND_THRESHOLD)
  commit(gesture, types, (type, cells) => {
    if (input.remove) result.removed += clearOn(cells, holds)
    else
      result.added += fillTriangles({
        type,
        cells,
        triangles: surface.triangles,
        paintDensity: state.paintDensity,
        filters: state.filters,
        ground,
        random: input.random ?? Math.random,
      })
  })
  if (result.removed || result.added) dropSelection(types.map(type => type.id))
  return result
}

// --- Selection ----------------------------------------------------------------------------------

function setSelection(typeId: string, keys: readonly string[]): void {
  useFoliageStore.setState(({ selection }) => ({
    selection: keys.length ? { ...selection, [typeId]: keys } : withoutKey(selection, typeId),
  }))
}

/** An edit that added or removed instances moves slots: their selection no longer points right. */
function dropSelection(typeIds: readonly string[]): void {
  const held = useFoliageStore.getState().selection
  if (!typeIds.some(id => held[id])) return
  for (const id of typeIds) setSelection(id, [])
}

const refsOf = (keys: readonly string[] = []): InstanceRef[] =>
  keys.flatMap(key => {
    const ref = parseRefKey(key)
    return ref ? [ref] : []
  })

/** Select (click): the nearest instance of a checked type within `reach`; `add` keeps the rest. */
export function selectAt(at: XZ, reach: number, add: boolean, types?: readonly string[]): number {
  const level = requireLevel()
  let best: { type: FoliageType; ref: InstanceRef; distance: number } | null = null
  for (const type of typesFor(level, types)) {
    const cells = createCellEdit(type.instances)
    const ref = nearestRef(cells, at[0], at[1], reach)
    const instance = ref ? cells.get(ref) : undefined
    if (!ref || !instance) continue
    const distance = Math.hypot(instance.x - at[0], instance.z - at[1])
    if (!best || distance < best.distance) best = { type, ref, distance }
  }
  if (!add) useFoliageStore.setState({ selection: {} })
  if (!best) return 0
  const key = refKey(best.ref)
  const held = useFoliageStore.getState().selection[best.type.id] ?? []
  // Ctrl+click toggles the instance in the selection.
  setSelection(best.type.id, held.includes(key) ? held.filter(one => one !== key) : [...held, key])
  return 1
}

/** All, Invalid or none, for the checked types (Select all, Select invalid, Deselect). */
export function selectWhich(
  which: 'all' | 'invalid' | 'none',
  ground: FoliageGround | null,
  types?: readonly string[],
): number {
  if (which === 'none') {
    useFoliageStore.setState({ selection: {} })
    return 0
  }
  const level = requireLevel()
  const filters = useFoliageStore.getState().filters
  let count = 0
  for (const type of typesFor(level, types)) {
    const cells = createCellEdit(type.instances)
    const refs =
      which === 'all' || !ground
        ? cells.all().map(({ ref }) => ref)
        : invalidRefs(cells, ground, filters)
    setSelection(type.id, refs.map(refKey))
    count += refs.length
  }
  return count
}

/** Remove: the selected instances go. */
export function removeSelected(gesture: string): number {
  const level = requireLevel()
  const selection = useFoliageStore.getState().selection
  let removed = 0
  const types = foliageOf(level).types.filter(type => selection[type.id]?.length)
  commit(gesture, types, (type, cells) => {
    const refs = refsOf(selection[type.id])
    cells.remove(refs)
    removed += refs.length
  })
  useFoliageStore.setState({ selection: {} })
  return removed
}

/** Moves, turns or scales the selection, or drops it onto the ground (`snap`). */
export function transformSelected(
  change: { offset?: V3; yaw?: number; scale?: number; snap?: boolean },
  ground: FoliageGround | null,
  gesture: string,
): number {
  const level = requireLevel()
  const state = useFoliageStore.getState()
  const types = foliageOf(level).types.filter(type => state.selection[type.id]?.length)
  let moved = 0
  const next: Record<string, string[]> = {}
  commit(gesture, types, (type, cells) => {
    let refs = refsOf(state.selection[type.id])
    if (change.offset || change.yaw || change.scale) refs = transformRefs(cells, refs, change)
    if (change.snap && ground) refs = snapRefs(type, cells, refs, ground, state.filters)
    moved += refs.length
    next[type.id] = cells.packed(refs).map(refKey)
  })
  // A move can carry instances to another cell: the selection follows them there.
  useFoliageStore.setState(current => ({ selection: { ...current.selection, ...next } }))
  return moved
}

// --- Gizmo ----------------------------------------------------------------------------------

/**
 * What a gizmo drag carries: per type, the cells without the selection (or with it, when Alt
 * duplicates), and the selected instances as the drag found them. Every step of the drag is laid
 * from these, so the refs it hands the selection stay right whatever the cells became.
 */
export type InstanceDrag = {
  pivot: V3
  gesture: string
  held: { typeId: string; base: FoliageType['instances']; from: FoliageInstance[] }[]
}

/**
 * Where each selected instance stands, `most` at most. Straight from the packed floats: the gizmo
 * and the marks ask on every change of the selection.
 */
export function eachSelectedPosition(
  level: Level,
  visit: (x: number, y: number, z: number) => void,
  most = Infinity,
): void {
  const selection = useFoliageStore.getState().selection
  let seen = 0
  for (const type of foliageOf(level).types) {
    const refs = refsOf(selection[type.id])
    if (!refs.length) continue
    const chunks = new Map(
      type.instances.chunks.map(chunk => [cellKey(chunk.column, chunk.row), chunk]),
    )
    for (const ref of refs) {
      const chunk = chunks.get(cellKey(ref.column, ref.row))
      if (!chunk || ref.index >= cellCount(chunk)) continue
      if (seen++ >= most) return
      const floats = cellFloats(chunk)
      const at = ref.index * FOLIAGE_STRIDE
      visit(floats[at] ?? 0, floats[at + F.y] ?? 0, floats[at + F.z] ?? 0)
    }
  }
}

/** Where the selection's handles stand: the middle of the selected instances, or null. */
export function selectionPivot(level: Level): V3 | null {
  let count = 0
  const sum = { x: 0, y: 0, z: 0 }
  eachSelectedPosition(level, (x, y, z) => {
    sum.x += x
    sum.y += y
    sum.z += z
    count += 1
  })
  return count ? { x: sum.x / count, y: sum.y / count, z: sum.z / count } : null
}

/**
 * The box round the selected instances: each one's model box, turned
 * and sized as the instance is; null with nothing selected.
 */
export function selectionBounds(level: Level): WorldBox | null {
  const selection = useFoliageStore.getState().selection
  const out = emptyBox()
  for (const type of foliageOf(level).types) {
    const refs = refsOf(selection[type.id])
    if (!refs.length) continue
    const cells = createCellEdit(type.instances)
    const box = modelBoxOf(type.mesh)
    for (const ref of refs) {
      const instance = cells.get(ref)
      if (!instance) continue
      const rotation = fromEuler({ x: instance.rx, y: instance.ry, z: instance.rz })
      const scale = { x: instance.sx, y: instance.sy, z: instance.sz }
      boxAround(box, rotation, scale, instance, out)
    }
  }
  return Number.isFinite(out.min.x) ? out : null
}

/** A drag begins: with `duplicate` (Alt), the originals stay and copies move. */
export function beginInstanceDrag(gesture: string, duplicate: boolean): InstanceDrag | null {
  const level = requireLevel()
  const pivot = selectionPivot(level)
  if (!pivot) return null
  const selection = useFoliageStore.getState().selection
  const held = foliageOf(level)
    .types.filter(type => !type.locked && type.enabled && selection[type.id]?.length)
    .map(type => {
      const cells = createCellEdit(type.instances)
      const refs = refsOf(selection[type.id])
      const from = refs.flatMap(ref => {
        const instance = cells.get(ref)
        return instance ? [instance] : []
      })
      if (!duplicate) cells.remove(refs)
      return { typeId: type.id, base: { chunks: cells.chunks() }, from }
    })
  return held.length ? { pivot, gesture, held } : null
}

/** One step of the drag: the held instances laid again from their start, the selection on them. */
export function poseInstanceDrag(drag: InstanceDrag, move: Omit<InstanceMove, 'pivot'>): void {
  const selection: Record<string, string[]> = {}
  editLevel(drag.gesture, level =>
    drag.held.reduce((next, { typeId, base, from }) => {
      const cells = createCellEdit(base)
      selection[typeId] = from.map(instance =>
        refKey(cells.add(posedInstance(instance, { ...move, pivot: drag.pivot }))),
      )
      return setFoliageInstances(next, typeId, { chunks: cells.chunks() })
    }, level),
  )
  useFoliageStore.setState(state => ({ selection: { ...state.selection, ...selection } }))
}

// --- Procedural ---------------------------------------------------------------------------------

/** Resimulate: the volume's own instances replaced by a new simulation, in one history step. */
export function resimulate(
  ground: FoliageGround,
  volumeId: string,
  gesture: string,
): Record<string, number> {
  const level = requireLevel()
  const volume = foliageVolumeOf(level, volumeId)
  const types = volume.types
    .map(id => foliageTypeOf(level, id))
    .filter(type => !type.locked && type.mesh !== '')
  if (!types.length)
    throw new Error('This volume grows no foliage type yet: add some with foliage.updateVolume')
  const grown = resimulateVolume(volume, types, ground, foliageOf(level).blockingVolumes ?? [])
  const counts: Record<string, number> = {}
  editLevel(gesture, current =>
    [...grown].reduce((next, [typeId, instances]) => {
      counts[typeId] = createCellEdit(instances).tagged(volume.tag).length
      return setFoliageInstances(next, typeId, instances)
    }, current),
  )
  dropSelection(types.map(type => type.id))
  return counts
}

/** Takes away what a volume grew, leaving the painted instances. */
export function clearVolume(volumeId: string, gesture: string): number {
  const level = requireLevel()
  const volume = foliageVolumeOf(level, volumeId)
  let removed = 0
  const types = foliageOf(level).types.filter(type => !type.locked)
  commit(gesture, types, (_type, cells) => {
    const refs = cells.tagged(volume.tag)
    cells.remove(refs)
    removed += refs.length
  })
  return removed
}
