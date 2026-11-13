import { z } from 'zod'
import { BODY_PARTS, WHOLE_BODY, type BodyPart } from './humanoid'
import {
  CLIP_SPEED,
  isClipIndex,
  MAX_CLIP_FADE,
  ROOT_MOTIONS,
  type ClipSource,
  type RootMotion,
} from './sceneModel'

/**
 * AI Desktop Studio's animation graph (`shared/domain/animationGraph.ts`): what a `.anim.json`
 * holds, and the reader that refuses one the runtime could not play.
 *
 * 🛑 ONE schema, read by everything that touches the format: the editor's documents and actions,
 * and the game's animator (`runtime/animator.ts`). ADS writes the same rules as hand-made guards;
 * here they are zod, so an agent is handed them as the JSON schema of the action it calls — and
 * every refusal keeps ADS's words, which its suite reads.
 */

export const ANIMATION_GRAPH_VERSION = 1
export const ANIMATION_GRAPH_EXTENSION = '.anim.json'

/**
 * What a body is doing, published by the runtime on every step and readable by any condition.
 *
 * 🛑 They are what makes a shipped graph walk a character with nothing written by hand — a graph
 * declaring none of its own still has all of these to branch on. A parameter of the author's may
 * not take one of these names: which of the two a condition meant would be unanswerable.
 */
type BuiltInParameter =
  'speed' | 'forward' | 'strafe' | 'grounded' | 'airborne' | 'verticalSpeed' | 'jumped' | 'turning'

export const BUILT_IN_PARAMETERS: Readonly<Record<BuiltInParameter, AnimationParameterKind>> = {
  /** Metres a second over the ground, whichever way the body is facing. */
  speed: 'number',
  /** Metres a second along the body's own heading, negative walking backwards. */
  forward: 'number',
  /** Metres a second across it, positive to the body's right. */
  strafe: 'number',
  grounded: 'boolean',
  /** Seconds since the ground was left, and zero while it is underfoot. */
  airborne: 'number',
  verticalSpeed: 'number',
  /** True on the single step a jump leaves the ground. */
  jumped: 'boolean',
  /** Radians a second the body is turning by, positive to its left. */
  turning: 'number',
}

export const AnimationParameterKind = z.enum(['number', 'boolean'])
export type AnimationParameterKind = z.infer<typeof AnimationParameterKind>

export const ANIMATION_PARAMETER_KINDS = AnimationParameterKind.options

export type AnimationParameter = { id: string; kind: AnimationParameterKind }

/**
 * A moment inside a clip that puts an event on the bus — a footstep, the frame a blow lands on.
 *
 * `at` is a FRACTION of the clip and never a time: the same marker then holds when the state is
 * played slower, and a clip swapped for a longer one keeps its footfalls where they were.
 */
type AnimationMarker = { id: string; at: number; name: string }

/**
 * One thing the body can be doing, and the clip it looks like.
 *
 * `speedFrom` names the parameter whose value MULTIPLIES `speed`, which is what keeps a walk
 * cycle under a body that walks at a pace the scene decides. Absent, `speed` stands alone.
 */
export type AnimationState = {
  id: string
  source: ClipSource
  loop: boolean
  speed: number
  speedFrom?: string
  rootMotion: RootMotion
  part?: BodyPart
  events?: readonly AnimationMarker[]
  blend?: AnimationBlend1D
}

/**
 * A Blend Space 1D, as a state: clips laid along one number parameter — a walk at 1.4 m/s,
 * a run at 4 — the two around the parameter's value mixed by how near each stands. Their clocks
 * run as one fraction of a cycle, so the feet of a walk and a run land together.
 *
 * With `paramY`, a Blend Space 2D: each clip at a point of two parameters — a strafe left,
 * a walk forward, a run — every clip counting by how near the reading stands to it.
 *
 * The editor's own addition to the format: AI Desktop Studio reads no `blend` and plays the
 * state's `source`, which is why a blended state keeps one.
 */
