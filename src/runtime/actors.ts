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
  alive: boolean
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

/**
 * A script's handle over `core`. Once the actor is destroyed its reads still answer where it fell,
 * and its writes reach nothing: its node and its material are the run's to let go — a spawn's own
 * material is freed once its frame is drawn.
 */
export function createActorHandle(
  core: ActorCore,
  world: ActorWorld,
  props: Record<string, PropValue>,
): ActorHandle {
  const { object } = core
  const scratch = world.engine.math.vector3()
  const warned = new Set<string>()

  const position = (): Vec3 => {
    object.updateWorldMatrix(true, false)
    const p = object.getWorldPosition(scratch)
    return [p.x, p.y, p.z]
  }
  const place = (x: number, y: number, z: number) => {
    if (!core.alive) return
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
  /** The body a physics call needs, or a warning (once) that the actor has none; none once it is
   *  destroyed. */
  const body = (call: string) => {
    if (!core.alive) return null
    const found = bodyOf(object)
    if (!found && !warned.has(call)) {
      warned.add(call)
      world.warn(`${core.name}.${call}(): the actor has no physics (set Physics to dynamic)`)
    }
    return found
  }

  return {
    id: core.id,
    name: core.name,
    tags: core.tags,
    props,
    object,
    get alive() {
      return core.alive
    },
    get visible() {
      return object.visible
    },
    set visible(value: boolean) {
      if (core.alive) object.visible = Boolean(value)
    },
    getPosition: position,
    setPosition: place,
    move(x, y, z) {
      const [px, py, pz] = position()
      place(px + x, py + y, pz + z)
    },
    getRotation: () => [object.rotation.x / DEG, object.rotation.y / DEG, object.rotation.z / DEG],
    setRotation(x, y, z) {
      if (core.alive) object.rotation.set(x * DEG, y * DEG, z * DEG)
    },
    rotate(x, y, z) {
      if (!core.alive) return
      const r = object.rotation
      r.set(r.x + x * DEG, r.y + y * DEG, r.z + z * DEG)
    },
    getScale: () => [object.scale.x, object.scale.y, object.scale.z],
    setScale(x, y, z) {
      if (core.alive) object.scale.set(x, y, z)
    },
    lookAt(x, y, z) {
      if (!core.alive) return
      // The engine turns a plain node's +Z toward the point; the API promises -Z, as a viewer looks.
      const [px, py, pz] = position()
      object.lookAt(2 * px - x, 2 * py - y, 2 * pz - z)
    },
    setColor(hex) {
      if (!core.alive) return
      for (const material of materialsOf(object)) material.color.set(hex)
    },
    get material() {
      const worn = wornMaterial(object)
      return worn ? materialHandle(worn, text => world.warn(`${core.name}.${text}`)) : null
    },
    distanceTo(other) {
      const here = position()
      if (!other || isPlayer(other)) return world.playerDistance(here)
      const [x, y, z] = other.getPosition()
      return Math.hypot(here[0] - x, here[1] - y, here[2] - z)
    },
    impulse(x, y, z) {
      // Given before the body is simulated, the engine applies it as the body is made.
      body('impulse')?.applyImpulse(x, y, z)
    },
    getVelocity() {
      const v = bodyOf(object)?.velocity
      return v ? [v.x, v.y, v.z] : [0, 0, 0]
    },
    setVelocity(x, y, z) {
      // Written before the body is simulated, the engine launches it with it.
      body('setVelocity')?.velocity.set(x, y, z)
    },
    hasTag: tag => core.tags.includes(tag),
    destroy: () => world.destroy(core),
    walk: (x, z) => world.intents.walk(core.id, x, z),
    jump: () => world.intents.jump(core.id),
    drive: (throttle, steer, handBrake = false) =>
      world.intents.drive(core.id, throttle, steer, Boolean(handBrake)),
    fly: (pitch, roll, yaw, throttle) => world.intents.fly(core.id, pitch, roll, yaw, throttle),
    get anim() {
      return world.animation(core.id) ?? stillAnim(() => once('anim', 'the actor is not a model'))
    },
    get ragdoll() {
      return world.ragdoll(core.id)
    },
  }
}

/** `self.anim` on an actor that plays no clip: it reads as idle and says so once when driven. */
function stillAnim(warn: () => void): AnimHandle {
  return {
    state: '',
    time: 0,
    playing: false,
    clips: [],
    speed: 1,
    play: warn,
    crossfade: warn,
    stop: warn,
    pause: warn,
    resume: warn,
    seek: warn,
    set: warn,
  }
}
