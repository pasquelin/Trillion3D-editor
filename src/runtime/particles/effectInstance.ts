import type { ParticleEmitterSpec, ParticleHandle, ParticleShape, ParticleSpawn } from 'trillion3d'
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

/** The longest step taken, seconds, as the engine's pools take it: a stall flings nothing. */
const MAX_STEP = 1 / 15
/** Seconds between two re-poolings of an emitter whose capacity keeps changing (a dragged rate). */
const REPOOL_INTERVAL = 0.1
/** Seconds a retired pool outlives its longest particle. */
const RETIRE_MARGIN = 0.1
/** Before the first instant of a loop, so a burst at 0 fires on the step that reaches it. */
const BEFORE_START = 1e-9
/** A mean scale below which the actor is a point: nothing it spawns would be seen. */
const COLLAPSED = 1e-6

type Pool = {
  handle: ParticleHandle
  /** Particles it holds, fixed for its life. */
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
  retired: { handle: ParticleHandle; until: number }[]
  seed: number
  /** Its own: an interval shared by the emitters would only ever let the first one follow. */
  lastPooled: number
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
  /** Pools it is drawn by now, retired ones included. */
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

/** What an emitter spawns with, at the actor's place, turn and scale. */
function spawnOf(plan: EmitterPlan, { origin, orientation, scale }: Frame) {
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

/**
 * Matter before light. The engine draws pools far to near by their origin, and pools of one place
 * in the order they were made: smoke made after the fire inside it would hide it. Pools made
 * together (an effect started or restarted) follow this order whatever order the file lists them
 * in; one made again alone (an emitter added or re-pooled while playing) comes after the others
 * until the next restart, which only the engine can mend (`ecarts-moteur.md`, Bibliothèque de
 * modèles).
 */
const inDrawOrder = (list: readonly Running[]): Running[] => [
  ...list.filter(one => one.plan.blend !== 'additive'),
  ...list.filter(one => one.plan.blend === 'additive'),
]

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
 * changed in place; a new pool replaces it only for another capacity, the old one spawning no more
 * and keeping its particles until they die.
 */
export function createEffectInstance(deps: EffectInstanceDeps) {
  let system: ParticleSystem | null = null
  let values: Record<string, ParticleValue> = {}
  let runnings: Running[] = []
  /** The same emitters in the order their pools are made: the file's order is the author's. */
  let drawn: Running[] = []
  let active = false
  /** A paused game's: its pools stand still (`paused`), what they hold drawn as it stands. */
  let held = false
  let now = 0
  /** When spawning stopped for good: deactivated, or every emitter's loops done. */
  let quietSince: number | null = null
  let anchor = deps.anchor
  const random = deps.random ?? Math.random

  const newRunning = (plan: EmitterPlan): Running => ({
    plan,
    time: -plan.loop.delay - BEFORE_START,
    loop: 0,
    done: false,
    pool: null,
    retired: [],
    // On the id too, or two emitters on one seed (`newEmitter`'s default) fly the same directions
    // and hide each other.
    seed: ((plan.seed ?? Math.floor(random() * 2 ** 31)) + numberOf(plan.id)) >>> 0,
    lastPooled: Number.NEGATIVE_INFINITY,
  })

  const killPools = (running: Running) => {
    running.pool?.handle.dispose()
    for (const one of running.retired) one.handle.dispose()
    running.pool = null
    running.retired = []
  }

  /** Stops the pool spawning and lets its particles finish before it goes. */
  const retirePool = (running: Running) => {
    const pool = running.pool
    if (!pool) return
    safely(() => pool.handle.update({ active: false }))
    running.retired.push({
      handle: pool.handle,
      until: now + running.plan.maxLifetime + RETIRE_MARGIN,
    })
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
        ...spawnOf(plan, frame),
        seed: running.seed,
        rate: 0,
        active: false,
        paused: held,
        // A pool made again in play, its forerunner still drawn, starts where that one is.
        warmup: running.retired.length ? 0 : plan.warmup,
      })
      const { capacity } = plan
      const placed = { plan, matrix: Array.from(matrix), scale: frame.scale }
      running.pool = { handle, capacity, rate: 0, active: false, ...placed }
    } catch (error) {
      deps.warn(`${plan.name}: ${messageOf(error)}`)
    }
  }

  /** The pool matches the plan and the place: moved alone where only its place changed, updated
   *  whole for a new plan or scale, made again for another capacity. */
  function reconcile(running: Running, matrix: ArrayLike<number>) {
    const { plan, pool } = running
    if (!pool) return makePool(running, matrix)
    if (pool.capacity !== plan.capacity && now - running.lastPooled >= REPOOL_INTERVAL) {
      retirePool(running)
      makePool(running, matrix)
      running.lastPooled = now
      return
    }
    const moved = pool.matrix.some((value, at) => value !== matrix[at])
    if (pool.plan === plan && !moved) return
    const frame = frameOf(matrix)
    // Within rounding: a turning actor's scale, read back from its matrix, wavers in the last bits.
    const sameScale = frame.scale.every(
      (value, at) => Math.abs(value - (pool.scale[at] ?? 0)) <= 1e-9 * Math.max(1, Math.abs(value)),
    )
    // The place and the turn alone: the engine moves the pool and spreads its births along the way.
    const patch: ParticleSpawn =
      pool.plan === plan && sameScale
        ? { origin: frame.origin, orientation: frame.orientation }
        : spawnOf(plan, frame)
    Object.assign(pool, { plan, matrix: Array.from(matrix), scale: frame.scale })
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
      to -= loop.duration + loop.delay
      from = -loop.delay - BEFORE_START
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
    const on = spawning && rate > 0 && !held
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
      for (const running of runnings) killPools(running)
      runnings = plans.map(newRunning)
    } else {
      const next = plans.map(plan => {
        const kept = runnings.find(running => running.plan.id === plan.id)
        return kept ? Object.assign(kept, { plan }) : newRunning(plan)
      })
      for (const running of runnings) if (!next.includes(running)) killPools(running)
      runnings = next
    }
    drawn = inDrawOrder(runnings)
  }

  return {
    /** The system played, read again from the start: an instance whose asset changed starts over. */
    setSystem(next: ParticleSystem | null) {
      system = next
      replan(true)
      if (active) quietSince = null
    },
    /**
     * The system edited while it plays: its loops keep their clocks and its particles live on;
     * what a pool cannot change in place is played by a new one (Relancer resets instead).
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
        if (reset) killPools(running)
        Object.assign(running, newRunning(running.plan), {
          pool: running.pool,
          retired: running.retired,
        })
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
    /** Spawning held while the game is paused, then given back as the loops stand. */
    hold(next: boolean) {
      if (held === next) return
      held = next
      for (const running of runnings) {
        // Its particles in flight stand still too, retiring ones included, as a paused game's do.
        for (const handle of [running.pool?.handle, ...running.retired.map(one => one.handle)])
          if (handle) safely(() => handle.update({ paused: next }))
        spawnNow(running)
      }
    },
    /** Every particle gone at once, and spawning stopped. */
    kill() {
      active = false
      quietSince = now
      for (const running of runnings) killPools(running)
    },
    /** Spawns `count` particles now in every emitter (or the one named), whatever the loops say. */
    burst(count: number, emitter?: string) {
      const matrix = shownMatrix()
      if (!matrix) return
      for (const running of drawn) {
        if (emitter !== undefined && running.plan.id !== emitter && running.plan.name !== emitter)
          continue
        reconcile(running, matrix)
        fire(running, Math.max(0, Math.round(count)))
      }
    },
    step(seconds: number) {
      const dt = Math.min(Math.max(0, seconds), MAX_STEP)
      now += dt
      const matrix = shownMatrix()
      const shown = matrix !== null
      for (const running of drawn) {
        for (const one of running.retired) if (one.until <= now) one.handle.dispose()
        running.retired = running.retired.filter(one => one.until > now)
        if (!shown) killPools(running)
        else if (active && !running.done) reconcile(running, matrix)
        if (active) advance(running, dt)
        spawnNow(running)
      }
      if (active && quietSince === null && runnings.every(running => running.done)) quietSince = now
      // Nothing spawns any more and the last particle is dead: the pools go back to the engine.
      if (quietSince !== null && now - quietSince > maxLifetime() + RETIRE_MARGIN)
        for (const running of runnings) killPools(running)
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
          pools: (running.pool ? 1 : 0) + running.retired.length,
          alive: [running.pool, ...running.retired].reduce(
            (sum, one) => sum + (one?.handle.alive ?? 0),
            0,
          ),
        }
      })
    },
    dispose() {
      for (const running of runnings) killPools(running)
      runnings = []
      drawn = []
      active = false
    },
  }
}

export type EffectInstance = ReturnType<typeof createEffectInstance>
