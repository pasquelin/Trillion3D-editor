import type { ParticleEmitterSpec, ParticleHandle } from 'trillion3d'
import type { Vec3 } from '@/model/level'
import type { ParticleSystem, ParticleValue } from '@/model/particleSystem'
import { curveAt } from '@/model/curve'
import { messageOf } from '@shared/guards'
import { planSystem, type EmitterPlan, type ParameterValues } from './plan'

/** A number from an emitter's id, for the seed of its random numbers. */
const numberOf = (id: string): number =>
  [...id].reduce((sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) >>> 0, 0)

/**
 * One particle system playing at one place: activated, deactivated, reset, fed user parameters,
 * stepped each frame. The engine's pool is born at a fixed origin with
 * a fixed look, so what cannot change in place is played by a new pool while the old one stops
 * spawning and lets its particles finish (« re-pooling »): the actor moved, a size or a colour
 * changed. Everything else (rate, lifetime, speed, cone) is updated live.
 */

/** Where pools are made: the world's `particles`. */
export type ParticleSink = { add(spec: ParticleEmitterSpec): ParticleHandle }

/** Where the effect stands: a world matrix (column-major 4 × 4) and whether it is shown. */
export type EffectAnchor = {
  matrix(): ArrayLike<number> | null
  visible(): boolean
}

/** The longest step taken, seconds, as the engine's pools take it: a stall flings nothing. */
const MAX_STEP = 1 / 15
/** Seconds between two re-poolings of an effect that keeps moving: each one is a new pool. */
const REPOOL_INTERVAL = 0.1
/** Seconds a retired pool outlives its longest particle. */
const RETIRE_MARGIN = 0.1
/** Before the first instant of a loop, so a burst at 0 fires on the step that reaches it. */
const BEFORE_START = 1e-9

type Slot = {
  handle: ParticleHandle
  key: string
  rate: number
  active: boolean
  spawn: string
}

type Running = {
  plan: EmitterPlan
  /** Seconds into the current loop; negative while its delay runs. */
  time: number
  loop: number
  done: boolean
  slots: Slot[]
  retired: { handle: ParticleHandle; until: number }[]
  /** Which slot takes a burst's remainder first, turned each burst. */
  turn: number
  seed: number
  /** Pools made so far, which varies the seed of each new one. */
  made: number
  /** Bursts fired lately, for the estimate of particles alive. */
  fired: { at: number; count: number }[]
  /** The plan and the place its slots were last matched against: unchanged, nothing to match. */
  matched: { plan: EmitterPlan; matrix: number[] } | null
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
  /** Particles alive, estimated from the rate and the bursts (the engine reads none back). */
  alive: number
}

type Placement = {
  matrix: ArrayLike<number>
  scale: number
}

const round = (value: number) => Math.round(value * 1e4) / 1e4

function placed(matrix: ArrayLike<number>, point: Vec3): Vec3 {
  const m = (at: number) => matrix[at] ?? 0
  const [x, y, z] = point
  return [
    m(0) * x + m(4) * y + m(8) * z + m(12),
    m(1) * x + m(5) * y + m(9) * z + m(13),
    m(2) * x + m(6) * y + m(10) * z + m(14),
  ]
}

function turned(matrix: ArrayLike<number>, direction: Vec3): Vec3 {
  const m = (at: number) => matrix[at] ?? 0
  const [x, y, z] = direction
  const out: Vec3 = [
    m(0) * x + m(4) * y + m(8) * z,
    m(1) * x + m(5) * y + m(9) * z,
    m(2) * x + m(6) * y + m(10) * z,
  ]
  const length = Math.hypot(...out)
  return length > 1e-9 ? [out[0] / length, out[1] / length, out[2] / length] : [0, 1, 0]
}

/** The mean of the axes' lengths: what sizes and speeds are scaled by. */
function scaleOf(matrix: ArrayLike<number>): number {
  const m = (at: number) => matrix[at] ?? 0
  const axis = (at: number) => Math.hypot(m(at), m(at + 1), m(at + 2))
  return (axis(0) + axis(4) + axis(8)) / 3
}

