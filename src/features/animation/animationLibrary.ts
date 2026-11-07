import { z } from 'zod'
import {
  ANIMATION_GRAPH_VERSION,
  type AnimationCondition,
  type AnimationGraph,
  type AnimationState,
  type AnimationTransition,
} from '@shared/domain/animationGraph'
import { animationGraphPreset, bundled as clip } from '@shared/domain/animationPresets'
import type { ClipSource } from '@shared/domain/sceneModel'
import { familiesFrom, idsOf, mergedFamilies, type IdIn } from '@/model/templateFamily'

/**
 * What `animationGraph.create` starts from: ADS's `character` graph, and the graphs made of the same
 * pieces. Every clip is one of the library the app serves (`public/animations`, what a `bundled`
 * source plays; the Hero carries its five itself, the others are retargeted onto it), and a condition
 * reads only what the character controller publishes (`BUILT_IN_PARAMETERS`), so these conditions
 * answer only on a model under the Player Start. A graph with no condition plays on any character.
 *
 * Left out on purpose: `TurnLeft`, `TurnRight` and `TurnAround`. They turn the hips 90° and 180°
 * while a state's clip plays in place, so a body would snap back when the clip ends.
 */

/** The preset's own layer: its thresholds and paces are read from it, never typed a second time. */
const CHARACTER = animationGraphPreset('character')
const STATES = CHARACTER.layers[0]?.states ?? []
const WAYS = CHARACTER.layers[0]?.transitions ?? []

function stateOf(id: string): AnimationState {
  const state = STATES.find(one => one.id === id)
  if (!state) throw new Error(`The character graph has no state ${id}`)
  return state
}

function wayInto(to: string): AnimationTransition {
  const way = WAYS.find(one => one.to === to)
  if (!way) throw new Error(`The character graph has no way into ${to}`)
  return way
}

const IDLE = stateOf('idle')
const WALK = stateOf('walk')
const JUMP = stateOf('jump')
const WAY_TO_IDLE = wayInto('idle')
const WAY_TO_JUMP = wayInto('jump')

/** A way into walking that holds whichever way the body walks, for a graph with no side steps. */
const WAY_TO_WALK: AnimationTransition = {
  ...wayInto('walk'),
  when: wayInto('walk').when.filter(condition => condition.param !== 'strafe'),
}

/** Metres a second the `Walk` clip plays at its own timing: the preset's `speed` is its inverse. */
const WALK_PACE = 1 / WALK.speed

/** A graph without its id, which `animationGraphTemplate` stamps from the template's own. */
const machine = (
  states: readonly AnimationState[],
  transitions: readonly AnimationTransition[] = [],
): Omit<AnimationGraph, 'id'> => ({
  version: ANIMATION_GRAPH_VERSION,
  parameters: [],
  layers: [{ id: 'base', part: 'all', initial: states[0]?.id ?? '', states, transitions }],
})

/** A state's clip played to `exitTime` and followed by the next, with no condition at all. */
const after = (from: string, to: string): AnimationTransition => ({
  from,
  to,
  fade: 0.4,
  when: [],
  exitTime: 0.95,
  priority: 0,
})

/** Metres a second past which a jump is the running one: a brisk walk is about 2. */
const RUNNING = 2

const RUNNING_JUMP = clip('runningJump', 'RunningJump', { loop: false })

const WAY_TO_RUNNING_JUMP: AnimationTransition = {
  from: '',
  to: 'runningJump',
  fade: 0.05,
  when: [...WAY_TO_JUMP.when, { param: 'speed', op: '>', value: RUNNING }],
  // Above the plain jump's: both are open on the step the ground is left.
  priority: WAY_TO_JUMP.priority + 1,
}

/** Seconds in the air before a body that walked off a ledge counts as falling: not a kerb's. */
const FALLING_AFTER = 0.25

const FALLING: readonly AnimationCondition[] = [
  { param: 'grounded', op: '==', value: false },
  { param: 'airborne', op: '>', value: FALLING_AFTER },
]

/** From each state on the ground by name: an any-state way would restart a jump in its descent. */
const WAYS_OFF_A_LEDGE: readonly AnimationTransition[] = STATES.filter(
  state => state.id !== JUMP.id,
).map(state => ({ from: state.id, to: JUMP.id, fade: 0.2, when: FALLING, priority: 5 }))

/**
 * Where each foot lands, as a share of the clip, measured on the Hero's own clips: the moment it
 * comes back within 4.5 cm of its lowest after its swing. The Walk, StrafeLeft and StrafeRight clips.
 */
const FOOTFALLS: Readonly<Record<string, readonly [number, number]>> = {
  walk: [0.12, 0.59],
  stepLeft: [0.09, 0.59],
  stepRight: [0.08, 0.55],
}

/** The event scripts hear with `game.on`, once per foot. */
const FOOTSTEP = 'footstep'

function withFootsteps(state: AnimationState): AnimationState {
  const falls = FOOTFALLS[state.id]
  if (!falls) return state
  const [left, right] = falls
  return {
    ...state,
    events: [
      { id: 'left', at: left, name: FOOTSTEP },
      { id: 'right', at: right, name: FOOTSTEP },
    ],
  }
}

const STRAFE_LEFT: ClipSource = { kind: 'bundled', name: 'StrafeLeft' }
const STRAFE_RIGHT: ClipSource = { kind: 'bundled', name: 'StrafeRight' }
const WALKING: ClipSource = { kind: 'bundled', name: 'Walk' }

