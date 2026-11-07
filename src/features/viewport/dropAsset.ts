import type { Asset } from '@shared/domain/asset'
import { isRecord } from '@shared/guards'
import { parsedJson } from '@shared/text'
import { act, runAction } from '@/core/actions/registry'
import type { Viewport } from '@/engine/viewport'
import {
  isFinal,
  jobById,
  openProjectJobs,
  useCompileStore,
  type CompileJob,
} from '@/features/compile/compileStore'
import type { DraggedAsset } from '@/features/content/assetDrag'
import { ALL_ITEMS, PLACE_MIME } from '@/features/place/placeItems'
import { i18n } from '@/i18n/i18n'
import { compiledManifestIn, isCompiledManifest, placedModel } from '@/model/compiledModel'
import { createActor } from '@/model/factory'
import { Shape } from '@/model/level'
import { actorIdOf } from '@/runtime/build'
import { writeLog } from '@/stores/editor'
import { aimAtActors, aimAtLevel, landAimed, sayDropMissed } from '@/stores/level'
import { projectFs } from '@/stores/project'

/**
 * What a drop on the viewport does, whatever was dragged — an actor of Place Actors, a file of the
 * project, an asset of the account's library, a tile of the library panel: where it fell is asked
 * of the view at the drop, then it lands there.
 */

/** A Place Actors item being dropped: the `level.addActor` input it carries, and its name. */
type DroppedPlacement = { place: Record<string, unknown>; name: string }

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
 * whether the level it fell in is still the one open (`aimAtLevel`), which a drop that lands later
 * asks.
 */
type DropTarget = { under: string | null; point: [number, number, number]; aimed: () => boolean }

/** Where a drop falls when the view could not say: nowhere, which `landWaitedDrop` says. */
const NOWHERE: DropTarget = { under: null, point: [0, 0, 0], aimed: () => false }

/**
 * Whether a drop has missed already — the view never said where it fell, or its level is no
 * longer the one open —: asked before what a miss would waste, a file made or a compile.
 */
export const hasMissed = (target: DropTarget): boolean => !aimAtActors(target.aimed, [])()

/** Never rejects: a view torn down before it answered is a drop that fell `NOWHERE`. */
export async function dropTargetAt(viewport: Viewport, x: number, y: number): Promise<DropTarget> {
  const aimed = aimAtLevel()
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

/**
 * What a drop on the viewport does: an actor from Place Actors lands where it fell; a picture
 * paints the mesh under it, a material dresses it, a script joins the actor under it; a sound, a
 * particle system and a compiled model land where they fell; a level opens.
 */
function landDrop(drop: DraggedAsset | DroppedPlacement, target: DropTarget): void {
  const { under, point } = target
  if ('place' in drop)
    return act('level.addActor', { ...drop.place, position: restingOn(drop.place, point) }, 'ui')
  const { kind, path } = drop
  if (kind === 'level') return act('level.open', { path })
  if (kind === 'texture' && under)
    return act('level.updateActor', { id: under, patch: { material: { map: path } } })
  // A material dropped on a mesh in the viewport: the mesh wears it.
  if (kind === 'material' && under) return act('material.assign', { actorId: under, path })
  if (kind === 'script' && under)
    return act('level.addComponent', { id: under, type: 'script', props: { source: path } })
  // A sound drops as an Ambient Sound playing it, where it fell.
  if (kind === 'audio')
    return act('level.addActor', { kind: 'ambientSound', position: point, patch: { sound: path } })
  // A particle system drops as a Particle Effect playing it, where it fell.
  if (kind === 'particleSystem')
    return act('level.addActor', {
      kind: 'particleEffect',
      position: point,
      patch: { system: path },
    })
  if (kind === 'model' && isCompiledManifest(path))
    return act('level.addActor', placedModel(path, point))
  writeLog('warning', 'viewport', `Nothing to do with ${path} here`)
}

/** Where a dropped actor stands: on the surface it fell on, lifted by its own resting height. */
function restingOn(
  input: Record<string, unknown>,
  point: [number, number, number],
): [number, number, number] {
  if (input.kind !== 'mesh') return point
  const shape = Shape.catch('box').parse(input.shape)
  const lift = createActor('mesh', { shape }).transform.position[1]
  return [point[0], point[1] + lift, point[2]]
}

/** What lands on the actor under the pointer; the other kinds land at the point alone. */
const ON_ACTOR: ReadonlySet<string> = new Set(['texture', 'material', 'script'])

/**
 * A drop that waited — a pick, a download, a compile, a file written — lands where it was aimed,
 * else says it missed, under `name` (`landAimed`): the scene may no longer be the one it fell on,
 * nor hold the actor a picture, a material or a script fell on.
 */
export function landWaitedDrop(
  drop: DraggedAsset | DroppedPlacement,
  target: DropTarget,
  name: string,
): void {
  const { under } = target
  const onActor = under !== null && !('place' in drop) && ON_ACTOR.has(drop.kind)
  landAimed(aimAtActors(target.aimed, onActor ? [under] : []), name, () => landDrop(drop, target))
}

/** A Place Actors item dropped on the view, where it fell: a view gone before it answered misses. */
export async function dropPlacement(
  viewport: Viewport,
  placement: DroppedPlacement,
  x: number,
  y: number,
): Promise<void> {
  landWaitedDrop(placement, await dropTargetAt(viewport, x, y), placement.name)
}

/** The longest one wait lasts before the job is read again. */
const WAIT_MS = 50_000

/**
 * The newest compile of `source` this session knows in the open project, or none: another
 * project's model at the same path is another model, which this one never places.
 */
const newestCompileOf = (source: string): CompileJob | null =>
  openProjectJobs(useCompileStore.getState().jobs).find(job => job.source === source) ?? null

/** The job `compile.model` answered it started (`jobSummary`), or none. */
const startedJobOf = (answer: unknown): CompileJob | null =>
  isRecord(answer) && typeof answer.id === 'string' ? (jobById(answer.id) ?? null) : null

/**
 * The compiled model of a model's source: the compile its download started, waited for; else one
 * made before; else one started now. A compile that failed or was stopped holds nothing back: what
 * an earlier one left places, else it compiles again. `null` when it did not compile: the compile
 * has said why, and the file stays in the project for another try.
 */
async function compiledModelOf(source: string): Promise<string | null> {
  let job = newestCompileOf(source)
  if (job?.state === 'done') return job.manifest
  const { modelFolderOf, waitForJob } = await import('@/features/compile/jobs')
  if (!job || isFinal(job)) {
    const held = await compiledManifestIn(projectFs(), modelFolderOf(source))
    if (held) return held.path
    // Through the action an agent calls, which answers the job it started.
    const started = await runAction('compile.model', { path: source }, 'ui')
    job = started.ok ? startedJobOf(started.data) : null
  }
  while (job && !isFinal(job)) job = await waitForJob(job.id, WAIT_MS)
  return job?.state === 'done' ? job.manifest : null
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
): Promise<void> {
  const target = await dropTargetAt(viewport, x, y)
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
  landWaitedDrop({ kind: asset.type, path }, target, name)
}
