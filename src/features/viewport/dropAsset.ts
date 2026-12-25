import type { Asset } from '@shared/domain/asset'
import { isRecord } from '@shared/guards'
import { parsedJson } from '@shared/text'
import { act } from '@/core/actions/registry'
import type { Viewport } from '@/engine/viewport'
import { compiledModelOf } from '@/features/compile/compiledModelOf'
import type { DraggedAsset } from '@/features/content/assetDrag'
import { ALL_ITEMS, PLACE_MIME } from '@/features/place/placeItems'
import { i18n } from '@/i18n/i18n'
import { isCompiledManifest, placedModel } from '@/model/compiledModel'
import { createActor } from '@/model/factory'
import { actorById } from '@/model/hierarchy'
import { Shape, type Actor } from '@/model/level'
import { isSceneOnly } from '@/model/sequence'
import { actorIdOf } from '@/runtime/build'
import { writeLog } from '@/stores/editor'
import { carriedBy } from '@/features/sequenceEditor/pickedSpawn'
import { aimAtActors, aimAtLevel, landAimed, sayDropMissed, useLevelStore } from '@/stores/level'

/**
 * What a drop on the viewport does, whatever was dragged — an actor of Place Actors, a file of the
 * project, an asset of the account's library, a tile of the library panel: where it fell is asked
 * of the view at the drop, then it lands there.
 */

/** A Place Actors item being dropped: the `level.addActor` input it carries, and its name. */
type DroppedPlacement = { place: Record<string, unknown>; name: string }

/** What falls on the view: an item of Place Actors, or a file. */
type Dropped = DraggedAsset | DroppedPlacement

export function droppedPlacement(transfer: DataTransfer): DroppedPlacement | null {
  const carried = transfer.getData(PLACE_MIME)
  const value = parsedJson(carried)
  if (!isRecord(value)) return null
  // The item's own name, as Place Actors lists it: the drag carries its input as it wrote it.
  const item = ALL_ITEMS.find(one => JSON.stringify(one.input) === carried)
  return { place: { ...value }, name: item ? i18n.t(item.label) : carried }
}

/**
 * What a drop at a place of the view falls on: the actor under it, the point it lands on, and
 * whether it still lands where it fell (`DropSite.aim`), which a drop that lands later asks.
 */
type DropTarget = { under: string | null; point: [number, number, number]; aimed: () => boolean }

/**
 * Where a view's drops land: the scene its world shows (`SCENE_DROPS`), that world in a sequence's
 * tab (`sequenceSceneDrops`), or a sequence's stage (`stageDrops`), where what falls is the
 * sequence's own.
 */
export type DropSite = {
  /** Taken as a drop falls: whether what lands later still lands where it fell. */
  aim: () => () => boolean
  /**
   * Whether the actor `id` of the world the view shows takes a file of `kind` dropped on it — a
   * picture, a material, a script —: asked before anything is made for it, a library's file.
   */
  takes: (kind: string, id: string) => boolean
  /** Lands what fell at `target` as its own undo step once it came, else says it missed. */
  land: (drop: Dropped, target: DropTarget, name: string) => void
}

/** Where a drop falls when the view could not say: nowhere, which `landWaitedDrop` says. */
const NOWHERE: DropTarget = { under: null, point: [0, 0, 0], aimed: () => false }

/**
 * Whether a drop has missed already — the view never said where it fell, or what it fell on is no
 * longer there —: asked before what a miss would waste, a file made or a compile.
 */
export const hasMissed = (target: DropTarget): boolean => !target.aimed()

/** Never rejects: a view torn down before it answered is a drop that fell `NOWHERE`. */
export async function dropTargetAt(
  viewport: Viewport,
  x: number,
  y: number,
  site: DropSite = SCENE_DROPS,
): Promise<DropTarget> {
  const aimed = site.aim()
  try {
    const hit = await viewport.sceneryAt(x, y)
    // On the surface under the cursor; over empty space, on the grid under it; looking at the
    // sky, where the camera looks.
    const point: [number, number, number] = hit
      ? [hit.point.x, hit.point.y, hit.point.z]
      : (viewport.groundAt(x, y) ?? viewport.cameraPose().target)
    return { under: hit ? actorIdOf(hit.object) : null, point, aimed }
  } catch {
    return NOWHERE
  }
}

/** A Place Actors item where it fell, as `level.addActor` takes it. */
const placedAt = ({ place }: DroppedPlacement, point: [number, number, number]) => ({
  ...place,
  position: restingOn(place, point),
})

/**
 * The actor a file makes where it fell, as `level.addActor` takes it: a sound as an Ambient Sound
 * playing it, a particle system as a Particle Effect playing it, a Level Sequence as a Sequence
 * Player playing it, a compiled model. Null for what makes none: a picture, a material or a script,
 * which dress the actor under them, and a level, which opens.
 */
