import type { LoadedModel, Material, Mesh, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { parentsFirst } from '@/model/hierarchy'
import type { Actor, ActorOf, Level } from '@/model/level'
import { isMesh } from './actors'
import {
  ACTOR_ID,
  applyTransform,
  applyValues,
  buildActor,
  loadModel,
  meshGeometry,
  meshMaterial,
  poseOf,
  wearActorFile,
  type AssetSource,
  type BuildOptions,
} from './build'
import { drawable, dressMesh, type Look } from './dress'
import { drawnChange } from './drawnChange'
import { releaseDetachedMaterials, unwearMaterialFile } from './materialFiles'
import { uvPlacement, type UvPlacement } from './uvTiling'

type Entry = {
  actor: Actor
  object: Object3D
  /** A mesh's own material: written in place, worn unless a material file covers it. */
  own: Material | null
  shape: string
  transform: string
  /** A new object on its way: the one drawn stays, and the newest actor is read once it lands. */
  building: boolean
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
}

const placedKey = (
  actor: ActorOf<'mesh'>,
  placement: UvPlacement,
  pose: ArrayLike<number> | null,
): string => JSON.stringify([actor.shape, actor.size, placement, pose && Array.from(pose)])

/** What a mesh just built from `actor` wears, a pose it read aside: a parent's is yet to come. */
const builtKey = (actor: Actor): string =>
  actor.kind === 'mesh' ? placedKey(actor, uvPlacement(actor.material), null) : ''

const readsWorld = (actor: Actor): boolean =>
  actor.kind === 'mesh' && uvPlacement(actor.material).mode === 'world'

/** The material a mesh was built in: its own, before a material file covers it. */
function ownOf(object: Object3D): Material | null {
  if (!isMesh(object)) return null
  const material = object.material
  return Array.isArray(material) ? null : material
}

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

/**
 * Keeps engine objects in step with a level: an actor added is built, one moved is moved, one
 * removed is taken away, and one edited is redrawn as `drawnChange` says — its values written in
 * place, a mesh's new geometry or material put on, or a new object, the last two only once the
 * world can draw them (`options.ready`), what was drawn kept until then. The editor calls `sync`
 * after every edit; a game calls it once. Objects hang under `root`, parented as the actors are.
 */
export function createLevelSync(
  engine: Engine,
  scene: { load(url: string): Promise<LoadedModel> },
  root: Object3D,
  assets: AssetSource,
  options: SyncOptions,
) {
  const entries = new Map<string, Entry>()
  /** Actors a gesture is moving: their object leads, the document follows. */
  const held = new Set<string>()
  /** Models still loading, and new objects on their way: what a capture waits for. */
  const loading = new Set<Promise<unknown>>()
  const track = (work: Promise<unknown>) => {
    const tracked = work.finally(() => loading.delete(tracked))
    loading.add(tracked)
    return tracked
  }

  /** An object left since the material files last let go of what no scene holds. */
  let left = false
  const letGo = () => {
    if (left) releaseDetachedMaterials()
    left = false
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

  const dress = (mesh: Mesh, look: Look) => dressMesh(engine, mesh, look, options.ready, tell)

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
    left = true
    entries.delete(id)
    // Children re-parent on their own pass; detach them first so they survive the removal.
    for (const child of [...entry.object.children])
      if (typeof child.userData[ACTOR_ID] === 'string') root.add(child)
    entry.object.removeFromParent()
  }

  const add = (actor: Actor, shape: string, transform: string): Entry => {
    const object = buildActor(engine, actor, assets, building)
    const entry: Entry = {
      actor,
      object,
      own: ownOf(object),
      shape,
      transform,
      building: false,
      filePlacement: null,
      placed: builtKey(actor),
      onWorld: readsWorld(actor),
    }
    entries.set(actor.id, entry)
    track(loadModel(scene, object, assets))
    return entry
  }

  /** `object`, built from `actor`, drawn for the entry in place of the one it had, which it takes
   *  the children of. */
  const replace = (entry: Entry, object: Object3D, own: Material | null, actor: Actor) => {
    const old = entry.object
    for (const child of [...old.children])
      if (typeof child.userData[ACTOR_ID] === 'string') object.add(child)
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
    old.removeFromParent()
    left = true
    entry.object = object
    entry.own = own
    entry.placed = builtKey(actor)
    fit(entry)
  }

  /**
   * A new object for `actor`: in a game at once; in the editor built hidden beside the one drawn,
   * which it replaces once the world can draw it, its model loaded. Then the edits made meanwhile.
   */
  const rebuild = (entry: Entry, actor: Actor) => {
    const object = buildActor(engine, actor, assets, building)
    const own = ownOf(object)
    const load = loadModel(scene, object, assets)
    const { ready } = options
    if (!ready) {
      track(load)
      return replace(entry, object, own, actor)
    }
    entry.building = true
    object.visible = false
    ;(entry.object.parent ?? root).add(object)
    track(
      Promise.all([load, drawable(ready)]).then(() => {
        entry.building = false
        if (entries.get(actor.id) !== entry) {
          object.removeFromParent()
          left = true
        } else {
          replace(entry, object, own, actor)
          if (entry.actor !== actor) redraw(entry, actor, entry.actor)
        }
        letGo()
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
      if (change.material) {
        const made = meshMaterial(engine, to, assets, options.editor)
        entry.own = made.material
        // Under a material file, the own material waits out of sight for the file to go.
        if (!to.materialFile)
          void made.loaded.then(() => {
            if (entry.own === made.material) dress(object, { material: made.material })
          })
      }
      if (change.file) {
        unwearMaterialFile(object)
        // Another file keeps the geometry until it is read; none gives the mesh's own back.
        if (to.materialFile) wearActorFile(engine, object, to, assets, building)
        else {
          entry.filePlacement = null
          fit(entry)
          if (!change.material && entry.own) dress(object, { material: entry.own })
        }
      }
    }
    applyValues(object, to, entry.own)
  }

  const sync = (level: Level) => {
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
        }
        entry.object.name = actor.name
        entry.object.visible = actor.visible
      }
      const parent = (actor.parentId && entries.get(actor.parentId)?.object) || root
      // A held actor may ride the editor's pivot for the length of a drag: left where it is.
      if (entry.object.parent !== parent && !held.has(actor.id)) parent.add(entry.object)
      if (actor.parentId && moved.has(actor.parentId)) moved.add(actor.id)
      // Hung by now, its parents before it. Only a mesh reading the world looks at where it stands:
      // a gizmo step costs the others nothing, and a body a game moved keeps its pattern on it.
      if (entry.onWorld && !entry.building && (born || moved.has(actor.id))) fit(entry, !born)
    }
    // Once every object is hung: a child of an actor gone is taken out with it.
    letGo()
  }

  return {
    sync,
    objectOf: (id: string) => entries.get(id)?.object ?? null,
    actorOf: (id: string) => entries.get(id)?.actor ?? null,
    entries: () => entries.values(),
    hold(id: string, holding: boolean) {
      if (holding) held.add(id)
      else held.delete(id)
    },
    /** The document caught up with a gesture: its numbers are the object's now. */
    settled(id: string) {
      const entry = entries.get(id)
      if (entry) entry.transform = JSON.stringify(entry.actor.transform)
    },
    clear() {
      for (const id of [...entries.keys()]) remove(id)
      letGo()
    },
    /** Settles once every model asked for so far has loaded, or failed (which the log reports). */
    async idle() {
      while (loading.size) await Promise.allSettled([...loading])
    },
  }
}
