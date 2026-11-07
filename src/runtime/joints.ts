import type { Joint, JointLimits, JointOptions, Object3D, SixDofAxis, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { SIX_DOF_AXES, type ActorOf, type Vec3 } from '@/model/level'
import { DEG } from '@shared/vec3'
import { isMesh } from './actors'

/**
 * The Physics constraint actors as the engine's joints (`joint.*`), made when the game starts,
 * once the bodies are: the joint stands where the actor stands, its axis the actor's own up.
 * Angles are degrees in the scene and radians in the engine.
 */

/** The joints whose limits and motor are turns: the others' are metres. */
const TURNS = new Set(['hinge', 'swingTwist', 'cone'])

const isSixDofAxis = (name: string): name is SixDofAxis => SIX_DOF_AXES.some(axis => axis === name)

/** The engine's options for a constraint standing at `anchor`, its axis `axis` (world). */
export function jointOptionsOf(
  actor: ActorOf<'constraint'>,
  anchor: Vec3,
  axis: Vec3,
): JointOptions {
  const turn = TURNS.has(actor.joint)
  const unit = turn ? DEG : 1
  const options: JointOptions = { anchor, axis }
  const limits: JointLimits = {}
  if (actor.limitMin !== undefined) limits.min = actor.limitMin * unit
  if (actor.limitMax !== undefined) limits.max = actor.limitMax * unit
  if (actor.swing !== undefined) {
    // A cone's half angle is its `max`; a swing-twist's is `swing`, its min and max the twist.
    if (actor.joint === 'cone') limits.max = actor.swing * DEG
    else limits.swing = actor.swing * DEG
  }
  if (Object.keys(limits).length) options.limits = limits
  if (actor.joint === 'sixDof' && actor.axes) {
    const free = Object.entries(actor.axes).flatMap(([name, mode]) =>
      mode === 'free' && isSixDofAxis(name) ? [name] : [],
    )
    options.axes = Object.fromEntries(free.map(name => [name, 'free']))
  }
  if (actor.springFrequency !== undefined)
    options.spring = {
      frequency: actor.springFrequency,
      ...(actor.springDamping !== undefined ? { damping: actor.springDamping } : {}),
    }
  if (actor.motor && actor.motor !== 'none')
    options.motor = {
      mode: actor.motor,
      target: (actor.motorTarget ?? 0) * unit,
      ...(actor.motorMaxForce !== undefined ? { maxForce: actor.motorMaxForce } : {}),
    }
  if (actor.breakForce !== undefined) options.breakForce = actor.breakForce
  if (actor.breakTorque !== undefined) options.breakTorque = actor.breakTorque
  return options
}

/** A body the simulation holds: a mesh actor's object with physics set. */
const bodyOf = (object: Object3D | null) =>
  object && isMesh(object) && object.physics ? object : null

/** Makes and adds every constraint's joint; one that names no body, or a bad one, is reported. */
export function makeJoints(
  engine: Engine,
  world: World,
  constraints: readonly ActorOf<'constraint'>[],
  objectOf: (id: string) => Object3D | null,
  warn: (text: string) => void,
): Joint[] {
  const made: Joint[] = []
  const at = engine.math.vector3()
  const up = engine.math.vector3()
  const turn = engine.math.quaternion()
  for (const actor of constraints) {
    const marker = objectOf(actor.id)
    const a = bodyOf(objectOf(actor.actorA))
    const b = actor.actorB ? bodyOf(objectOf(actor.actorB)) : null
    if (!marker || !a || (actor.actorB && !b)) {
      warn(`${actor.name}: a constraint holds two bodies with physics, or one and the world`)
      continue
    }
    marker.updateWorldMatrix(true, false)
    marker.getWorldPosition(at)
    up.set(0, 1, 0).applyQuaternion(marker.getWorldQuaternion(turn))
    try {
      const joint = engine.joint[actor.joint](
        a,
        b,
        jointOptionsOf(actor, [at.x, at.y, at.z], [up.x, up.y, up.z]),
      )
      world.physics.add(joint)
      made.push(joint)
    } catch (error) {
      warn(`${actor.name}: the engine refused its joint (${String(error)})`)
    }
  }
  return made
}