function actorOfFile({ kind, path }: DraggedAsset, point: [number, number, number]) {
  if (kind === 'audio') return { kind: 'ambientSound', position: point, patch: { sound: path } }
  if (kind === 'particleSystem')
    return { kind: 'particleEffect', position: point, patch: { system: path } }
  if (kind === 'levelSequence')
    return { kind: 'sequencePlayer', position: point, patch: { sequence: path } }
  if (kind === 'model' && isCompiledManifest(path)) return placedModel(path, point)
  return null
}

/**
 * A file, or an actor of Place Actors by its name, a view has no use for where it fell, said in the
 * log.
 */
const refused = (what: string): void =>
  writeLog('warning', 'viewport', i18n.t('viewport.dropRefused', { name: what }))

/**
 * What a drop on the scene's view does: an actor of Place Actors, and what a file makes
 * (`actorOfFile`), land where they fell; a picture paints the mesh under it, a material dresses
 * it, a script joins the actor under it; a level opens.
 */
function landDrop(drop: Dropped, target: DropTarget): void {
  const { under, point } = target
  if ('place' in drop) return act('level.addActor', placedAt(drop, point))
  const made = actorOfFile(drop, point)
  if (made) return act('level.addActor', made)
  const { kind, path } = drop
  if (kind === 'level') return act('level.open', { path })
  if (kind === 'texture' && under)
    return act('level.updateActor', { id: under, patch: { material: { map: path } } })
  // A material dropped on a mesh in the viewport: the mesh wears it.
  if (kind === 'material' && under) return act('material.assign', { actorId: under, path })
  if (kind === 'script' && under)
    return act('level.addComponent', { id: under, type: 'script', props: { source: path } })
  refused(path)
}

/** `point` raised by the height a new `actor` stands at over the ground. */
const lifted = (
  [x, y, z]: [number, number, number],
  { transform }: Actor,
): [number, number, number] => [x, y + transform.position[1], z]

/** Where a dropped actor stands: on the surface it fell on, lifted by its own resting height. */
function restingOn(
  input: Record<string, unknown>,
  point: [number, number, number],
): [number, number, number] {
  // A water stands over the ground it fell on, what cuts it at the same height: flat on it, neither
  // would show.
  if (input.kind === 'water' || input.kind === 'waterExclusion')
    return lifted(point, createActor(input.kind))
  if (input.kind !== 'mesh') return point
  const shape = Shape.catch('box').parse(input.shape)
  return lifted(point, createActor('mesh', { shape }))
}

/** What lands on the actor under the pointer; the other kinds land at the point alone. */
const ON_ACTOR: ReadonlySet<string> = new Set(['texture', 'material', 'script'])

/**
 * A drop that waited — a pick, a download, a compile, a file written — lands where it was aimed,
 * else says it missed, under `name` (`landAimed`): the scene may no longer be the one it fell on,
 * nor hold the actor a picture, a material or a script fell on.
 */
function landWaitedDrop(drop: Dropped, target: DropTarget, name: string): void {
  const { under } = target
  const onActor = under !== null && !('place' in drop) && ON_ACTOR.has(drop.kind)
  landAimed(aimAtActors(target.aimed, onActor ? [under] : []), name, () => landDrop(drop, target))
}

/**
 * Whether the scene's actor `id` takes a file of `kind`: any actor a picture or a script, a mesh
 * alone a material (`material.assign`).
 */
function sceneTakes(kind: string, id: string): boolean {
  const { level } = useLevelStore.getState()
  const actor = level && actorById(level, id)
  return !!actor && (kind !== 'material' || actor.kind === 'mesh')
}

/** The scene the view's world shows: what falls lands in it while it is the one open. */
export const SCENE_DROPS: DropSite = {
  aim: () => aimAtActors(aimAtLevel(), []),
  takes: sceneTakes,
  land: landWaitedDrop,
}

/**
 * Whether the actor `id` the sequence `path` carries takes a file of `kind`: a mesh's template
 * wears a picture or a material (`levelSequence.updateSpawn`); a script is a component, a scene's.
 */
function spawnTakes(path: string, kind: string, id: string): boolean {
  return carriedBy(path, id)?.kind === 'mesh' && (kind === 'texture' || kind === 'material')
}

/**
 * The file a drop brings and the sequence's own actor it fell on, when it dresses one — a picture, a
 * material or a script on a stand-in of the sequence `path` —; null for any other drop.
 */
function spawnDressed(path: string, drop: Dropped, under: string | null) {
  if (under === null || 'place' in drop || !ON_ACTOR.has(drop.kind)) return null
  return carriedBy(path, under) ? { file: drop, actorId: under } : null
}