export type AnimationBlend1D = {
  param: string
  /** The second parameter of a Blend Space 2D; absent, the blend is 1D. */
  paramY?: string
  samples: readonly AnimationBlendSample[]
}

/** A clip of the blend at `at` along `param` — and `atY` along `paramY` in 2D. */
export type AnimationBlendSample = { at: number; atY?: number; source: ClipSource }

type ConditionOperator = '>' | '>=' | '<' | '<=' | '==' | '!='

export const CONDITION_OPERATORS: readonly ConditionOperator[] = ['>', '>=', '<', '<=', '==', '!=']

/**
 * 🛑 Declarative, never an expression: this is read by the RUNTIME, which has no sandbox to
 * evaluate one in and must stay replayable step for step.
 */
export type AnimationCondition = {
  param: string
  op: ConditionOperator
  value: number | boolean
}

/**
 * One way out of a state. `from` empty means ANY state — the « Any State » of a graph, which is
 * how a jump interrupts whatever was playing.
 *
 * `exitTime` is a fraction of the clip before which the way out is refused: it is what makes a
 * landing finish rather than being cut off the instant the sticks move again.
 */
export type AnimationTransition = {
  from: string
  to: string
  fade: number
  when: readonly AnimationCondition[]
  exitTime?: number
  priority: number
}

/** One state machine. Several stack one day; this version plays the first and refuses a second. */
export type AnimationLayer = {
  id: string
  part: BodyPart
  initial: string
  states: readonly AnimationState[]
  transitions: readonly AnimationTransition[]
}

export type AnimationGraph = {
  version: number
  id: string
  parameters: readonly AnimationParameter[]
  layers: readonly AnimationLayer[]
}

const named = (what: string) =>
  z.string({ error: `${what} is required` }).min(1, `${what} is required`)

const bounded = (low: number, high: number, what: string) =>
  z
    .number({ error: `${what} must be between ${low} and ${high}` })
    .min(low, `${what} must be between ${low} and ${high}`)
    .max(high, `${what} must be between ${low} and ${high}`)

const fraction = (what: string) => bounded(0, 1, what)

const ClipIndex = z
  .number({ error: 'invalid clip index' })
  .refine(isClipIndex, 'invalid clip index')

const ClipSourceSchema = z.discriminatedUnion(
  'kind',
  [
    z.object({ kind: z.literal('embedded'), name: named('clip source name') }),
    z.object({
      kind: z.literal('bundled'),
      name: named('clip source name'),
      clipIndex: ClipIndex.optional(),
    }),
    z.object({
      kind: z.literal('asset'),
      assetId: named('clip source assetId'),
      name: named('clip source name'),
      clipIndex: ClipIndex.optional(),
    }),
  ],
  { error: 'invalid clip source kind' },
)

const BodyPartSchema = z.enum(BODY_PARTS, { error: 'invalid body part' })

const Marker = z.object({
  id: named('animation event id'),
  at: fraction('animation event position'),
  name: named('animation event name'),
})

/** One state as a file holds it — what an action adding one is handed. */
export const AnimationStateFile = z.object({
  id: named('animation state id'),
  source: ClipSourceSchema,
  loop: z.boolean().default(true),
  speed: bounded(CLIP_SPEED.min, CLIP_SPEED.max, 'animation speed').default(1),
  speedFrom: z.string().optional(),
  // 🛑 `inPlace` and not `auto`: the character controller walks the body, and a clip left free to
  // travel moves it a second time.
  rootMotion: z.enum(ROOT_MOTIONS, { error: 'invalid root motion' }).default('inPlace'),
  part: BodyPartSchema.optional(),
  events: z.array(Marker).optional(),
  blend: z
    .object({
      param: named('animation blend parameter'),
      paramY: named('animation blend parameter').optional(),
      samples: z
        .array(z.object({ at: z.number(), atY: z.number().optional(), source: ClipSourceSchema }))
        .min(2, 'an animation blend lays at least two clips'),
    })
    .optional(),
})

