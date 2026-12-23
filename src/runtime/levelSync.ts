import type { Geometry, Material, Mesh, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { parentsFirst } from '@/model/hierarchy'
import type { Actor, ActorOf, Level } from '@/model/level'
import { RIG_SETTINGS } from '@/model/sequence'
import { runEach } from '@shared/collections'
import { ownOf } from './actors'
import { isMesh } from './meshes'
import {
  ACTOR_ID,
  applyTransform,
  applyValues,
  buildActor,
  hungActors,
  loadModel,
  ownMapsRead,
  meshGeometry,
  letGoOwnMaterial,
  meshMaterial,
  poseOf,
  wearActorFile,
  type AssetSource,
  type BuildOptions,
  type ModelScene,
} from './build'
import { freeAfterFrame, isDisposed, type FrameWorld } from './afterFrame'
import { lightPlaced, lightReady } from './lightFiles'
import { drawnChange } from './drawnChange'
import { drawsFile } from './fileUse'
import { keepMaterialFileOn, unwearMaterialFile } from './materialFiles'
import { holderOf, placeMount, rigTarget, rigValueOf } from './mounts'
import { writeCubeCapture } from './cubeCaptures'
import { writeFogSphere } from './fogSpheres'
import { leaveForGood } from './objectGone'
import { hideInMirror, writePlanarReflection } from './planarReflections'
import { createWaterLink, writeWater } from './water'
import { uvPlacement, type UvPlacement } from './uvTiling'
import { underWay } from './worldWork'

type Entry = {
  actor: Actor
  object: Object3D
  /** A mesh's own material: written in place, worn unless a material file covers it. */
  own: Material | null
  /** Own materials a newer one replaced: freed once the mesh no longer wears them (`sweep`) — never
   *  while drawn, never twice —, or with it when it leaves (`leave`). */
  stale: Set<Material>
  shape: string
  transform: string
  /** A new object on its way: the one drawn stays, and the newest actor is read once it lands. */
  building: boolean
  /** Bumped by every new object asked: only the last one asked takes the place of the one drawn. */
  turn: number
  /** Where the file a mesh wears places its maps, once read and if it says; else its own material. */
  filePlacement: UvPlacement | null
  /** What the geometry it wears was placed by (`placedKey`). */
  placed: string
  /** Its maps read the world: a pose that moves it moves them too. */
  onWorld: boolean
}

export type SyncOptions = BuildOptions & {
  /** A look or an object put on after the sync that asked for it: the view draws again. */
  landed?: () => void
  /**
   * An actor something else draws — the scene's built world —: its object stays, to be picked and
   * moved; its model is not loaded.
   */
  drawnElsewhere?: (id: string) => boolean
  /**
   * A mesh actor the scene's built world draws: its own mesh draws nothing (`onlyOwnerSee`). Left
   * out, as in a game, none is touched.
   */
  hiddenByWorld?: (id: string) => boolean
}

const placedKey = (
  actor: ActorOf<'mesh'>,
  placement: UvPlacement,
  pose: ArrayLike<number> | null,
): string =>
  // A part's own geometry lies its maps on its own coordinates: placement and pose change nothing.
  actor.geometry
    ? JSON.stringify([actor.geometry])
    : JSON.stringify([actor.shape, actor.size, placement, pose && Array.from(pose)])

/** What a mesh just built from `actor` wears, a pose it read aside: a parent's is yet to come. */
const builtKey = (actor: Actor): string =>
  actor.kind === 'mesh' ? placedKey(actor, uvPlacement(actor.material), null) : ''

const readsWorld = (actor: Actor): boolean =>
  actor.kind === 'mesh' && uvPlacement(actor.material).mode === 'world'

/** The body's fields — `physics`, `mass`, and `engine.physics` — which the play session reads and
 *  the drawn object does not: changing a collision must not rebuild a mesh. A model's animation
 *  is played over its node (`modelAnimator.ts`): choosing a clip must not load it again. */
const UNDRAWN_KEYS = new Set(['physics', 'mass', 'animation', 'animator'])

/** What an edit redraws rather than moves (`drawnChange` says how): everything but its pose,
 *  labels and body. */
function shapeKey(actor: Actor): string {
  const {
    transform: _t,
    name: _n,
    parentId: _p,
    components: _c,
    tags: _g,
    visible: _v,
    ...shape
  } = actor
  return JSON.stringify(shape, (key, value: unknown) => (UNDRAWN_KEYS.has(key) ? undefined : value))
}

/** The rig settings `from` stands at, a sequence's among them, written on `to` where it has them. */
function carryRig(from: Object3D, to: Object3D): void {
  for (const setting of RIG_SETTINGS) {
    const value = rigValueOf(from, setting)
    const target = rigTarget(to, setting)
    if (target && value !== null) target.value = value
  }
}

/**
 * Keeps engine objects in step with a level: an actor added is built, one moved is moved, one
 * removed is taken away, and one edited is redrawn as `drawnChange` says — its values written in
 * place, a mesh's new geometry or material put on it (the engine draws the old look until the new
 * one is ready), or a new object, put in place of the old one — in the editor once its model is
 * in, both changing places in one frame, which the engine draws the old one through until the new
 * one draws. The editor calls `sync`
 * after every edit; a game calls it once. Objects hang under `root`, parented as the actors are.
 */
export function createLevelSync(
  engine: Engine,
  scene: ModelScene,
  root: Object3D,
  assets: AssetSource,
  options: SyncOptions,
) {
  const entries = new Map<string, Entry>()
  /** What stands for the actors a playing sequence carries, one by each player of it (`standFor`). */
  const carried = new Map<string, Set<Object3D>>()
  /** Actors a gesture is moving: their object leads, the document follows. */
  const held = new Set<string>()
  /** Models still loading, and new objects on their way: what a capture waits for. */
  const loading = new Set<Promise<unknown>>()
  const track = (name: string, work: Promise<unknown>) => {
    const tracked = work
      .catch((error: unknown) =>
        console.warn(`[trillion3d-editor] actor ${name} could not be drawn`, error),
      )
      .finally(() => loading.delete(tracked))
    loading.add(tracked)
    underWay(options.world, tracked)
    return tracked
  }

  /** The sync is over (its view goes): nothing lands any more, what is on its way is dropped. */
  let stopped = false
  /** Objects gone for good: a model landing for one is destroyed (`loadModel`), and an own
   *  material made for one is never put on. */
  const departed = new WeakSet<Object3D>()

  /**
   * `object` gone for good with its own materials `owned` (`leaveForGood`), a model landing for it
   * later destroyed: what it held freed after `world`'s next frame, or at once without one. The one
   * way an object of the sync goes, whether it leaves, never entered or closes with its world.
   */
  const depart = (
    object: Object3D,
    owned: (Material | null)[],
    world: FrameWorld | undefined,
    worldGone = false,
  ): void => {
    departed.add(object)
    leaveForGood(object, world, owned, { worldGone })
  }

  /** An object that never entered the scene: what it read for itself goes at once. */
  const discard = (object: Object3D, own: Material | null): void => depart(object, [own], undefined)

  /** The entry's object leaves for good, with every own material made for it and the material file
   *  it wears: after the world's next frame, or at once as that world closes (`closing`), what
   *  the world took left to it if it was disposed. */
  const leave = (entry: Entry, closing?: { worldGone: boolean }) => {
    const owned = [entry.own, ...entry.stale]
    entry.stale.clear()
    depart(entry.object, owned, closing ? undefined : options.world, closing?.worldGone)
  }

  /** Landings told once a task, after the sync that may be running. */
  let telling = false
  const tell = () => {
    if (!options.landed || telling) return
    telling = true
    queueMicrotask(() => {
      telling = false
      options.landed?.()
    })
  }

  /** A new look on the mesh itself: the engine keeps drawing the old one until the new is ready. */
  const dress = (mesh: Mesh, look: { geometry?: Geometry; material?: Material }) => {
    if (look.geometry) mesh.geometry = look.geometry
    if (look.material) mesh.material = look.material
    tell()
  }

  /**
   * A mesh's geometry brought to what places its maps, when that changed: its own material or the
   * file it wears, and where it stands for the mode that reads the world. At once on a mesh no
   * frame has drawn yet (`drawn` false).
   */
  const fit = (entry: Entry, drawn = true) => {
    const { actor, object } = entry
    if (actor.kind !== 'mesh' || !isMesh(object)) return
    const placement = entry.filePlacement ?? uvPlacement(actor.material)
    entry.onWorld = placement.mode === 'world'
    const pose = entry.onWorld ? poseOf(object) : null
    const key = placedKey(actor, placement, pose)
    if (key === entry.placed) return
    entry.placed = key
    const geometry = meshGeometry(engine, actor, placement, pose ?? undefined)
    if (drawn) dress(object, { geometry })
    else object.geometry = geometry
  }

  /** How this sync's actors are built: what a file they wear says of their maps comes back here. */
  const building: BuildOptions = {
    ...options,
    placedByFile: (mesh, placement) => {
      const id = mesh.userData[ACTOR_ID]
      const entry = typeof id === 'string' ? entries.get(id) : undefined
      if (!entry) return
      entry.filePlacement = placement
      if (!entry.building) fit(entry)
    },
  }

  const remove = (id: string) => {
    const entry = entries.get(id)
    if (!entry) return
    entries.delete(id)
    // Children re-parent on their own pass; detach them first so they survive the removal.
    for (const child of hungActors(entry.object)) root.add(child)
    leave(entry)
  }

  /** What an object waits on to be whole: its model, else (the model drawn by another) its lights'
   *  files. Tracked by the add and the rebuild alike, so a capture waits on both. */
  const loaded = (object: Object3D, actor: Actor): Promise<unknown> =>
    options.drawnElsewhere?.(actor.id)
      ? lightReady(object)
      : loadModel(scene, object, assets, () => !stopped && !departed.has(object))

  /**
   * Hides a mesh the built world draws from every view, itself alone (`onlyOwnerSee`, which no
   * camera of the editor owns): its children stay drawn and it stays pickable, which
   * `visible = false` would not leave it. The actor's own `onlyOwnerSee` is kept: the object is
   * hidden for either reason. Written when it changes, and only where the editor asks for it.
   */
  const cover = (actor: Actor, object: Object3D) => {
    if (actor.kind !== 'mesh' || !options.hiddenByWorld) return
    const hidden = actor.engine?.object?.onlyOwnerSee === true || options.hiddenByWorld(actor.id)
    if (object.onlyOwnerSee !== hidden) object.onlyOwnerSee = hidden
  }

  const add = (actor: Actor, shape: string, transform: string): Entry => {
    const object = buildActor(engine, actor, assets, building)
    cover(actor, object)
    const entry: Entry = {
      actor,
      object,
      own: ownOf(object),
      stale: new Set(),
      shape,
      transform,
      building: false,
      turn: 0,
      filePlacement: null,
      placed: builtKey(actor),
      onWorld: readsWorld(actor),
    }
    entries.set(actor.id, entry)
    if (entry.own) underWay(options.world, ownMapsRead(entry.own))
    track(actor.name, loaded(object, actor))
    return entry
  }

  /** `object`, built from `actor`, drawn for the entry in place of the one it had, which it takes
   *  the children of, on its mount where it has one. */
  const replace = (entry: Entry, object: Object3D, own: Material | null, actor: Actor) => {
    const old = entry.object
    const holder = holderOf(object)
    for (const child of hungActors(old)) holder.add(child)
    // What a sequence wrote on the old rig — a preview's mount position — stays where the document
    // did not move it (`placeMount`): never the document's for the frames until its next write.
    carryRig(old, object)
    placeMount(object, entry.actor, actor)
    if (held.has(entry.actor.id)) {
      object.position.copy(old.position)
      object.quaternion.copy(old.quaternion)
      object.scale.copy(old.scale)
    } else {
      applyTransform(object, entry.actor.transform)
      entry.transform = JSON.stringify(entry.actor.transform)
    }
    object.name = entry.actor.name
    object.visible = old.visible
    ;(old.parent ?? root).add(object)
    leave(entry)
    entry.object = object
    cover(entry.actor, object)
    entry.own = own
    entry.placed = builtKey(actor)
    fit(entry)
    // A skinned mesh built anew bends by its bones from its first image.
    bindSkins()
    // Nor does a mirror show the new object of an actor it leaves out.
    hideInMirrors()
    linkWaters()
  }

  /**
   * A new object for `actor`: in a game at once; in the editor once its model is loaded, put in
   * the place of the one drawn in one frame — the engine draws a loaded model removed in the frame
   * that adds another until that one draws (`db859d3bee`), and a mesh the same way. Then the edits
   * made meanwhile.
   */
  const rebuild = (entry: Entry, actor: Actor) => {
    const object = buildActor(engine, actor, assets, building)
    const own = ownOf(object)
    const load = loaded(object, actor)
    if (!options.editor) {
      track(actor.name, load)
      return replace(entry, object, own, actor)
    }
    entry.building = true
    const turn = ++entry.turn
    track(
      actor.name,
      load.then(() => {
        // Never in the scene — the view went, a newer one overtook it (a picture painted twice), or
        // its actor left —: its own files go at once.
        if (stopped || entry.turn !== turn) return discard(object, own)
        entry.building = false
        if (entries.get(actor.id) !== entry) discard(object, own)
        else {
          replace(entry, object, own, actor)
          if (entry.actor !== actor) redraw(entry, actor, entry.actor)
        }
        tell()
      }),
    )
  }

  /** The object drawn for `from` brought to draw `to` (`drawnChange`). */
  const redraw = (entry: Entry, from: Actor, to: Actor) => {
    const change = drawnChange(from, to, options.editor)
    if (change.object) return rebuild(entry, to)
    const { object } = entry
    if (to.kind === 'mesh' && isMesh(object)) {
      if (change.geometry) fit(entry)
      if (change.material) refreshOwn(entry, to, object)
      if (change.file) {
        // Another file keeps the geometry until it is read, and the old file's build drawn until
        // its own is put on (`wearMaterialFile`). None gives the mesh's own back: at once, the old
        // file's build freed after the next frame, which may still draw it; or, its own built
        // again above, once that one's pictures are in (`refreshOwn`), the build drawn till then.
        if (to.materialFile) wearActorFile(engine, object, to, assets, building)
        else {
          entry.filePlacement = null
          fit(entry)
          if (change.material) keepMaterialFileOn(object)
          else {
            unwearMaterialFile(object, options.world)
            if (entry.own) dress(object, { material: entry.own })
          }
        }
      }
    }
    applyValues(object, to, entry.own)
    if (to.kind === 'fogSphere') writeFogSphere(engine, object, to)
    if (to.kind === 'planarReflection') writePlanarReflection(object, to)
    if (to.kind === 'cubeCapture') writeCubeCapture(object, to)
    if (to.kind === 'water') writeWater(object, to)
    // Last: writing the object's fields may have set `onlyOwnerSee` the actor's own way.
    cover(to, object)
  }

  /** The own materials `mesh` no longer wears, freed with their pictures after the next frame,
   *  which may still draw them. */
  const sweep = (entry: Entry, mesh: Mesh) => {
    const held: { dispose(): void }[] = []
    for (const material of entry.stale)
      if (material !== mesh.material) {
        entry.stale.delete(material)
        held.push({ dispose: () => letGoOwnMaterial(material) })
      }
    freeAfterFrame(held, options.world)
  }

  /**
   * A mesh's own material built again — an edit of it, or its pictures at their new URL — and put
   * on once they are in: no blink, no new geometry. Under a material file it waits out of sight.
   * The one it replaces is freed once no longer worn; one overtaken meanwhile, too.
   */
  const refreshOwn = (entry: Entry, actor: ActorOf<'mesh'>, mesh: Mesh) => {
    const made = meshMaterial(engine, actor, assets)
    if (entry.own) entry.stale.add(entry.own)
    entry.own = made.material
    const covered = () => entry.actor.kind === 'mesh' && entry.actor.materialFile !== undefined
    if (covered()) return sweep(entry, mesh)
    void made.loaded.then(() => {
      // Removed or rebuilt whole since: it went with what it wore (`leave`).
      if (departed.has(mesh)) return
      // Overtaken (and kept with the stale ones) or covered by a file since: what it replaced is
      // all that goes.
      if (entry.own !== made.material || covered()) return sweep(entry, mesh)
      mesh.material = made.material
      // A file it left, kept on it until now (`keepMaterialFileOn`), goes after the next frame.
      unwearMaterialFile(mesh, options.world)
      sweep(entry, mesh)
      tell()
    })
  }

  /** The bones each skinned mesh is bound by, as objects: bound again only when one is another. */
  const boundBy = new WeakMap<Object3D, readonly Object3D[]>()
  /** Every skinned mesh bent by its bones' objects, once all of them are built and hung. */
  const bindSkins = () => {
    for (const { actor, object } of entries.values()) {
      if (actor.kind !== 'mesh' || !actor.skin || !isMesh(object)) continue
      const bones = actor.skin.joints.flatMap(id => entries.get(id)?.object ?? [])
      // A bone of its skin gone: the mesh keeps the bones it had.
      if (bones.length !== actor.skin.joints.length) continue
      const before = boundBy.get(object)
      if (before?.length === bones.length && before.every((bone, at) => bone === bones[at]))
        continue
      object.skeleton = engine.animation.skeleton(bones, actor.skin.inverseBind)
      boundBy.set(object, bones)
    }
  }

  /** What each mirror leaves out of its image, as the objects that stand for those actors now, in the
   *  scene or carried by a sequence: one that stands nowhere is left out of the list. */
  const hideInMirrors = () => {
    for (const { actor, object } of entries.values())
      if (actor.kind === 'planarReflection')
        hideInMirror(
          object,
          (actor.hiddenActors ?? []).flatMap(id => {
            const placed = entries.get(id)
            return [...(placed ? [placed.object] : []), ...(carried.get(id) ?? [])]
          }),
        )
  }

  /** `object` stands for the actor `id` a sequence carries, no scene holding it: a mirror that names
   *  the actor hides it, until what this answers is called. */
  const standFor = (id: string, object: Object3D): (() => void) => {
    const standing = carried.get(id) ?? new Set()
    carried.set(id, standing.add(object))
    hideInMirrors()
    return () => {
      standing.delete(object)
      if (standing.size === 0) carried.delete(id)
      hideInMirrors()
    }
  }

  /** The physics' water, the waves that carry the waters drawn, and what each exclusion cuts. */
  const waterLink = createWaterLink(engine, root, options.world)
  const objectOf = (id: string) => entries.get(id)?.object ?? null
  const linkWaters = () => waterLink.link(entries.values(), objectOf, held.size > 0)

  const sync = (level: Level) => {
    if (stopped) return
    const alive = new Set(level.actors.map(actor => actor.id))
    for (const id of [...entries.keys()]) if (!alive.has(id)) remove(id)

    /** The actors this edit carried somewhere else, their children with them. */
    const moved = new Set<string>()
    for (const actor of parentsFirst(level.actors)) {
      let entry = entries.get(actor.id)
      const born = !entry
      // An edit replaces only the actors it touches: one kept as it was needs no key read again.
      if (entry?.actor !== actor) {
        const shape = shapeKey(actor)
        const transform = JSON.stringify(actor.transform)
        if (!entry) entry = add(actor, shape, transform)
        else {
          const before = entry.actor
          entry.actor = actor
          if (before.transform !== actor.transform || before.parentId !== actor.parentId)
            moved.add(actor.id)
          // A new object on its way reads the newest actor when it lands.
          if (entry.shape !== shape && !entry.building) redraw(entry, before, actor)
          entry.shape = shape
          if (entry.transform !== transform && !held.has(actor.id)) {
            applyTransform(entry.object, actor.transform)
            entry.transform = transform
          }
          // A rig's children ride its mount: placed again as an edit moves it.
          placeMount(entry.object, actor, before)
        }
        entry.object.name = actor.name
        entry.object.visible = actor.visible
        cover(actor, entry.object)
      }
      // On its parent's mount where it has one: an arm camera's socket, a camera rail's mount.
      const above = actor.parentId ? entries.get(actor.parentId)?.object : undefined
      const parent = above ? holderOf(above) : root
      // A held actor may ride the editor's pivot for the length of a drag: left where it is.
      if (entry.object.parent !== parent && !held.has(actor.id)) parent.add(entry.object)
      if (actor.parentId && moved.has(actor.parentId)) moved.add(actor.id)
      // Hung by now, its parents before it. Only a mesh reading the world looks at where it stands:
      // a gizmo step costs the others nothing, and a body a game moved keeps its pattern on it.
      if (entry.onWorld && !entry.building && (born || moved.has(actor.id))) fit(entry, !born)
    }
    bindSkins()
    hideInMirrors()
    linkWaters()
  }

  return {
    sync,
    standFor,
    /** Once a frame of a game: the physics' water where a script left the scene's. */
    followWaters: waterLink.follow,
    objectOf,
    actorOf: (id: string) => entries.get(id)?.actor ?? null,
    entries: () => entries.values(),
    hold(id: string, holding: boolean) {
      if (holding) held.add(id)
      else if (held.delete(id) && held.size === 0) linkWaters()
    },
    /** The document caught up with a gesture: its numbers are the object's now. */
    settled(id: string) {
      const entry = entries.get(id)
      if (entry) entry.transform = JSON.stringify(entry.actor.transform)
    },
    /** Ends the sync: nothing more lands. */
    stop() {
      stopped = true
    },
    /** Resolves once every light's files are read: never waits for a model. */
    async lightsReady() {
      // Each light's files settle on their own, a failure said where it is read (`buildBody`): one
      // light whose function fails to build never stops the level.
      await Promise.all([...entries.values()].map(entry => lightPlaced(entry.object)))
    },
    /**
     * Takes every object away, each with what it wears and read for itself — every one, though one
     * of them throws as it goes: the first failure is thrown once all went.
     */
    clear() {
      try {
        runEach([...entries.keys()], remove)
      } finally {
        // The physics lets go of the water that left with them.
        waterLink.link([], objectOf)
      }
    },
    /**
     * Ends the sync as its view closes, its world disposed (`closeViewport`): each object lets go
     * at once of the material files it wears and of its own materials, which outlive the world —
     * the wearers would be built again, the pictures stay held. Its model, its lights' files and
     * its node go with the world — if it was disposed (`isDisposed`): a world whose dispose refused
     * took none of them, which go at once here then. Every one, though one throws: the first
     * failure is thrown once all went.
     */
    close() {
      stopped = true
      const worldGone = options.world !== undefined && isDisposed(options.world)
      const closing = [...entries.values()]
      entries.clear()
      runEach(closing, entry => leave(entry, { worldGone }))
    },
    /**
     * A file changed — written, a picture painted and not saved yet, a model compiled again: a mesh
     * whose own material reads it reads it again (`refreshOwn`); any other actor that draws it
     * (`drawsFile`) is built again, the object drawn kept until the new one lands. `exact`: found by
     * its own path alone — a picture being painted, a manifest —, not by the folder a glTF reads
     * its pictures from. A material file's pictures are `materialFiles`'s.
     */
    fileChanged(path: string, exact = false) {
      for (const entry of entries.values()) {
        const { actor, object } = entry
        // A new object on its way read the picture as it was: it is built again instead.
        if (entry.building) {
          if (drawsFile(actor, path, !exact)) rebuild(entry, actor)
        } else if (
          actor.kind === 'mesh' &&
          isMesh(object) &&
          drawsFile(actor.material, path, false)
        )
          refreshOwn(entry, actor, object)
        // A glTF reads its pictures relative to its own URL, never a picture being painted: it is
        // loaded again for a file written there (`exact` false).
        else if (drawsFile(actor, path, !exact)) rebuild(entry, actor)
      }
    },
    /** The model actors `ids` built again: what draws their models changed (`drawnElsewhere`). */
    rebuildActors(ids: Iterable<string>) {
      for (const id of ids) {
        const entry = entries.get(id)
        if (entry && entry.actor.kind !== 'mesh') rebuild(entry, entry.actor)
      }
    },
    /** The mesh actors `ids` covered or uncovered as `hiddenByWorld` now says, built again never. */
    coverActors(ids: Iterable<string>) {
      for (const id of ids) {
        const entry = entries.get(id)
        if (entry) cover(entry.actor, entry.object)
      }
    },
    /** Settles once every model asked for so far has loaded, or failed (which the log reports). */
    async idle() {
      while (loading.size) await Promise.allSettled([...loading])
    },
  }
}
