import { lerp } from '@shared/numeric'
import { blend } from '@shared/domain/color'
import type { Actor, Vec3 } from '@/model/level'
import { MATERIAL_COLOR, type Interpolation, type TrackKind } from '@/model/sequence'
import { qmul } from '@/runtime/animation/quat'
import { ownChannels, type Draft, type Setup, type StandIn } from './draft'
import { cue, easeIn, easeOut, shake, smooth, wave, type Ease, type Recipes } from './moves'
import { quatOf, rotated } from '@/model/transforms'
import { plus } from './pose'
import { halfSizeOf } from './stage'

/** The track that shows and hides a thing. */
const VISIBLE: TrackKind = { property: 'visible' }

/**
 * Things that move: each cue moves the selected actor (or the scene's first prop, or a stand-in of
 * the right shape) from where it stands, by distances read off its size where a size makes sense.
 */

const DOOR: StandIn = {
  name: 'Door',
  shape: 'box',
  size: { width: 1.2, height: 2.2, depth: 0.12 },
}
const GATE: StandIn = { name: 'Gate', shape: 'box', size: { width: 3, height: 3, depth: 0.25 } }
const BRIDGE: StandIn = {
  name: 'Drawbridge',
  shape: 'box',
  size: { width: 4, height: 0.3, depth: 8 },
}
const PLATFORM: StandIn = {
  name: 'Platform',
  shape: 'box',
  size: { width: 3, height: 0.3, depth: 3 },
}
const WALL: StandIn = { name: 'Wall', shape: 'box', size: { width: 4, height: 3, depth: 0.5 } }
const HATCH: StandIn = {
  name: 'Hatch',
  shape: 'box',
  size: { width: 1.2, height: 0.1, depth: 1.2 },
}
const LEVER: StandIn = {
  name: 'Lever',
  shape: 'box',
  size: { width: 0.12, height: 0.9, depth: 0.12 },
}
const BLADE: StandIn = {
  name: 'Blade',
  shape: 'box',
  size: { width: 0.2, height: 1.4, depth: 0.05 },
}
const SPIKES: StandIn = { name: 'Spikes', shape: 'cone', size: { radius: 0.4, height: 1 } }
const CRUSHER: StandIn = { name: 'Crusher', shape: 'box', size: { width: 2, height: 1, depth: 2 } }
const SAW: StandIn = {
  name: 'Saw Blade',
  shape: 'cylinder',
  size: { radiusTop: 0.8, radiusBottom: 0.8, height: 0.06 },
  rotation: [90, 0, 0],
}
const BALL: StandIn = { name: 'Ball', shape: 'sphere' }
const BOULDER: StandIn = { name: 'Boulder', shape: 'sphere', size: { radius: 1 } }
const PICKUP: StandIn = { name: 'Pickup', shape: 'torus' }
const ROTOR: StandIn = { name: 'Rotor', shape: 'box', size: { width: 4, height: 0.3, depth: 0.1 } }

type Thing = { draft: Draft; actor: Actor; half: Vec3 }

/** A cue on one thing of the scene, or on a stand-in of that shape when it has none. */
export const moved = (
  seconds: number,
  standIn: StandIn,
  fill: (thing: Thing) => void,
  setup: Partial<Setup> = {},
) =>
  cue(
    seconds,
    draft => {
      const actor = draft.subject(standIn)
      fill({ draft, actor, half: halfSizeOf(actor) })
    },
    setup,
  )

/** A point in the thing's own axes, in the space its position is in. */
const offsetOf = ({ actor }: Thing, by: Vec3): Vec3 =>
  plus(actor.transform.position, rotated(by, quatOf(actor.transform.rotation)))

/** Where it stands, moved by `by` along its own axes. */
const moveKey = (thing: Thing, at: number, by: Vec3, mode?: Interpolation) => {
  const [px, py, pz] = offsetOf(thing, by)
  thing.draft.transform(thing.actor, at, { px, py, pz }, mode)
}

/** Keys along its own axes, each `[at, share]` of the distance `by`. */
function travel(
  thing: Thing,
  by: Vec3,
  keys: readonly (readonly [number, number])[],
  mode?: Interpolation,
) {
  for (const [at, share] of keys)
    moveKey(thing, at, [by[0] * share, by[1] * share, by[2] * share], mode)
}

type Axis = 0 | 1 | 2

/**
 * Turned about one of its own axes through `pivot`, a point in its own axes: its origin swings
 * round that point, which stays where it is, as a door's edge stays on its hinges.
 */