const ConditionSchema = z.object({
  param: z.string(),
  op: z.enum(CONDITION_OPERATORS, { error: 'invalid animation condition operator' }),
  value: z.union([z.number(), z.boolean()]),
})

/** One way out as a file holds it — what an action adding one is handed. */
export const AnimationTransitionFile = z.object({
  // Empty is « from any state », which is a value and not an omission — see the type.
  from: z.string().default(''),
  to: z.string({ error: 'animation transition needs a to' }),
  fade: bounded(0, MAX_CLIP_FADE, 'animation fade').default(0),
  when: z.array(ConditionSchema).default([]),
  exitTime: fraction('animation exitTime').optional(),
  priority: bounded(-1000, 1000, 'animation priority').default(0),
})

const LayerSchema = z.object({
  id: named('animation layer id'),
  part: BodyPartSchema.default(WHOLE_BODY),
  initial: z.string({ error: 'an animation layer opens on one of its own states' }),
  states: z.array(AnimationStateFile).min(1, 'an animation layer holds at least one state'),
  transitions: z.array(AnimationTransitionFile).default([]),
})

type Issue = { message: string; path: (string | number)[] }

/** Every name a condition may stand on, and what it holds — the built-ins under the author's. */
function parameterKinds(
  declared: readonly AnimationParameter[],
  refuse: (issue: Issue) => void,
): ReadonlyMap<string, AnimationParameterKind> {
  const kinds = new Map<string, AnimationParameterKind>(Object.entries(BUILT_IN_PARAMETERS))
  declared.forEach((one, at) => {
    if (kinds.has(one.id))
      refuse({ message: `${one.id} is a built-in animation parameter`, path: ['parameters', at] })
    kinds.set(one.id, one.kind)
  })
  return kinds
}

function unique(ids: readonly string[]): boolean {
  return new Set(ids).size === ids.length
}

/** What a layer says of its own states, its parameters and its ways out, checked together. */
function checkLayer(
  layer: AnimationLayer,
  kinds: ReadonlyMap<string, AnimationParameterKind>,
  refuse: (issue: Issue) => void,
): void {
  const at = ['layers', 0]
  const ids = new Set(layer.states.map(one => one.id))
  if (ids.size !== layer.states.length)
    refuse({ message: 'animation state ids must be unique', path: [...at, 'states'] })
  if (!ids.has(layer.initial))
    refuse({
      message: 'an animation layer opens on one of its own states',
      path: [...at, 'initial'],
    })

  layer.states.forEach((state, index) => {
    const path = [...at, 'states', index]
    if (state.speedFrom !== undefined && kinds.get(state.speedFrom) !== 'number')
      refuse({ message: 'speedFrom must name a number parameter', path: [...path, 'speedFrom'] })
    if (state.events && !unique(state.events.map(one => one.id)))
      refuse({ message: 'animation event ids must be unique', path: [...path, 'events'] })
    if (state.blend)
      checkBlend(state.blend, kinds, issue =>
        refuse({ ...issue, path: [...path, 'blend', ...issue.path] }),
      )
  })

  layer.transitions.forEach((transition, index) => {
    const path = [...at, 'transitions', index]
    if (transition.from !== '' && !ids.has(transition.from))
      refuse({ message: `unknown animation state ${transition.from}`, path: [...path, 'from'] })
    if (!ids.has(transition.to))
      refuse({ message: 'animation transition needs a to', path: [...path, 'to'] })
    // A way out on neither a condition nor a moment would be taken on the state's first step, and
    // the state it leaves would never be seen at all.
    if (transition.when.length === 0 && transition.exitTime === undefined)
      refuse({ message: 'an animation transition needs a condition or an exitTime', path })
    transition.when.forEach((condition, which) =>
      checkCondition(condition, kinds, issue =>
        refuse({ ...issue, path: [...path, 'when', which, ...issue.path] }),
      ),
    )
  })
}

