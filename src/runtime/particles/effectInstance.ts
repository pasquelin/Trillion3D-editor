import type {
  ParticleEmitterSpec,
  ParticleEmitterUpdate,
  ParticleHandle,
  ParticleShape,
  ParticleSpawn,
} from 'trillion3d'
import type { ParticleSystem, ParticleValue } from '@/model/particleSystem'
import { curveAt } from '@/model/curve'
import { cross, decompose, dot, type Quat, type Vec } from '@/runtime/animation/quat'
import { messageOf } from '@shared/guards'
import { PARTICLE_MESHES } from './meshes'
import { planSystem, type EmitterPlan, type EmitterShape, type ParameterValues } from './plan'

/** A number from an emitter's id, mixed into its seed. */
const numberOf = (id: string): number =>
  [...id].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) >>> 0, 0)

/** Where pools are made: the world's `particles`. */
export type ParticleSink = { add(spec: ParticleEmitterSpec): ParticleHandle }

/** Where the effect stands: a world matrix (column-major 4 × 4) and whether it is shown. */
export type EffectAnchor = {
  matrix(): ArrayLike<number> | null
  visible(): boolean
}

/** The longest frame a viewer gives an effect, seconds (exported for it): the engine's pools'
 *  frame, so a stall of the viewer's frames flings no burst. A game caps its own step. */
export const VIEWER_STEP = 1 / 15
/** Seconds the pools outlive their longest particle once nothing spawns any more. */
const RETIRE_MARGIN = 0.1
/** Before the first instant of a loop, so a burst at 0 fires on the step that reaches it. */
const BEFORE_START = 1e-9
/** A mean scale below which the actor is a point: nothing it spawns would be seen. */
const COLLAPSED = 1e-6

type Pool = {
  handle: ParticleHandle
  /** Particles it holds: another is reshaped in place, its live particles kept. */
  capacity: number
  rate: number
  active: boolean
  /** The plan, the place and the scale it was last given. */
  plan: EmitterPlan
  matrix: number[]
  scale: Vec
}

type Running = {
  plan: EmitterPlan
  /** Seconds into the current loop; negative while its delay runs. */
  time: number
  loop: number
  done: boolean
  pool: Pool | null
  seed: number
  /** Its place in the file among the emitters played: the order its pool is drawn in. */
  rank: number
}

/** What the preview's timeline and readouts show of an emitter. */
export type EmitterSnapshot = {
  id: string
  name: string
  time: number
  loop: number
  done: boolean
  duration: number
  delay: number
  bursts: readonly { time: number; count: number }[]
  /** Pools it is drawn by now: one while it plays, none once its particles are all dead. */
  pools: number
  /** Particles alive, as the engine last counted them on the GPU, a few images late. */
  alive: number
}

type Frame = { origin: Vec; orientation: Quat; scale: Vec }

const column = (m: number[], at: number): Vec => [m[at] ?? 0, m[at + 1] ?? 0, m[at + 2] ?? 0]

/** The mean of the axes' lengths: what sizes and speeds are scaled by. */
const meanScale = (matrix: ArrayLike<number>) => {
  const m = Array.from(matrix)
  return (
    (Math.hypot(...column(m, 0)) + Math.hypot(...column(m, 4)) + Math.hypot(...column(m, 8))) / 3
  )
}

/** The actor's place, turn and scale by axis; a mirrored matrix turns as its mirror and scales its
 *  first axis below 0, so an offset and a cone keep their side. */
function frameOf(matrix: ArrayLike<number>): Frame {
  const m = Array.from(matrix)
  const mirrored = dot(column(m, 0), cross(column(m, 4), column(m, 8))) < 0
  if (mirrored) for (const at of [0, 1, 2]) m[at] = -(m[at] ?? 0)
  const { t, q } = decompose(m)
  const scale: Vec = [
    Math.hypot(...column(m, 0)),
    Math.hypot(...column(m, 4)),
    Math.hypot(...column(m, 8)),
  ]
  if (mirrored) scale[0] = -scale[0]
  return { origin: t, orientation: q, scale }
}

/** Sizes are lengths: a mirrored axis keeps them positive, a flattened one above nothing. */
const lengths = ([x, y, z]: Vec, least = 0): Vec => [
  Math.max(least, Math.abs(x)),
  Math.max(least, Math.abs(y)),
  Math.max(least, Math.abs(z)),
]

/** A place in the actor's frame on its scale, as the engine turns it but scales nothing. */
const scaled = (point: Vec, [x, y, z]: Vec): Vec => [point[0] * x, point[1] * y, point[2] * z]