function hingeKey(
  thing: Thing,
  at: number,
  pivot: Vec3,
  axis: Axis,
  degrees: number,
  mode?: Interpolation,
) {
  const own = quatOf(thing.actor.transform.rotation)
  const angles: Vec3 = [
    axis === 0 ? degrees : 0,
    axis === 1 ? degrees : 0,
    axis === 2 ? degrees : 0,
  ]
  const turn = qmul(own, quatOf(angles))
  const fixed = plus(thing.actor.transform.position, rotated(pivot, own))
  const position = plus(fixed, rotated(pivot, turn), -1)
  thing.draft.turn(thing.actor, at, position, turn, mode)
}

const hinge = (
  thing: Thing,
  pivot: Vec3,
  axis: Axis,
  from: number,
  to: number,
  span: { from?: number; until?: number; ease?: Ease } = {},
) => {
  const { draft } = thing
  const { from: first = 0, until = draft.end, ease = smooth } = span
  draft.sweep(first, until, 12, (share, at) => {
    hingeKey(thing, at, pivot, axis, lerp(from, to, ease(share)))
  })
}

/** Its scale as shares of its own, every axis or each its own. */
const scaleKey = ({ draft, actor }: Thing, at: number, by: number | Vec3, mode?: Interpolation) => {
  const [x, y, z] = typeof by === 'number' ? [by, by, by] : by
  const { sx, sy, sz } = ownChannels(actor)
  draft.transform(actor, at, { sx: sx * x, sy: sy * y, sz: sz * z }, mode)
}

/** A whole number of turns on one of its Euler axes, at a steady rate: a loop that shows no seam. */
const spin = ({ draft, actor }: Thing, channel: 'rx' | 'ry' | 'rz', turns: number) => {
  const own = ownChannels(actor)[channel]
  draft.transform(actor, 0, { [channel]: own }, 'linear')
  draft.transform(actor, draft.end, { [channel]: own + turns * 360 }, 'linear')
}

const bob = ({ draft, actor }: Thing, metres: number) => {
  const { py } = ownChannels(actor)
  const half = draft.end / 2
  draft.transform(actor, 0, { py })
  draft.transform(actor, half, { py: py + metres })
  draft.transform(actor, draft.end, { py })
}

/** Falling and bouncing as a ball does, each bounce a share of the last, to rest where it was put. */
function bouncing(thing: Thing, height: number, bounces: number) {
  const { draft, actor } = thing
  const { py } = ownChannels(actor)
  const gravity = 9.8
  const restitution = 0.6
  const arc = (from: number, top: number, rising: boolean) => {
    const seconds = Math.sqrt((2 * top) / gravity)
    const steps = 6
    for (let step = 0; step <= steps; step++) {
      const share = step / steps
      const fallen = rising ? 1 - share : share
      const height = py + top * (1 - fallen * fallen)
      draft.transform(actor, from + share * seconds, { py: height }, 'linear')
    }
    return from + seconds
  }
  let at = arc(0, height, false)
  let top = height
  for (let bounce = 0; bounce < bounces; bounce++) {
    top *= restitution * restitution
    at = arc(arc(at, top, true), top, false)
  }
}

const DOOR_OPEN = 100