/**
 * A file dropped on an actor a sequence carries itself: a picture paints its mesh template's
 * material, a material file is worn by it (`levelSequence.updateSpawn`), as on a mesh of the scene;
 * anything else is refused (`spawnTakes`).
 */
function dressSpawn(path: string, { kind, path: file }: DraggedAsset, actorId: string): void {
  if (!spawnTakes(path, kind, actorId)) return refused(file)
  const patch = kind === 'texture' ? { material: { map: file } } : { materialFile: file }
  act('levelSequence.updateSpawn', { path, actorId, patch })
}

/**
 * The scene's world in the tab of the sequence `path` (`SequenceView`): what falls lands as on the
 * scene's own view (`SCENE_DROPS`), save what dresses one of the sequence's stand-ins, which its
 * tab alone draws: that dresses its template (`dressSpawn`).
 */
export function sequenceSceneDrops(path: string): DropSite {
  return {
    aim: SCENE_DROPS.aim,
    takes: (kind, id) => (carriedBy(path, id) ? spawnTakes(path, kind, id) : sceneTakes(kind, id)),
    land: (drop, target, name) => {
      const dressed = spawnDressed(path, drop, target.under)
      if (!dressed) return SCENE_DROPS.land(drop, target, name)
      landAimed(target.aimed, name, () => dressSpawn(path, dressed.file, dressed.actorId))
    },
  }
}

/**
 * A sequence's stage (`SequenceView`): an actor of Place Actors, and what a file makes
 * (`actorOfFile`), land where they fell as actors the sequence `path` brings itself
 * (`levelSequence.spawn`), scene open or not, while its tab `stands`; what dresses one of its
 * stand-ins dresses its template (`dressSpawn`); a scene opens, as on every view; anything else is
 * refused as the scene's view refuses it, an actor only a scene holds too (`isSceneOnly`). The
 * stage's own sky and lights are no one's to dress.
 */
export function stageDrops(path: string, stands: () => boolean): DropSite {
  return {
    aim: () => stands,
    takes: (kind, id) => spawnTakes(path, kind, id),
    land: (drop, target, name) =>
      landAimed(target.aimed, name, () => {
        const dressed = spawnDressed(path, drop, target.under)
        if (dressed) return dressSpawn(path, dressed.file, dressed.actorId)
        const spawn = (made: object) => act('levelSequence.spawn', { ...made, path })
        if ('place' in drop) {
          const { kind } = drop.place
          if (typeof kind === 'string' && isSceneOnly(kind)) return refused(drop.name)
          return spawn(placedAt(drop, target.point))
        }
        const made = actorOfFile(drop, target.point)
        if (made && !isSceneOnly(made.kind)) spawn(made)
        else if (drop.kind === 'level') act('level.open', { path: drop.path })
        else refused(drop.path)
      }),
  }
}

/** A Place Actors item dropped on the view, where it fell: a view gone before it answered misses. */
export async function dropPlacement(
  viewport: Viewport,
  placement: DroppedPlacement,
  x: number,
  y: number,
  site: DropSite = SCENE_DROPS,
): Promise<void> {
  site.land(placement, await dropTargetAt(viewport, x, y, site), placement.name)
}

/**
 * An asset dropped on the view, a file of the project and an asset of the account's library alike
 * — what ADS's drop does through `droppedAsset`: dropped where the pointer let go. `pending` was
 * read off the event at the drop, so a library asset is already on its way down while the view is
 * asked what lies under the pointer, before the camera can move. A model's source is placed once
 * compiled, which a scene needs: the compile its download started, or one made before.
 */
export async function dropAsset(
  viewport: Viewport,
  pending: Promise<Asset | null>,
  x: number,
  y: number,
  site: DropSite = SCENE_DROPS,
): Promise<void> {
  const target = await dropTargetAt(viewport, x, y, site)
  const asset = await pending
  if (!asset) return
  const name = asset.name
  // Missed at the pick, or while the file came down: said now, before a compile that takes every
  // core and up to 3 GB for a scene that will not take it.
  if (hasMissed(target)) return sayDropMissed(name)
  const compiles = asset.type === 'model' && !isCompiledManifest(asset.id)
  const path = compiles ? await compiledModelOf(asset.id) : asset.id
  if (path === null) {
    // A compile stopped by a project or a level opened meanwhile is a miss, not a model that
    // would not compile.
    if (hasMissed(target)) return sayDropMissed(name)
    writeLog('warning', 'viewport', i18n.t('content.log.dropNotCompiled', { name }))
    return
  }
  site.land({ kind: asset.type, path }, target, name)
}
