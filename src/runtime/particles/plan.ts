import { linearRgbOf } from '@shared/domain/color'
import { createRandom } from '@shared/random'
import { DEG } from '@shared/vec3'
import type { Vec3 } from '@/model/level'
import type { CurvePoint } from '@/model/curve'
import type {
  LoopBehavior,
  ModuleOf,
  ParticleEmitter,
  ParticleModuleType,
  ParticleSystem,
  ParticleValue,
} from '@/model/particleSystem'

/**
 * A particle system read into what the engine is handed: per emitter, the pool's fixed spec and
 * what spawns with it, every linked input resolved from the user parameters. Pure, so the editor,
 * the play mode and an exported game read one system the same way (`effectInstance.ts` plays it).
 */

/** User parameter values by name, over the system's defaults: an actor's, then a script's. */
export type ParameterValues = Readonly<Record<string, ParticleValue>>

export type EmitterPlan = {
  id: string
  name: string
  /** Null: a fresh seed for each instance (the emitter is not deterministic). */
  seed: number | null
  loop: { behavior: LoopBehavior; count: number; duration: number; delay: number }
  /** Particles a second, before the curve over the loop. */
  rate: number
  curve: readonly CurvePoint[] | null
  bursts: readonly { time: number; count: number }[]
  lifetime: [number, number]
  speed: [number, number]
  /** The cone's axis in the actor's frame, and its half angle in radians. */
  direction: Vec3
  spread: number
  /** Where the emitter is born, in the actor's frame: its origin alone without a shape. */
  points: readonly Vec3[]
  acceleration: Vec3
  blend: 'additive' | 'premultiplied'
  /** Linear colour times the intensity, and the opacity. */
  color: [number, number, number, number]
  /** What the colour and opacity are multiplied by at death (`ParticlePoolSpec.fade`). */
  fade: [number, number, number, number]
  size: number
  softness: number
  pass: 'afterDepthOfField' | 'beforeDepthOfField' | 'afterMotionBlur'
  /** Particles all its pools hold together. */
  capacity: number
  /** Seconds the longest-lived particle lives. */
  maxLifetime: number
}

/** The shortest loop played: a loop of nothing would spin the step forever. */
const MIN_LOOP = 0.01
const MIN_LIFETIME = 0.001
const MIN_SIZE = 0.0005
/** What an automatic capacity adds over the particles the emitter can hold alive at once. */
const HEADROOM = 1.15
const MIN_CAPACITY = 16
const MAX_CAPACITY = 1_000_000

const isVec3 = (value: unknown): value is Vec3 =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
const isColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)

/** A module input as it plays: its user parameter's value when linked to one, else its own. */
function reader(system: ParticleSystem, values: ParameterValues) {
  const linked = (module: { links?: Record<string, string> }, input: string): unknown => {
    const name = module.links?.[input]
    if (!name) return undefined
    const parameter = system.parameters.find(one => one.name === name)
    if (!parameter) return undefined
    const value = values[name]
    const fits =
      parameter.type === 'float'
        ? typeof value === 'number' && Number.isFinite(value)
        : parameter.type === 'vector'
          ? isVec3(value)
          : isColor(value)
    return fits ? value : parameter.value
  }
  return {
    float(module: { links?: Record<string, string> }, input: string, own: number): number {
      const value = linked(module, input)
      return typeof value === 'number' ? value : own
    },
    vector(module: { links?: Record<string, string> }, input: string, own: Vec3): Vec3 {
      const value = linked(module, input)
      return isVec3(value) ? value : own
    },
    color(module: { links?: Record<string, string> }, input: string, own: string): string {
      const value = linked(module, input)
      return isColor(value) ? value : own
    },
  }
}

/** The places Shape Location spreads an emitter over, drawn from its seed. */
export function shapePoints(module: ModuleOf<'shapeLocation'>, seed: number): Vec3[] {
  // One seed, the same points every time.
  const random = createRandom(seed * 7919 + 17).next
  return Array.from({ length: module.points }, (): Vec3 => {
    if (module.shape === 'box') {
      const [x, y, z] = module.boxSize
      return [(random() - 0.5) * x, (random() - 0.5) * y, (random() - 0.5) * z]
    }
    // Uniform in the ball's volume: the radius grows as the cube root of the share.
    const radius = module.sphereRadius * Math.cbrt(random())
    const cos = 1 - 2 * random()
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos))
    const turn = 2 * Math.PI * random()
    return [radius * sin * Math.cos(turn), radius * cos, radius * sin * Math.sin(turn)]
  })
}