/**
 * A 1D blend lays its clips along a number, each at its own value, in rising order; a 2D blend at
 * points of two numbers, three at least, never two at one point.
 */
function checkBlend(
  blend: AnimationBlend1D,
  kinds: ReadonlyMap<string, AnimationParameterKind>,
  refuse: (issue: Issue) => void,
): void {
  if (kinds.get(blend.param) !== 'number')
    refuse({ message: 'an animation blend follows a number parameter', path: ['param'] })
  if (blend.paramY !== undefined) {
    if (kinds.get(blend.paramY) !== 'number')
      refuse({ message: 'an animation blend follows a number parameter', path: ['paramY'] })
    if (blend.samples.length < 3)
      refuse({ message: 'a 2D animation blend lays at least three clips', path: ['samples'] })
    const points = blend.samples.map(sample => `${sample.at},${sample.atY ?? 0}`)
    if (new Set(points).size !== points.length)
      refuse({ message: 'two clips of a 2D animation blend share one point', path: ['samples'] })
    return
  }
  const values = blend.samples.map(sample => sample.at)
  if (values.some((value, at) => at > 0 && value <= (values[at - 1] ?? value)))
    refuse({ message: 'animation blend samples rise along the parameter', path: ['samples'] })
}

function checkCondition(
  condition: AnimationCondition,
  kinds: ReadonlyMap<string, AnimationParameterKind>,
  refuse: (issue: Issue) => void,
): void {
  const { param } = condition
  const kind = kinds.get(param)
  if (!kind) return refuse({ message: `unknown animation parameter ${param}`, path: ['param'] })

  if (kind === 'boolean') {
    // 🛑 An ordering on a switch answers whatever `false < true` happens to mean, and nobody
    // reading the file could say which way it went.
    if (condition.op !== '==' && condition.op !== '!=')
      refuse({ message: `${param} is a switch and compares by == or !=`, path: ['op'] })
    if (typeof condition.value !== 'boolean')
      refuse({ message: `${param} compares against a switch`, path: ['value'] })
    return
  }

  if (typeof condition.value !== 'number')
    refuse({ message: `${param} compares against a number`, path: ['value'] })
}

/**
 * A `.anim.json` as the runtime plays it, every default filled in. What an action takes, what a
 * document saves, and what the animator reads.
 */
export const AnimationGraphFile = z
  .object({
    version: z.literal(ANIMATION_GRAPH_VERSION, { error: 'unsupported animation graph version' }),
    id: named('animation graph id'),
    parameters: z.array(
      z.object({
        id: named('animation parameter id'),
        kind: z.enum(ANIMATION_PARAMETER_KINDS, { error: 'invalid animation parameter kind' }),
      }),
      { error: 'animation parameters must be an array' },
    ),
    // One layer, and the refusal is named: a second one would be played by nothing, and a graph
    // silently missing half of what it says is worse than one that will not open.
    layers: z
      .array(LayerSchema, { error: 'animation layers must be an array' })
      .length(1, 'an animation graph holds exactly one layer'),
  })
  .superRefine((graph, context) => {
    const refuse = (issue: Issue): void => context.addIssue({ code: 'custom', ...issue })
    if (!unique(graph.parameters.map(one => one.id)))
      refuse({ message: 'animation parameter ids must be unique', path: ['parameters'] })
    const kinds = parameterKinds(graph.parameters, refuse)
    const [layer] = graph.layers
    if (layer) checkLayer(layer, kinds, refuse)
  })

/** The reader that REFUSES: a file a person can be told about, in the words ADS uses. */
export function animationGraphOf(value: unknown): AnimationGraph {
  const read = AnimationGraphFile.safeParse(value)
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return read.data
}