/** A walk's clips laid along the sideways speed. */
const STRAFE_BLEND: AnimationState = {
  ...WALK,
  id: 'move',
  blend: {
    param: 'strafe',
    samples: [
      { at: -WALK_PACE, source: STRAFE_LEFT },
      { at: 0, source: WALKING },
      { at: WALK_PACE, source: STRAFE_RIGHT },
    ],
  },
}

/** The same clips laid along the two speeds of the ground. */
const DIRECTIONAL_BLEND: AnimationState = {
  ...WALK,
  id: 'move',
  blend: {
    param: 'strafe',
    paramY: 'forward',
    samples: [
      { at: -WALK_PACE, atY: 0, source: STRAFE_LEFT },
      { at: WALK_PACE, atY: 0, source: STRAFE_RIGHT },
      { at: 0, atY: WALK_PACE, source: WALKING },
    ],
  },
}

const WAY_TO_MOVE: AnimationTransition = { ...WAY_TO_WALK, to: 'move' }

/**
 * Named ways only: the start and the stop must be left at their own moment. `WalkStart` stands still
 * for its first fifth and walks steadily by 0.7; `WalkStop` has stopped by 0.7. Moving or standing
 * again cuts either one short, so a nervous player is never held for their three seconds.
 */
function startingAndStopping(): Omit<AnimationGraph, 'id'> {
  const moving = WAY_TO_WALK.when
  const standing = WAY_TO_IDLE.when
  const way = (
    from: string,
    to: string,
    when: readonly AnimationCondition[],
    exitTime?: number,
  ): AnimationTransition => ({
    from,
    to,
    fade: 0.25,
    when,
    priority: exitTime === undefined ? 0 : 1,
    ...(exitTime === undefined ? {} : { exitTime }),
  })
  return machine(
    [
      IDLE,
      clip('start', 'WalkStart', { loop: false }),
      WALK,
      clip('stop', 'WalkStop', { loop: false }),
    ],
    [
      way('idle', 'start', moving),
      way('start', 'idle', standing),
      way('start', 'walk', moving, 0.7),
      way('walk', 'stop', standing),
      way('stop', 'walk', moving),
      way('stop', 'idle', standing, 0.7),
    ],
  )
}

const FAMILIES = {
  essentials: {
    character: CHARACTER,
  },
  loops: {
    idleOnly: machine([IDLE]),
    idleBreathing: machine([clip('idle', 'IdleBreathing')]),
    idleBriefcase: machine([clip('idle', 'IdleBriefcase')]),
    idleHappy: machine([clip('idle', 'IdleHappy')]),
    idleSad: machine([clip('idle', 'IdleSad')]),
    idleShift: machine([clip('idle', 'IdleShift')]),
    idleVariety: machine(
      [
        clip('idle', 'Idle', { loop: false }),
        clip('shift', 'IdleShift', { loop: false }),
        clip('breathe', 'IdleBreathing', { loop: false }),
      ],
      [after('idle', 'shift'), after('shift', 'breathe'), after('breathe', 'idle')],
    ),
    walkOnly: machine([clip('walk', 'Walk')]),
    jumpOnly: machine([clip('jump', 'Jump')]),
  },
  locomotion: {
    idleWalk: machine([IDLE, WALK], [WAY_TO_IDLE, WAY_TO_WALK]),
    idleWalkStrafe: machine(
      STATES.filter(state => state.id !== JUMP.id),
      WAYS.filter(way => way.to !== JUMP.id),
    ),
    idleWalkJump: machine([IDLE, WALK, JUMP], [WAY_TO_IDLE, WAY_TO_WALK, WAY_TO_JUMP]),
    walkStartStop: startingAndStopping(),
    runningJump: machine([...STATES, RUNNING_JUMP], [...WAYS, WAY_TO_RUNNING_JUMP]),
  },
  blends: {
    strafeBlend: machine([IDLE, STRAFE_BLEND], [WAY_TO_IDLE, WAY_TO_MOVE]),
    directionalBlend: machine(
      [IDLE, DIRECTIONAL_BLEND, JUMP],
      [WAY_TO_IDLE, WAY_TO_MOVE, WAY_TO_JUMP],
    ),
  },
  reactions: {
    footsteps: machine(STATES.map(withFootsteps), WAYS),
    ledgeFall: machine(STATES, [...WAYS, ...WAYS_OFF_A_LEDGE]),
    completeCharacter: machine(
      [...STATES.map(withFootsteps), RUNNING_JUMP],
      [...WAYS, WAY_TO_RUNNING_JUMP, ...WAYS_OFF_A_LEDGE],
    ),
  },
} satisfies Record<string, Record<string, Omit<AnimationGraph, 'id'>>>

const GRAPHS: Record<IdIn<typeof FAMILIES>, Omit<AnimationGraph, 'id'>> = mergedFamilies(FAMILIES)

export type AnimationGraphTemplate = IdIn<typeof FAMILIES>
export const ANIMATION_GRAPH_TEMPLATES = idsOf(GRAPHS)
export const AnimationGraphTemplate = z.enum(ANIMATION_GRAPH_TEMPLATES)

export const ANIMATION_FAMILIES = familiesFrom(FAMILIES)

/** A fresh copy of the template's graph: nothing shared with the next one made. */
export const animationGraphTemplate = (template: AnimationGraphTemplate): AnimationGraph =>
  structuredClone({ ...GRAPHS[template], id: template })