function modulesOf<T extends ParticleModuleType>(emitter: ParticleEmitter, type: T): ModuleOf<T>[] {
  return emitter.modules.filter(
    (module): module is ModuleOf<T> => module.enabled && module.type === type,
  )
}

/**
 * Particles the emitter can hold alive at once, with room to spare: its highest rate over a
 * lifetime, and its bursts as many times as a lifetime spans loops.
 */
export function autoCapacity(plan: Omit<EmitterPlan, 'capacity'>): number {
  const peak = plan.curve ? Math.max(1, ...plan.curve.map(point => point.value)) : 1
  const loops = Math.max(1, Math.ceil(plan.maxLifetime / (plan.loop.duration + plan.loop.delay)))
  const bursts = plan.bursts.reduce((sum, burst) => sum + burst.count, 0) * loops
  const alive = plan.rate * peak * plan.maxLifetime + bursts
  return Math.min(MAX_CAPACITY, Math.max(MIN_CAPACITY, Math.ceil(alive * HEADROOM)))
}

function planEmitter(
  system: ParticleSystem,
  emitter: ParticleEmitter,
  values: ParameterValues,
): EmitterPlan {
  const read = reader(system, values)
  const state = modulesOf(emitter, 'emitterState')[0]
  const init = modulesOf(emitter, 'initializeParticle')[0]
  const cone = modulesOf(emitter, 'addVelocityInCone')[0]
  const shape = modulesOf(emitter, 'shapeLocation')[0]
  const fade = modulesOf(emitter, 'colorOverLife')[0]
  const sprite = modulesOf(emitter, 'spriteRenderer')[0]
  const rate = modulesOf(emitter, 'spawnRate')[0]

  const lifetimeMin = init ? read.float(init, 'lifetimeMin', init.lifetimeMin) : 1
  const lifetimeMax = init ? read.float(init, 'lifetimeMax', init.lifetimeMax) : 1
  const lifetime: [number, number] = [
    Math.max(MIN_LIFETIME, lifetimeMin),
    Math.max(MIN_LIFETIME, lifetimeMax),
  ]
  const start = linearRgbOf(init ? read.color(init, 'color', init.color) : '#ffffff')
  const intensity = Math.max(0, init ? read.float(init, 'intensity', init.intensity) : 1)
  const opacity = clampShare(init ? read.float(init, 'opacity', init.opacity) : 1)
  const end = fade ? linearRgbOf(read.color(fade, 'endColor', fade.endColor)) : start
  const endOpacity = fade ? clampShare(read.float(fade, 'endOpacity', fade.endOpacity)) : opacity
  const ratio = (to: number, from: number) => (from > 0 ? to / from : 0)

  const axis: Vec3 = cone ? read.vector(cone, 'direction', cone.direction) : [0, 1, 0]
  const length = Math.hypot(...axis)
  const direction: Vec3 =
    length > 1e-9 ? [axis[0] / length, axis[1] / length, axis[2] / length] : [0, 1, 0]
  const acceleration: Vec3 = [0, 0, 0]
  for (const force of modulesOf(emitter, 'gravityForce'))
    addInto(acceleration, read.vector(force, 'gravity', force.gravity))
  for (const force of modulesOf(emitter, 'accelerationForce'))
    addInto(acceleration, read.vector(force, 'acceleration', force.acceleration))

  const size = Math.max(MIN_SIZE, init ? read.float(init, 'size', init.size) : 0.1)
  const plan: Omit<EmitterPlan, 'capacity'> = {
    id: emitter.id,
    name: emitter.name,
    seed: emitter.determinism ? emitter.seed : null,
    loop: {
      behavior: state?.loop ?? 'infinite',
      count: state?.loopCount ?? 1,
      duration: Math.max(MIN_LOOP, state?.loopDuration ?? 2),
      delay: Math.max(0, state?.loopDelay ?? 0),
    },
    rate: rate ? Math.max(0, read.float(rate, 'rate', rate.rate)) : 0,
    curve: rate?.curve && rate.curve.length > 0 ? rate.curve : null,
    bursts: modulesOf(emitter, 'spawnBurst').map(burst => ({
      time: burst.time,
      count: Math.max(0, Math.round(read.float(burst, 'count', burst.count))),
    })),
    lifetime,
    speed: cone
      ? [read.float(cone, 'speedMin', cone.speedMin), read.float(cone, 'speedMax', cone.speedMax)]
      : [0, 0],
    direction,
    spread: cone ? Math.min(180, Math.max(0, read.float(cone, 'angle', cone.angle))) * DEG : 0,
    points: shape ? shapePoints(shape, emitter.seed) : [[0, 0, 0]],
    acceleration,
    blend: sprite?.blend ?? 'additive',
    color: [start[0] * intensity, start[1] * intensity, start[2] * intensity, opacity],
    fade: [
      ratio(end[0], start[0]),
      ratio(end[1], start[1]),
      ratio(end[2], start[2]),
      ratio(endOpacity, opacity),
    ],
    size,
    softness: Math.max(MIN_SIZE, sprite?.softness ?? size),
    pass: sprite?.pass ?? 'afterDepthOfField',
    maxLifetime: Math.max(lifetime[0], lifetime[1]),
  }
  return { ...plan, capacity: emitter.capacity ?? autoCapacity(plan) }
}