export const OBJECT_MOVES = {
  doorSwing: moved(2, DOOR, thing => {
    hinge(thing, [-thing.half[0], 0, 0], 1, 0, DOOR_OPEN, { ease: easeOut })
  }),
  doorSlide: moved(1.2, DOOR, thing => {
    travel(
      thing,
      [thing.half[0] * 2 * 0.95, 0, 0],
      [
        [0, 0],
        [1.2, 1],
      ],
    )
  }),
  gateRise: moved(4, GATE, thing => {
    const metres = thing.half[1] * 2 * 0.95
    // A chain's jolts: it stops a moment on its way up.
    travel(
      thing,
      [0, metres, 0],
      [
        [0, 0],
        [1.4, 0.4],
        [1.6, 0.4],
        [4, 1],
      ],
    )
  }),
  drawbridge: moved(5, BRIDGE, thing => {
    const { draft } = thing
    const pivot: Vec3 = [0, 0, -thing.half[2]]
    hinge(thing, pivot, 0, -80, 0, { until: 4.2, ease: easeIn })
    // Down with a bump: a little up again, and home.
    hingeKey(thing, 4.5, pivot, 0, -3)
    hingeKey(thing, 4.8, pivot, 0, 0)
    draft.event(4.2, 'BridgeDown')
  }),
  platformLoop: moved(
    8,
    PLATFORM,
    thing => {
      const metres = Math.max(5, thing.half[0] * 3)
      travel(
        thing,
        [metres, 0, 0],
        [
          [0, 0],
          [1, 0],
          [4, 1],
          [5, 1],
          [8, 0],
        ],
      )
    },
    { loop: true },
  ),
  elevator: moved(
    12,
    PLATFORM,
    thing => {
      const { draft, actor } = thing
      const { py } = ownChannels(actor)
      const metres = Math.max(4, thing.half[1] * 8)
      for (const [at, share] of [
        [0, 0],
        [1, 0],
        [5, 1],
        [8, 1],
        [12, 0],
      ] satisfies [number, number][])
        draft.transform(actor, at, { py: py + metres * share })
    },
    { loop: true },
  ),
  slidingWall: moved(6, WALL, thing => {
    const metres = thing.half[0] * 2 * 0.95
    travel(
      thing,
      [metres, 0, 0],
      [
        [0, 0],
        [0.5, 0.03],
        [0.8, 0.03],
        [6, 1],
      ],
    )
    thing.draft.event(5.9, 'WallClosed')
  }),
  hatchOpen: moved(1.6, HATCH, thing => {
    hinge(thing, [0, 0, -thing.half[2]], 0, 0, -110, { ease: easeOut })
  }),
  leverFlip: moved(0.6, LEVER, thing => {
    const { draft } = thing
    const pivot: Vec3 = [0, -thing.half[1], 0]
    hinge(thing, pivot, 0, -40, 40, { until: 0.3, ease: easeIn })
    hingeKey(thing, 0.44, pivot, 0, 33)
    hingeKey(thing, 0.6, pivot, 0, 40)
    draft.event(0.3, 'LeverPulled')
  }),
  spin: moved(4, PICKUP, thing => spin(thing, 'ry', 1), { loop: true }),
  spinFast: moved(1, PICKUP, thing => spin(thing, 'ry', 2), { loop: true }),
  windmill: moved(10, ROTOR, thing => spin(thing, 'rz', 1), { loop: true }),
  sawBlade: moved(
    4,
    SAW,
    thing => {
      spin(thing, 'ry', 12)
      const metres = Math.max(3, thing.half[0] * 4)
      travel(
        thing,
        [metres, 0, 0],
        [
          [0, 0],
          [2, 1],
          [4, 0],
        ],
      )
    },
    { loop: true },
  ),
  floatBob: moved(3, PICKUP, thing => bob(thing, 0.18), { loop: true }),
  pickupSpin: moved(
    3,
    PICKUP,
    thing => {
      spin(thing, 'ry', 1)
      bob(thing, 0.12)
    },
    { loop: true },
  ),
  pendulum: moved(
    3,
    BLADE,
    thing => {
      const { draft } = thing
      const pivot: Vec3 = [0, thing.half[1] * 2.2, 0]
      draft.sweep(0, draft.end, 28, (share, at) => {
        hingeKey(thing, at, pivot, 2, 38 * wave(share))
      })
    },
    { loop: true },
  ),
  bladeSwing: moved(
    1.6,
    BLADE,
    thing => {
      const { draft } = thing
      const pivot: Vec3 = [0, thing.half[1] * 2.2, 0]
      draft.sweep(0, draft.end, 24, (share, at) => {
        hingeKey(thing, at, pivot, 2, 70 * wave(share))
      })
    },
    { loop: true },
  ),
  popIn: moved(0.6, PICKUP, thing => {
    // Never quite nothing: a scale of 0 has no inverse for the engine's normals.
    scaleKey(thing, 0, 0.001)
    scaleKey(thing, 0.28, 1.18)
    scaleKey(thing, 0.44, 0.94)
    scaleKey(thing, 0.6, 1)
  }),
  popOut: moved(0.4, PICKUP, thing => {
    const { draft, actor } = thing
    scaleKey(thing, 0, 1)
    scaleKey(thing, 0.12, 1.15)
    scaleKey(thing, 0.36, 0.001)
    draft.key(actor, VISIBLE, 0, [1])
    draft.key(actor, VISIBLE, 0.36, [0])
  }),
  scalePulse: moved(
    1,
    PICKUP,
    thing => {
      scaleKey(thing, 0, 1)
      scaleKey(thing, 0.48, 1.14)
      scaleKey(thing, 1, 1)
    },
    { loop: true },
  ),
  jellyWobble: moved(1.2, BALL, thing => {
    const { draft } = thing
    draft.sweep(0, draft.end, 14, (share, at) => {
      const stretch = 0.28 * (1 - share) * wave(share, 2.5)
      scaleKey(thing, at, [1 - stretch / 2, 1 + stretch, 1 - stretch / 2])
    })
  }),
  colorPulse: cue(
    1.6,
    draft => {
      const actor = draft.mesh(PICKUP)
      const own = actor.material.color
      draft.colour(actor, MATERIAL_COLOR, 0, own)
      draft.colour(actor, MATERIAL_COLOR, 0.8, blend('#ffffff', own, 0.7))
      draft.colour(actor, MATERIAL_COLOR, 1.6, own)
    },
    { loop: true },
  ),
  colorCycle: cue(
    6,
    draft => {
      const actor = draft.mesh(PICKUP)
      for (const [at, colour] of [
        [0, '#ff2d2d'],
        [1, '#ffb02d'],
        [2, '#f2ff2d'],
        [3, '#2dff6a'],
        [4, '#2d9bff'],
        [5, '#b62dff'],
        [6, '#ff2d2d'],
      ] satisfies [number, string][])
        draft.colour(actor, MATERIAL_COLOR, at, colour, 'linear')
    },
    { loop: true },
  ),
  damageFlash: cue(0.4, draft => {
    const actor = draft.mesh(BALL)
    const own = actor.material.color
    draft.colour(actor, MATERIAL_COLOR, 0, own)
    draft.colour(actor, MATERIAL_COLOR, 0.08, '#ff2a1a')
    draft.colour(actor, MATERIAL_COLOR, 0.4, own)
  }),
  blink: moved(
    1,
    PICKUP,
    ({ draft, actor }) => {
      draft.key(actor, VISIBLE, 0, [1])
      draft.key(actor, VISIBLE, 0.48, [0])
    },
    { loop: true },
  ),
  conveyorSlide: moved(
    4,
    PICKUP,
    thing => {
      const metres = Math.max(6, thing.half[0] * 6)
      // At a steady pace; the loop puts it back at the belt's start.
      travel(
        thing,
        [metres, 0, 0],
        [
          [0, 0],
          [4, 1],
        ],
        'linear',
      )
    },
    { loop: true },
  ),
  spikeTrap: moved(
    4,
    SPIKES,
    thing => {
      const { draft, actor } = thing
      const { py } = ownChannels(actor)
      const down = py - thing.half[1] * 2
      for (const [at, height] of [
        [0, down],
        [1.5, down],
        [1.6, py],
        [2.6, py],
        [3.6, down],
        [4, down],
      ] satisfies [number, number][])
        draft.transform(actor, at, { py: height }, 'linear')
      draft.event(1.6, 'TrapFired')
    },
    { loop: true },
  ),
  crusher: moved(
    5,
    CRUSHER,
    thing => {
      const { draft, actor } = thing
      const { py } = ownChannels(actor)
      const low = py - Math.max(2, thing.half[1] * 4)
      for (const [at, height] of [
        [0, py],
        [1, py],
        [1.2, low],
        [2.2, low],
        [5, py],
      ] satisfies [number, number][])
        draft.transform(actor, at, { py: height }, 'linear')
      draft.event(1.2, 'CrusherSlam')
    },
    { loop: true },
  ),
  bounce: moved(3.4, BALL, thing => bouncing(thing, 3, 4)),
  dropIn: moved(2.2, PICKUP, thing => bouncing(thing, 4, 1)),
  rattle: moved(
    1,
    PICKUP,
    ({ draft, actor }) =>
      shake(draft, actor, 0, draft.end, {
        seed: 91,
        rate: 22,
        metres: 0.02,
        degrees: 2,
      }),
    { loop: true },
  ),
  boulderRoll: moved(5, BOULDER, thing => {
    const { draft, actor } = thing
    const { pz, rx } = ownChannels(actor)
    const metres = 30
    const radius = Math.max(thing.half[1], 0.1)
    draft.sweep(0, draft.end, 16, (share, at) => {
      // Gathers speed as it goes; the turn matches the way, so it never slips.
      const way = metres * share * share
      draft.transform(actor, at, { pz: pz + way, rx: rx + ((way / radius) * 180) / Math.PI })
    })
  }),
} satisfies Recipes