/** A shape on the actor's scale: the engine turns it, but scales nothing. */
function scaledShape(shape: EmitterShape | null, scale: Vec, mean: number): ParticleShape {
  if (!shape) return { kind: 'point' }
  const offset = scaled(shape.offset, scale)
  return shape.kind === 'box'
    ? { kind: 'box', offset, size: lengths(scaled(shape.size, scale)) }
    : { kind: 'sphere', offset, radius: shape.radius * mean }
}

/** What an emitter spawns with, at the actor's place, turn and scale, `rank` its place in the file. */
function spawnOf(plan: EmitterPlan, { origin, orientation, scale }: Frame, rank: number) {
  const mean = (Math.abs(scale[0]) + Math.abs(scale[1]) + Math.abs(scale[2])) / 3
  const [x, y, z] = plan.direction
  return {
    origin,
    orientation,
    shape: scaledShape(plan.shape, scale, mean),
    acceleration: plan.acceleration,
    blend: plan.blend,
    color: plan.color,
    size: plan.size * mean,
    fade: plan.fade,
    softness: plan.softness * mean,
    translucencyPass: plan.pass,
    lifetime: plan.lifetime,
    speed: [plan.speed[0] * mean, plan.speed[1] * mean],
    direction: [scale[0] < 0 ? -x : x, y, z],
    spread: plan.spread,
    align: plan.align,
    stretch: plan.stretch,
    // Matter before light: smoke drawn behind the fire inside it, whatever its place in the file;
    // within each, the file's order, an emitter added while the effect plays included.
    sortOrderHint: plan.blend === 'additive' ? 1 : 0,
    emitterOrder: rank,
    ...drawingOf(plan),
    ...forcesOf(plan, scale, mean),
  } satisfies ParticleSpawn
}

/** How the pool is drawn and how much of it is spawned; a field left out is sent empty, as below. */
function drawingOf(plan: EmitterPlan): ParticleSpawn {
  return {
    sort: plan.sort,
    sortPriority: plan.sortPriority,
    ribbon: plan.drawAs === 'ribbon' ? {} : undefined,
    mesh:
      plan.drawAs === 'mesh'
        ? { ...PARTICLE_MESHES[plan.mesh.shape], facing: plan.mesh.facing }
        : undefined,
    qualityShare: plan.qualityShare,
  }
}

/**
 * What moves and ends the particles, on the actor's scale: places and lengths scaled, the world's
 * velocities left as they are. A field its module left out is sent empty, so an update clears it.
 */
function forcesOf(plan: EmitterPlan, scale: Vec, mean: number): ParticleSpawn {
  const { wind, curlNoise, attractor, vortex, killVolume, collision } = plan
  return {
    drag: plan.drag,
    wind,
    curlNoise: curlNoise && { ...curlNoise, frequency: curlNoise.frequency / Math.max(mean, 1e-6) },
    attractor: attractor && {
      ...attractor,
      position: scaled(attractor.position, scale),
      radius: attractor.radius * mean,
      killRadius: attractor.killRadius * mean,
    },
    vortex: vortex && {
      ...vortex,
      axis: [scale[0] < 0 ? -vortex.axis[0] : vortex.axis[0], vortex.axis[1], vortex.axis[2]],
    },
    killVolume:
      killVolume &&
      (killVolume.kind === 'box'
        ? {
            ...killVolume,
            center: scaled(killVolume.center, scale),
            // The engine refuses a kill box with a side of nothing: an axis scaled flat keeps a hair.
            size: lengths(scaled(killVolume.size, scale), 1e-4),
          }
        : {
            ...killVolume,
            center: scaled(killVolume.center, scale),
            radius: killVolume.radius * mean,
          }),
    collision,
    sizeOverLife: plan.sizeOverLife,
  }
}

type EffectInstanceDeps = {
  sink: ParticleSink
  anchor: EffectAnchor
  warn(text: string): void
  /** A fresh seed for an emitter whose determinism is off. */
  random?: () => number
}

/**
 * One particle system playing at one place: activated, deactivated, reset, fed user parameters,
 * stepped each frame. Each emitter is one engine pool, born in its shape, following its actor and
 * changed in place, its capacity too.
 */