const clampShare = (value: number) => Math.min(1, Math.max(0, value))

function addInto(sum: Vec3, add: Vec3) {
  sum[0] += add[0]
  sum[1] += add[1]
  sum[2] += add[2]
}

/** Every enabled emitter of the system, planned with these parameter values. */
export function planSystem(system: ParticleSystem, values: ParameterValues = {}): EmitterPlan[] {
  return system.emitters
    .filter(emitter => emitter.enabled)
    .map(emitter => planEmitter(system, emitter, values))
}

/**
 * What a viewer looks at: what covers the most of the image, not what counts the most. A thousand
 * sparks are a detail of the fireball they fly out of.
 */
function subjectOf(plans: readonly EmitterPlan[]): EmitterPlan | undefined {
  const covered = (plan: EmitterPlan) =>
    (plan.rate * plan.maxLifetime + plan.bursts.reduce((sum, burst) => sum + burst.count, 0)) *
    plan.size ** 2
  return [...plans].sort((a, b) => covered(b) - covered(a))[0]
}

/**
 * When an effect is best seen, in seconds. An effect whose subject keeps spawning: once that has
 * filled out, a whole life, but no later than `longest`, which a cloud of ten seconds would pass.
 * One whose subject bursts: just after its biggest burst, since a muzzle flash is over long before
 * a loop fills, and a late burst has not happened yet. Counted from the end of its loop's delay.
 */
export function momentOf(plans: readonly EmitterPlan[], longest: number): number {
  const subject = subjectOf(plans)
  if (!subject) return longest
  const start = subject.loop.delay
  if (subject.rate > 0) return start + Math.min(longest, subject.maxLifetime)
  const biggest = subject.bursts.reduce<EmitterPlan['bursts'][number] | null>(
    (best, burst) => (best && best.count >= burst.count ? best : burst),
    null,
  )
  const life = (subject.lifetime[0] + subject.lifetime[1]) / 2
  return start + (biggest ? biggest.time + life * 0.35 : longest)
}

/**
 * What a preview frames, its subject: its usual reach (shape, mean speed over a mean life, its pull)
 * and the height its particles drift to.
 */
export function framingOf(plans: readonly EmitterPlan[]): { reach: number; rise: number } {
  const subject = subjectOf(plans)
  if (!subject) return { reach: 1, rise: 0 }
  const life = (subject.lifetime[0] + subject.lifetime[1]) / 2
  const speed = (Math.abs(subject.speed[0]) + Math.abs(subject.speed[1])) / 2
  const shape = Math.max(...subject.points.map(point => Math.hypot(...point)))
  // Where a particle of mean speed and life ends along the axis, and how far the cone opens it.
  const end = subject.direction.map(
    (axis, at) => axis * speed * life + 0.5 * (subject.acceleration[at] ?? 0) * life * life,
  )
  const open = speed * life * Math.sin(Math.min(subject.spread, Math.PI / 2))
  // The larger of its shape and its flight: a wide rain is framed by its box, a jet by its reach.
  const reach = Math.max(shape, Math.hypot(...end), open) + subject.size
  // The mean place over a life: half the flight along the cone, a quarter of the pull's.
  const rise =
    subject.direction[1] * speed * life * 0.5 + subject.acceleration[1] * life * life * 0.25
  return { reach: Math.max(0.5, reach), rise }
}