/** The pool spec a slot is made with, and the spawn it is updated with. */
function slotSpec(running: Running, index: number, where: Placement) {
  const { plan } = running
  const count = plan.points.length
  const [x, y, z] = placed(where.matrix, plan.points[index] ?? [0, 0, 0])
  const capacity = Math.max(1, Math.ceil(plan.capacity / count))
  const burstShare = Math.max(0, ...plan.bursts.map(burst => Math.ceil(burst.count / count)))
  const peak = plan.curve ? Math.max(1, ...plan.curve.map(one => one.value)) : 1
  const perFrame = Math.ceil((plan.rate * peak) / count / 10)
  const pool = {
    capacity,
    emitPerFrame: Math.min(capacity, Math.max(16, burstShare, perFrame)),
    acceleration: plan.acceleration,
    origin: [round(x), round(y), round(z)] satisfies Vec3,
    blend: plan.blend,
    color: plan.color,
    size: plan.size * where.scale,
    fade: plan.fade,
    softness: plan.softness * where.scale,
    translucencyPass: plan.pass,
  }
  const spawn = {
    lifetime: plan.lifetime,
    speed: [plan.speed[0] * where.scale, plan.speed[1] * where.scale] satisfies [number, number],
    direction: turned(where.matrix, plan.direction),
    spread: plan.spread,
  }
  return { pool, spawn, key: JSON.stringify(pool) }
}