export function createEffectInstance(deps: EffectInstanceDeps) {
  let system: ParticleSystem | null = null
  let values: Record<string, ParticleValue> = {}
  let runnings: Running[] = []
  let active = false
  let now = 0
  /** When spawning stopped for good: deactivated, or every emitter's loops done. */
  let quietSince: number | null = null
  let anchor = deps.anchor
  const random = deps.random ?? Math.random

  const newRunning = (plan: EmitterPlan, rank: number): Running => ({
    plan,
    time: -plan.loop.delay - BEFORE_START,
    loop: 0,
    done: false,
    pool: null,
    // On the id too, or two emitters on one seed (`newEmitter`'s default) fly the same directions
    // and hide each other.
    seed: ((plan.seed ?? Math.floor(random() * 2 ** 31)) + numberOf(plan.id)) >>> 0,
    rank,
  })

  const killPool = (running: Running) => {
    running.pool?.handle.dispose()
    running.pool = null
  }

  const safely = (run: () => void) => {
    try {
      run()
    } catch (error) {
      deps.warn(messageOf(error))
    }
  }

  function makePool(running: Running, matrix: ArrayLike<number>) {
    const { plan } = running
    const frame = frameOf(matrix)
    try {
      // Births an image left to the engine: as many as the pool holds, so a burst asked by a script
      // is never cut to what the rate needs.
      const handle = deps.sink.add({
        capacity: plan.capacity,
        ...spawnOf(plan, frame, running.rank),
        seed: running.seed,
        rate: 0,
        active: false,
        warmup: plan.warmup,
      })
      const { capacity } = plan
      const placed = { plan, matrix: Array.from(matrix), scale: frame.scale }
      running.pool = { handle, capacity, rate: 0, active: false, ...placed }
    } catch (error) {
      deps.warn(`${plan.name}: ${messageOf(error)}`)
    }
  }

  /** The pool matches the plan and the place: moved alone where only its place changed, updated
   *  whole for a new plan or scale, reshaped for another capacity. */
  function reconcile(running: Running, matrix: ArrayLike<number>) {
    const { plan, pool } = running
    if (!pool) return makePool(running, matrix)
    const moved = pool.matrix.some((value, at) => value !== matrix[at])
    if (pool.plan === plan && !moved) return
    const frame = frameOf(matrix)
    // Within rounding: a turning actor's scale, read back from its matrix, wavers in the last bits.
    const sameScale = frame.scale.every(
      (value, at) => Math.abs(value - (pool.scale[at] ?? 0)) <= 1e-9 * Math.max(1, Math.abs(value)),
    )
    // The place and the turn alone: the engine moves the pool and spreads its births along the way.
    const patch: ParticleEmitterUpdate =
      pool.plan === plan && sameScale
        ? { origin: frame.origin, orientation: frame.orientation }
        : spawnOf(plan, frame, running.rank)
    if (pool.capacity !== plan.capacity) patch.capacity = plan.capacity
    Object.assign(pool, {
      plan,
      capacity: plan.capacity,
      matrix: Array.from(matrix),
      scale: frame.scale,
    })
    safely(() => pool.handle.update(patch))
  }

  function fire(running: Running, count: number) {
    const pool = running.pool
    if (count <= 0 || !pool) return
    safely(() => pool.handle.burst(count))
  }

  /** Moves the emitter's clock by `dt`, firing the bursts it passes and ending its loops. */
  function advance(running: Running, dt: number) {
    const { loop, bursts } = running.plan
    let from = running.time
    let to = running.time + dt
    for (;;) {
      for (const burst of bursts)
        if (burst.time > from && burst.time <= to && burst.time < loop.duration)
          fire(running, burst.count)
      if (to < loop.duration) {
        running.time = to
        return
      }
      running.loop += 1
      const over =
        loop.behavior === 'once' || (loop.behavior === 'multiple' && running.loop >= loop.count)
      if (over) {
        running.done = true
        running.time = loop.duration
        return
      }
      const lap = loop.duration + loop.delay
      to -= lap
      from = -loop.delay - BEFORE_START
      // A step of more than one whole extra lap (a loop shorter than a long frame) fires the
      // bursts of the lap it leaves and of the lap it ends in, not of every lap between: the
      // phase moves on over them. A lap runs over [-delay, duration), so a step ending in the
      // next delay has crossed none. A counted loop skips none of its last lap, which fires
      // before it ends.
      let skipped = lap > 0 ? Math.floor((to + loop.delay) / lap) : 0
      if (loop.behavior === 'multiple')
        skipped = Math.min(skipped, Math.max(0, loop.count - running.loop - 1))
      if (skipped > 0) {
        to -= skipped * lap
        running.loop += skipped
      }
    }
  }

  /** The rate and `active` the pool spawns with now. */
  function spawnNow(running: Running) {
    const { plan, pool } = running
    if (!pool) return
    const spawning =
      active && !running.done && running.time >= 0 && running.time < plan.loop.duration
    const rate = spawning
      ? plan.rate * (plan.curve ? curveAt(plan.curve, running.time / plan.loop.duration) : 1)
      : 0
    const on = spawning && rate > 0
    if (pool.active === on && Math.abs(pool.rate - rate) <= 1e-6) return
    pool.active = on
    pool.rate = rate
    safely(() => pool.handle.update({ rate, active: on }))
  }

  /** Where the effect stands, while it is shown and not scaled to a point. */
  const shownMatrix = () => {
    const matrix = anchor.matrix()
    return matrix && anchor.visible() && meanScale(matrix) > COLLAPSED ? matrix : null
  }

  const maxLifetime = () => Math.max(0, ...runnings.map(running => running.plan.maxLifetime))

  function replan(reset: boolean) {
    const plans = system ? planSystem(system, values) : []
    if (reset) {
      for (const running of runnings) killPool(running)
      runnings = plans.map(newRunning)
    } else {
      const next = plans.map((plan, rank) => {
        const kept = runnings.find(running => running.plan.id === plan.id)
        return kept ? Object.assign(kept, { plan, rank }) : newRunning(plan, rank)
      })
      for (const running of runnings) if (!next.includes(running)) killPool(running)
      runnings = next
    }
  }

  return {
    /** The system played, read again from the start: an instance whose asset changed starts over. */
    setSystem(next: ParticleSystem | null) {
      system = next
      replan(true)
      if (active) quietSince = null
    },
    /**
     * The system edited while it plays: its loops keep their clocks and its particles live on
     * (Relancer resets instead).
     */
    update(next: ParticleSystem) {
      system = next
      replan(false)
    },
    /** Plays at another node from now on — its actor's node rebuilt — without starting over. */
    setAnchor(next: EffectAnchor) {
      anchor = next
    },
    /** User parameter values by name; each name left out reads the system's default again. */
    setValues(next: ParameterValues) {
      values = { ...next }
      replan(false)
    },
    setParameter(name: string, value: ParticleValue) {
      values = { ...values, [name]: value }
      replan(false)
    },
    parameter(name: string): ParticleValue | null {
      return values[name] ?? system?.parameters.find(one => one.name === name)?.value ?? null
    },
    /** Starts spawning; `reset` also kills the particles alive and starts every loop again. */
    activate(reset = false) {
      if (active && !reset) return
      for (const running of runnings) {
        if (reset) killPool(running)
        Object.assign(running, newRunning(running.plan, running.rank), { pool: running.pool })
      }
      active = true
      quietSince = null
    },
    /** Stops spawning; the particles alive finish their lives. */
    deactivate() {
      if (!active) return
      active = false
      quietSince = now
      for (const running of runnings) spawnNow(running)
    },
    /** Every particle gone at once, and spawning stopped. */
    kill() {
      active = false
      quietSince = now
      for (const running of runnings) killPool(running)
    },
    /** Spawns `count` particles now in every emitter (or the one named), whatever the loops say. */
    burst(count: number, emitter?: string) {
      const matrix = shownMatrix()
      if (!matrix) return
      for (const running of runnings) {
        if (emitter !== undefined && running.plan.id !== emitter && running.plan.name !== emitter)
          continue
        reconcile(running, matrix)
        fire(running, Math.max(0, Math.round(count)))
      }
    },
    step(seconds: number) {
      const matrix = shownMatrix()
      // Finite: an infinite step would never finish a loop.
      const dt = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
      // The engine steps the pools' particles itself, on the world's clock (dilation included):
      // this clock only gates the loops and bursts, which `advance` takes in one pass however
      // long the step, each burst once per loop crossed. A moving emitter's bursts of one long
      // step all stand at its place now.
      now += dt
      for (const running of runnings) {
        if (!matrix) killPool(running)
        else if (active && !running.done) reconcile(running, matrix)
        if (active) advance(running, dt)
        spawnNow(running)
      }
      if (active && quietSince === null && runnings.every(running => running.done)) quietSince = now
      // Nothing spawns any more and the last particle is dead: the pools go back to the engine.
      if (quietSince !== null && now - quietSince > maxLifetime() + RETIRE_MARGIN)
        for (const running of runnings) killPool(running)
    },
    /** Spawning, or bound to: a loop that waits for its delay or a burst needs frames. */
    get running() {
      return active && runnings.some(running => !running.done)
    },
    get active() {
      return active
    },
    /** Nothing spawns any more and every particle has died. */
    get finished() {
      return quietSince !== null && now - quietSince > maxLifetime()
    },
    get time() {
      return now
    },
    snapshot(): EmitterSnapshot[] {
      return runnings.map(running => {
        const { plan } = running
        return {
          id: plan.id,
          name: plan.name,
          time: running.time,
          loop: running.loop,
          done: running.done,
          duration: plan.loop.duration,
          delay: plan.loop.delay,
          bursts: plan.bursts,
          pools: running.pool ? 1 : 0,
          alive: running.pool?.handle.alive ?? 0,
        }
      })
    },
    dispose() {
      for (const running of runnings) killPool(running)
      runnings = []
      active = false
    },
  }
}

export type EffectInstance = ReturnType<typeof createEffectInstance>
