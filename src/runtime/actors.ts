import type { ActorHandle, AnimHandle, PlayerHandle, PropValue, Vec3 } from '@game'
import type { Light, LoadedModel, Material, Mesh, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import type { Actor, Component } from '@/model/level'
import { DEG } from '@shared/vec3'
import type { Intents } from './intents'
import type { AnimControl } from './animation/modelAnimator'
import type { RagdollControl } from './ragdolls'
import { wornMaterial } from './materialFiles'
import { materialHandle } from './materialHandle'

/**
 * An actor as the game runs it: its engine object and what the runtime keeps beside it. Scripts
 * hold `ActorHandle`s over it, one per script (each with its own props). Positions are world
 * positions, angles the actor's own Euler angles in degrees, as in the Details panel.
 */
export type ActorCore = {
  readonly id: string
  readonly name: string
  readonly tags: readonly string[]
  readonly actor: Actor
  readonly object: Object3D
  /** Its own position when the game began: an oscillator swings around it. */
  readonly start: Vec3
  /** False once destroyed: read off `fallen`, never set apart from it (`actorCore`). */
  readonly alive: boolean
  /** What its handles answer once it is destroyed, read as it fell (`fall`). */
  fallen?: Fallen
}

/** The core of `actor` standing as `object`, from where it stands now: alive until it falls. */
export function actorCore(actor: Actor, object: Object3D): ActorCore {
  const core: ActorCore = {
    id: actor.id,
    name: actor.name,
    tags: actor.tags,
    actor,
    object,
    start: [object.position.x, object.position.y, object.position.z],
    get alive() {
      return core.fallen === undefined
    },
  }
  return core
}

/** What `self.anim` reads, without what drives it. */
type AnimReading = Pick<AnimHandle, 'state' | 'time' | 'playing' | 'clips' | 'speed'>

/** What a destroyed actor's handles still read: where it fell, as it stood then. */
type Fallen = {
  /** Its node while the frame it fell in lasts — a contact heard earlier in it may name it, a
   *  script read it —, null once that frame ends (`bury` in `session.ts`). */
  object: Object3D | null
  readonly position: Vec3
  readonly rotation: Vec3
  readonly scale: Vec3
  readonly velocity: Vec3
  readonly visible: boolean
  readonly anim: AnimReading
}

/** What a handle needs from the game around it. */
export type ActorWorld = {
  engine: Engine
  /** Metres from a world point to the player's body (or to the camera when there is none). */
  playerDistance(point: Vec3): number
  destroy(core: ActorCore): void
  warn(text: string): void
  /** What scripts ask of the played body this frame (`walk`, `jump`, `drive`, `fly`). */
  intents: Intents
  /** What `self.anim` drives on a model actor; null for any other kind. */
  animation(id: string): AnimControl | null
  /** What `self.ragdoll` drives on a model actor with its ragdoll on; null otherwise. */
  ragdoll(id: string): RagdollControl | null
  /**
   * Gives a mesh a material of its own for the run, whose `field` a script writes: the material
   * file it wears is shared by every mesh wearing it (`ownedMaterials`).
   */
  ownMaterial(object: Object3D, field: string): void
}

export const isMesh = (object: Object3D): object is Mesh =>
  'isMesh' in object && object.isMesh === true

/** Every material of a mesh, whether it has one or a list; none for any other node. */
export const materialsOf = (object: Object3D): readonly Material[] => {
  if (!isMesh(object)) return []
  return Array.isArray(object.material) ? object.material : [object.material]
}

/** The material a mesh was built in: its own, before a material file covers it. */
export function ownOf(object: Object3D): Material | null {
  if (!isMesh(object)) return null
  const material = object.material
  return Array.isArray(material) ? null : material
}

export const isLight = (object: Object3D): object is Light =>
  'isLight' in object && object.isLight === true

/** The engine light a light actor's node is (`buildBody`); null for any other node. */
export const lightOf = (object: Object3D): Light | null => (isLight(object) ? object : null)

/** The nearest node from `node` upward (itself included) that passes `test`, none if none does:
 *  a destroyed node refuses to be read, which ends the walk. */
export function firstUp(node: Object3D, test: (up: Object3D) => boolean): Object3D | null {
  try {
    for (let up: Object3D | null = node; up; up = up.parent) if (test(up)) return up
  } catch {
    // Destroyed: nothing above it counts.
  }
  return null
}

/** Whether `node` is `root`, or hangs anywhere under it (a destroyed or detached one does not). */
export const isUnder = (node: Object3D, root: Object3D): boolean =>
  firstUp(node, up => up === root) !== null

/** A compiled model's placement, told apart from the groups that hold it. */
export const isLoadedModel = (object: Object3D): object is LoadedModel =>
  'isLoadedModel' in object && object.isLoadedModel === true

/** The compiled model `scene.load` hung under an actor's group, once it has. */
export const modelIn = (group: Object3D): LoadedModel | null =>
  group.children.find(isLoadedModel) ?? null

export const bodyOf = (object: Object3D) => (isMesh(object) ? object.physics : null)

export const componentsOf = (
  core: Pick<ActorCore, 'actor'>,
  type: Component['type'],
): Component[] =>
  core.actor.components.filter(component => component.type === type && component.enabled)

const isPlayer = (other: ActorHandle | PlayerHandle): other is PlayerHandle => 'respawn' in other

/** Where `object` stands in the world, its parents' last moves read. */
function worldPositionOf(
  object: Object3D,
  into?: Parameters<Object3D['getWorldPosition']>[0],
): Vec3 {
  object.updateWorldMatrix(true, false)
  const p = object.getWorldPosition(into)
  return [p.x, p.y, p.z]
}

const anglesOf = (object: Object3D): Vec3 => [
  object.rotation.x / DEG,
  object.rotation.y / DEG,
  object.rotation.z / DEG,
]

const scaleOf = (object: Object3D): Vec3 => [object.scale.x, object.scale.y, object.scale.z]

const velocityOf = (object: Object3D): Vec3 => {
  const v = bodyOf(object)?.velocity
  return v ? [v.x, v.y, v.z] : [0, 0, 0]
}

/** Metres from `here` to another actor, or to the player when none or the player is named. */
function distanceFrom(
  here: Vec3,
  other: ActorHandle | PlayerHandle | undefined,
  world: ActorWorld,
) {
  if (!other || isPlayer(other)) return world.playerDistance(here)
  const [x, y, z] = other.getPosition()
  return Math.hypot(here[0] - x, here[1] - y, here[2] - z)
}

const IDLE: AnimReading = { state: '', time: 0, playing: false, clips: [], speed: 1 }

/**
 * The actor is destroyed: what its handles answer from now on (`createActorHandle`) is read at
 * once, while its node stands — its node may go once its frame ends.
 */
export function fall(core: ActorCore, world: Pick<ActorWorld, 'animation'>): void {
  if (!core.alive) return
  const { object } = core
  const anim = world.animation(core.id)
  core.fallen = {
    object,
    position: worldPositionOf(object),
    rotation: anglesOf(object),
    scale: scaleOf(object),
    velocity: velocityOf(object),
    visible: object.visible,
    anim: anim
      ? {
          state: anim.state,
          time: anim.time,
          playing: anim.playing,
          clips: [...anim.clips],
          speed: anim.speed,
        }
      : IDLE,
  }
}

/** The members a handle answers as its actor stands or fell; the others never change. */
type Changing = Omit<ActorHandle, 'id' | 'name' | 'tags' | 'props' | 'hasTag'>

/**
 * A script's handle over `core`. Each member that changes as it falls asks whether it fell, at
 * every call and read — one taken off the handle too (`const move = enemy.move`): standing, it
 * reaches its node, its body, its clips and the pawn's intents; fallen (`fall`), none of them any
 * more, its reads answer what `fall` read, and nothing written to it lands. A script's own fields
 * on the handle stay its own. Its members are made once, each a fixed call through `now()`: a
 * script calls them every frame, and none allocates.
 */
export function createActorHandle(
  core: ActorCore,
  world: ActorWorld,
  props: Record<string, PropValue>,
): ActorHandle {
  const standing = standingHandle(core, world)
  let fallen: Changing | null = null
  /** What answers now: the standing actor, or what `fall` read, made at the first ask after it. */
  const now = (): Changing => {
    const last = core.fallen
    return last ? (fallen ??= fallenHandle(last, world)) : standing
  }
  return {
    id: core.id,
    name: core.name,
    tags: core.tags,
    props,
    hasTag: tag => core.tags.includes(tag),
    get object() {
      return now().object
    },
    get alive() {
      return core.alive
    },
    get visible() {
      return now().visible
    },
    set visible(value: boolean) {
      if (!core.fallen) standing.visible = value
    },
    getPosition: () => now().getPosition(),
    setPosition: (x, y, z) => now().setPosition(x, y, z),
    move: (x, y, z) => now().move(x, y, z),
    getRotation: () => now().getRotation(),
    setRotation: (x, y, z) => now().setRotation(x, y, z),
    rotate: (x, y, z) => now().rotate(x, y, z),
    getScale: () => now().getScale(),
    setScale: (x, y, z) => now().setScale(x, y, z),
    lookAt: (x, y, z) => now().lookAt(x, y, z),
    setColor: hex => now().setColor(hex),
    get material() {
      return now().material
    },
    distanceTo: other => now().distanceTo(other),
    impulse: (x, y, z) => now().impulse(x, y, z),
    getVelocity: () => now().getVelocity(),
    setVelocity: (x, y, z) => now().setVelocity(x, y, z),
    destroy: () => now().destroy(),
    walk: (x, z) => now().walk(x, z),
    jump: () => now().jump(),
    drive: (throttle, steer, handBrake) => now().drive(throttle, steer, handBrake),
    fly: (pitch, roll, yaw, throttle) => now().fly(pitch, roll, yaw, throttle),
    get anim() {
      return now().anim
    },
    get ragdoll() {
      return now().ragdoll
    },
  }
}

/** A standing actor's handle, over its node. */
function standingHandle(core: ActorCore, world: ActorWorld): Changing {
  const { object } = core
  const scratch = world.engine.math.vector3()
  const warned = new Set<string>()

  const position = (): Vec3 => worldPositionOf(object, scratch)
  const place = (x: number, y: number, z: number) => {
    scratch.set(x, y, z)
    const parent = object.parent
    if (parent) {
      parent.updateWorldMatrix(true, false)
      parent.worldToLocal(scratch)
    }
    object.position.copy(scratch)
  }
  const once = (call: string, why: string) => {
    if (warned.has(call)) return
    warned.add(call)
    world.warn(`${core.name}.${call}: ${why}`)
  }
  /** The body a physics call needs, or a warning (once) that the actor has none. */
  const body = (call: string) => {
    const found = bodyOf(object)
    if (!found && !warned.has(call)) {
      warned.add(call)
      world.warn(`${core.name}.${call}(): the actor has no physics (set Physics to dynamic)`)
    }
    return found
  }

  return {
    object,
    get alive() {
      return core.alive
    },
    get visible() {
      return object.visible
    },
    set visible(value: boolean) {
      object.visible = Boolean(value)
    },
    getPosition: position,
    setPosition: place,
    move(x, y, z) {
      const [px, py, pz] = position()
      place(px + x, py + y, pz + z)
    },
    getRotation: () => anglesOf(object),
    setRotation: (x, y, z) => void object.rotation.set(x * DEG, y * DEG, z * DEG),
    rotate(x, y, z) {
      const r = object.rotation
      r.set(r.x + x * DEG, r.y + y * DEG, r.z + z * DEG)
    },
    getScale: () => scaleOf(object),
    setScale: (x, y, z) => void object.scale.set(x, y, z),
    lookAt(x, y, z) {
      // The engine turns a plain node's +Z toward the point; the API promises -Z, as a viewer looks.
      const [px, py, pz] = position()
      object.lookAt(2 * px - x, 2 * py - y, 2 * pz - z)
    },
    setColor(hex) {
      // Its own first: the other wearers of its material file keep theirs.
      world.ownMaterial(object, 'color')
      for (const material of materialsOf(object)) material.color.set(hex)
    },
    get material() {
      const worn = wornMaterial(object)
      return worn ? materialHandle(worn, text => world.warn(`${core.name}.${text}`)) : null
    },
    distanceTo: other => distanceFrom(position(), other, world),
    impulse(x, y, z) {
      // Given before the body is simulated, the engine applies it as the body is made.
      body('impulse')?.applyImpulse(x, y, z)
    },
    getVelocity: () => velocityOf(object),
    setVelocity(x, y, z) {
      // Written before the body is simulated, the engine launches it with it.
      body('setVelocity')?.velocity.set(x, y, z)
    },
    destroy: () => world.destroy(core),
    walk: (x, z) => world.intents.walk(core.id, x, z),
    jump: () => world.intents.jump(core.id),
    drive: (throttle, steer, handBrake = false) =>
      world.intents.drive(core.id, throttle, steer, Boolean(handBrake)),
    fly: (pitch, roll, yaw, throttle) => world.intents.fly(core.id, pitch, roll, yaw, throttle),
    get anim() {
      return (
        world.animation(core.id) ?? stillAnim(IDLE, () => once('anim', 'the actor is not a model'))
      )
    },
    get ragdoll() {
      return world.ragdoll(core.id)
    },
  }
}

/**
 * A script's handle over `actor`, never built — asked for once its run ended —: fallen from the
 * start, where its transform puts it, with no node, and nothing written to it lands.
 */
export function unbornHandle(actor: Actor, world: ActorWorld): ActorHandle {
  const { position, rotation, scale } = actor.transform
  const last: Fallen = {
    object: null,
    position,
    rotation,
    scale,
    velocity: [0, 0, 0],
    visible: actor.visible,
    anim: IDLE,
  }
  return {
    id: actor.id,
    name: actor.name,
    tags: actor.tags,
    props: {},
    hasTag: tag => actor.tags.includes(tag),
    ...fallenHandle(last, world),
  }
}

/** Does nothing: what a fallen or closed thing is told to do. */
export const nothing = (): void => {}

/** A destroyed actor's handle: its reads answer `last`, what it is told does nothing. */
function fallenHandle(last: Fallen, world: ActorWorld): Changing {
  const copy = ([x, y, z]: Vec3): Vec3 => [x, y, z]
  return {
    get object() {
      return last.object
    },
    alive: false,
    visible: last.visible,
    getPosition: () => copy(last.position),
    setPosition: nothing,
    move: nothing,
    getRotation: () => copy(last.rotation),
    setRotation: nothing,
    rotate: nothing,
    getScale: () => copy(last.scale),
    setScale: nothing,
    lookAt: nothing,
    setColor: nothing,
    material: null,
    distanceTo: other => distanceFrom(last.position, other, world),
    impulse: nothing,
    getVelocity: () => copy(last.velocity),
    setVelocity: nothing,
    destroy: nothing,
    walk: nothing,
    jump: nothing,
    drive: nothing,
    fly: nothing,
    get anim() {
      return stillAnim(last.anim, nothing)
    },
    ragdoll: null,
  }
}

/** `self.anim` on an actor that plays no clip, reading `reading`: driving it does `act`. */
function stillAnim(reading: AnimReading, act: () => void): AnimHandle {
  return {
    ...reading,
    clips: [...reading.clips],
    play: act,
    crossfade: act,
    stop: act,
    pause: act,
    resume: act,
    seek: act,
    set: act,
  }
}