/**
 * Matter before light. The engine draws pools far to near by their origin, and pools of one place
 * in the order they were made: smoke made after the fire inside it would hide it. Pools made
 * together (an effect started or restarted) follow this order whatever order the file lists them
 * in; one made again alone (an emitter added or re-pooled while playing) comes after the others
 * until the next restart, which only the engine can mend (`ecarts-moteur.md`, Particules).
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

export function createEffectInstance(deps: EffectInstanceDeps) {
  let system: ParticleSystem | null = null
  let values: Record<string, ParticleValue> = {}
  let runnings: Running[] = []
  /** The same emitters in the order their pools are made: the file's order is the author's. */
  let drawn: Running[] = []
  let active = false
  /** A paused game's: the engine's pools spawn on the world's frames, which a pause does not stop. */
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
    slots: [],
    retired: [],
    turn: 0,
    seed: plan.seed ?? Math.floor(random() * 2 ** 31),
    made: 0,
    fired: [],
    matched: null,
    lastPooled: Number.NEGATIVE_INFINITY,
  })

  const killSlots = (running: Running) => {
    for (const slot of running.slots) slot.handle.dispose()
    for (const one of running.retired) one.handle.dispose()
    running.slots = []
    running.retired = []
  }

  /** Stops the slots spawning and lets their particles finish before they go. */
  const retireSlots = (running: Running) => {
    const until = now + running.plan.maxLifetime + RETIRE_MARGIN
    for (const slot of running.slots) {
      safely(() => slot.handle.update({ active: false }))
      running.retired.push({ handle: slot.handle, until })
    }
    running.slots = []
  }

  const safely = (run: () => void) => {
    try {
      run()
    } catch (error) {
      deps.warn(messageOf(error))
    }
  }

  function makeSlots(running: Running, where: Placement) {
    const slots: Slot[] = []
    for (let index = 0; index < running.plan.points.length; index++) {
      const { pool, spawn, key } = slotSpec(running, index, where)
      try {
        const handle = deps.sink.add({
          ...pool,
          ...spawn,
          // The seed chooses an emitter's places; its id its own numbers. On the id too, or two
          // emitters on one seed (`newEmitter`'s default) fly the same directions and hide each other.
          seed:
            (running.seed + running.made * 7919 + index * 104729 + numberOf(running.plan.id)) >>> 0,
          rate: 0,
          active: false,
        })
        slots.push({ handle, key, rate: 0, active: false, spawn: JSON.stringify(spawn) })
      } catch (error) {
        deps.warn(`${running.plan.name}: ${messageOf(error)}`)
        for (const slot of slots) slot.handle.dispose()
        return
      }
    }
    running.made += 1
    running.slots = slots
  }

  /** The slots match the plan and the place, re-pooled when they cannot be changed in place. */
  function reconcile(running: Running, where: Placement) {
    const matched = running.matched
    if (
      matched?.plan === running.plan &&
      running.slots.length > 0 &&
      matched.matrix.every((value, at) => value === where.matrix[at])
    )
      return
    running.matched = { plan: running.plan, matrix: Array.from(where.matrix) }
    const specs = running.plan.points.map((_, index) => slotSpec(running, index, where))
    const stale =
      specs.length !== running.slots.length ||
      specs.some((spec, at) => running.slots[at]?.key !== spec.key)
    if (running.slots.length === 0) {
      makeSlots(running, where)
      return
    }
    if (stale && now - running.lastPooled >= REPOOL_INTERVAL) {
      retireSlots(running)
      makeSlots(running, where)
      running.lastPooled = now
      return
    }
    if (stale) {
      running.matched = null
      return
    }
    specs.forEach((spec, at) => {
      const slot = running.slots[at]
      const spawn = JSON.stringify(spec.spawn)
      if (!slot || slot.spawn === spawn) return
      slot.spawn = spawn
      safely(() => slot.handle.update(spec.spawn))
    })
  }

  function fire(running: Running, count: number) {
    const slots = running.slots
    if (count <= 0 || slots.length === 0) return
    const share = Math.floor(count / slots.length)
    const rest = count % slots.length
    slots.forEach((slot, at) => {
      const extra = (at - running.turn + slots.length) % slots.length < rest ? 1 : 0
      if (share + extra > 0) safely(() => slot.handle.burst(share + extra))
    })
    running.turn = (running.turn + rest) % slots.length
    running.fired.push({ at: now, count })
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

  /** The rate and `active` each slot spawns with now. */
  function spawnNow(running: Running) {
    const { plan } = running
    const spawning =
      active && !running.done && running.time >= 0 && running.time < plan.loop.duration
    const rate = spawning
      ? (plan.rate * (plan.curve ? curveAt(plan.curve, running.time / plan.loop.duration) : 1)) /
        Math.max(1, running.slots.length)
      : 0
    for (const slot of running.slots) {
      const on = spawning && rate > 0 && !held
      if (slot.active === on && Math.abs(slot.rate - rate) <= 1e-6) continue
      slot.active = on
      slot.rate = rate
      safely(() => slot.handle.update({ rate, active: on }))
    }
  }

  const placement = (): Placement | null => {
    const matrix = anchor.matrix()
    return matrix ? { matrix, scale: scaleOf(matrix) } : null
  }

  const maxLifetime = () => Math.max(0, ...runnings.map(running => running.plan.maxLifetime))

  function replan(reset: boolean) {
    const plans = system ? planSystem(system, values) : []
    if (reset) {
      for (const running of runnings) killSlots(running)
      runnings = plans.map(newRunning)
    } else {
      const next = plans.map(plan => {
        const held = runnings.find(running => running.plan.id === plan.id)
        return held ? Object.assign(held, { plan }) : newRunning(plan)
      })
      for (const running of runnings) if (!next.includes(running)) killSlots(running)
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
        if (reset) killSlots(running)
        Object.assign(running, newRunning(running.plan), {
          slots: running.slots,
          retired: running.retired,
          made: running.made,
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
      for (const running of runnings) spawnNow(running)
    },
    /** Every particle gone at once, and spawning stopped. */
    kill() {
      active = false
      quietSince = now
      for (const running of runnings) killSlots(running)
    },
    /** Spawns `count` particles now in every emitter (or the one named), whatever the loops say. */
    burst(count: number, emitter?: string) {
      const where = placement()
      if (!where || !anchor.visible()) return
      for (const running of drawn) {
        if (emitter !== undefined && running.plan.id !== emitter && running.plan.name !== emitter)
          continue
        if (running.slots.length === 0) makeSlots(running, where)
        fire(running, Math.max(0, Math.round(count)))
      }
    },
    step(seconds: number) {
      const dt = Math.min(Math.max(0, seconds), MAX_STEP)
      now += dt
      const where = placement()
      const shown = where !== null && anchor.visible()
      for (const running of drawn) {
        for (const one of running.retired) if (one.until <= now) one.handle.dispose()
        running.retired = running.retired.filter(one => one.until > now)
        if (!shown) killSlots(running)
        else if (active && !running.done) reconcile(running, where)
        if (active) advance(running, dt)
        spawnNow(running)
        const window = (running.plan.lifetime[0] + running.plan.lifetime[1]) / 2
        running.fired = running.fired.filter(one => now - one.at < window)
      }
      if (active && quietSince === null && runnings.every(running => running.done)) quietSince = now
      // Nothing spawns any more and the last particle is dead: the pools go back to the engine.
      if (quietSince !== null && now - quietSince > maxLifetime() + RETIRE_MARGIN)
        for (const running of runnings) killSlots(running)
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
        const window = (plan.lifetime[0] + plan.lifetime[1]) / 2
        const steady = running.slots.reduce((sum, slot) => sum + slot.rate, 0) * window
        const bursts = running.fired.reduce((sum, one) => sum + one.count, 0)
        return {
          id: plan.id,
          name: plan.name,
          time: running.time,
          loop: running.loop,
          done: running.done,
          duration: plan.loop.duration,
          delay: plan.loop.delay,
          bursts: plan.bursts,
          pools: running.slots.length + running.retired.length,
          alive: Math.min(plan.capacity, Math.round(steady + bursts)),
        }
      })
    },
    dispose() {
      for (const running of runnings) killSlots(running)
      runnings = []
      drawn = []
      active = false
    },
  }
}

export type EffectInstance = ReturnType<typeof createEffectInstance>
