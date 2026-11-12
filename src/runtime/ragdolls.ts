import type {
  Object3D,
  Ragdoll,
  RagdollActName,
  RagdollActOptions,
  RagdollAsset,
  RagdollBehaviourId,
  RagdollEvent,
  RagdollGrabOptions,
  RagdollMode,
  RagdollPerformParams,
  RagdollReflexes,
  RagdollShotReactions,
  RagdollState,
  RagdollTuning,
  RagdollTuningPatch,
} from 'trillion3d'
import type { ActorOf } from '@/model/level'
import { physicsAssetOf, type PhysicsAsset } from '@/model/physicsAsset'
import { isVector3 } from '@shared/domain/propertySpec'
import { messageOf } from '@shared/guards'
import type { ScriptLog } from './scripting'
import { modelIn } from './actors'

/** What `self.ragdoll` drives (`game.d.ts`, `RagdollHandle`). */
export type RagdollControl = {
  mode: RagdollMode
  strength: number
  hold: number
  /** Live: a field written here is the body's at once. */
  readonly reflexes: RagdollReflexes
  readonly fallen: boolean
  readonly settled: boolean
  fall(): void
  recover(seconds?: number): void
  /** The rank of the part struck. */
  hit(point: readonly number[], impulse: readonly number[], part?: number): number
  shot(
    point: readonly number[],
    impulse: readonly number[],
    reactions?: Readonly<Record<string, unknown>>,
    part?: number,
  ): number
  act(name: string, options?: Readonly<Record<string, unknown>> | null): void
  acting(name: string): boolean
  perform(id: string, params?: Readonly<Record<string, unknown>>): void
  is(state: string): boolean
  lookAt(point: readonly number[] | null): void
  aim(point: readonly number[] | null, side?: -1 | 0 | 1): void
  grab(point: readonly number[], options?: Readonly<Record<string, unknown>>): void
  release(side?: -1 | 0 | 1): void
  readonly gripping: boolean
  /** Live: read whole, written as a patch of groups (`{ fall: { land: 0.6 } }`). */
  tuning: RagdollTuning
  resetTuning(): void
}

/**
 * A physics asset's parts as the engine takes them. Its roles and sides are the file's words: the
 * engine checks every one before it makes or swaps a ragdoll (`model.ragdoll`, `setAsset`),
 * refusing an asset whole, so nothing it does not hold is ever simulated.
 */
export const ragdollAssetOf = (asset: PhysicsAsset): RagdollAsset =>
  // Narrowed by the engine's own check at each use, as the comment above says.
  ({ parts: asset.parts }) as RagdollAsset

/** What a ragdoll tells, as the game's bus names it: `stumbled` is `RagdollStumbled`. */
const EVENTS: readonly RagdollEvent[] = [
  'stumbled',
  'lostBalance',
  'braced',
  'fallen',
  'settled',
  'gotUp',
]
const busName = (event: RagdollEvent) => `Ragdoll${event[0]?.toUpperCase()}${event.slice(1)}`

const xyz = (value: readonly number[]) => ({ x: value[0] ?? 0, y: value[1] ?? 0, z: value[2] ?? 0 })

/** Whether `value` is a node of the engine's scene, which a script may hand as it is. */
const isNode = (value: unknown): value is Object3D =>
  typeof value === 'object' && value !== null && 'isObject3D' in value && value.isObject3D === true

/** An `object` option as the engine takes it: a node as it is, else the node of the actor a script
 *  names (its handle or its name); an actor not standing is refused as the engine refuses an
 *  option, by its value. */
function engineObject(value: unknown, objectOf: (actor: unknown) => Object3D | null): Object3D {
  if (isNode(value)) return value
  const object = objectOf(value)
  if (!object) throw new TypeError('object names no actor standing in the game')
  return object
}

/**
 * A script's options as the engine takes them, each `[x, y, z]` a point or a way: the engine checks
 * every option (`RangeError` for one an act, a behaviour or a grip does not take) — a point not
 * finite included, by its value, so three numbers of any kind are a point here (`isVector3`).
 */
function engineFields<T>(
  options: Readonly<Record<string, unknown>> | undefined,
  objectOf: (actor: unknown) => Object3D | null,
): T | undefined {
  if (!options) return undefined
  // An `object` left undefined or null is left out, as the engine reads one not given.
  const fields = Object.entries(options).flatMap(([key, value]) =>
    key === 'object' && (value === undefined || value === null)
      ? []
      : [
          [
            key,
            key === 'object'
              ? engineObject(value, objectOf)
              : isVector3(value)
                ? xyz(value)
                : value,
          ],
        ],
  )
  // `as`: the engine's own check of each option, as the comment above says.
  return Object.fromEntries(fields) as T
}

type Held = {
  actor: ActorOf<'model'>
  object: Object3D
  ragdoll: Ragdoll | null
  /** What `self.ragdoll` drives, one object for the ragdoll's life. */
  control: RagdollControl | null
  /** Asked of the engine and not answered yet, or refused: asked no more. */
  asked: boolean
  gone: boolean
  off: (() => void)[]
}

/**
 * The game's ragdolls: every model actor whose Details › Ragdoll is on gets the ragdoll its
 * compile fitted (`model.ragdoll`) once its model has loaded, set as the actor says — its
 * controls and its reflexes — and answers `self.ragdoll`. What it tells goes on the game's bus
 * (`RagdollStumbled` … `RagdollGotUp`).
 */
export function createRagdolls(deps: {
  log: ScriptLog
  /** A project file as the game reads it: a physics asset an actor names. */
  read(path: string): Promise<unknown>
  emit(event: string, data: Record<string, unknown>): void
  /** The node of the actor a script names by handle or by name; null for none standing. */
  objectOf(actor: unknown): Object3D | null
  models: readonly { actor: ActorOf<'model'>; object: Object3D }[]
}) {
  const held = new Map<string, Held>()

  const made = (one: Held, ragdoll: Ragdoll) => {
    if (one.gone) return ragdoll.dispose()
    one.ragdoll = ragdoll
    one.control = control(ragdoll)
    for (const [field, value] of Object.entries(one.actor.ragdoll ?? {}))
      try {
        // Checked against the engine's schema when it was set (`model.setRagdoll`); the
        // engine's own setters refuse what it does not take, a control it no longer has is said.
        if (!(field in ragdoll)) throw new Error('the engine has no such control')
        Reflect.set(ragdoll, field, value)
      } catch (error) {
        deps.log('warning', `${one.actor.name}: ragdoll ${field} (${messageOf(error)})`)
      }
    const actor = one.actor.name
    for (const event of EVENTS)
      one.off.push(ragdoll.on(event, () => deps.emit(busName(event), { actor })))
  }

  /** The bones given back to the animation; a ragdoll answered later goes at once. */
  const release = (one: Held) => {
    one.gone = true
    for (const off of one.off) off()
    one.ragdoll?.dispose()
  }

  const ask = (one: Held) => {
    const model = modelIn(one.object)
    if (!model) return
    one.asked = true
    const path = one.actor.physicsAsset
    const asset = path
      ? deps.read(path).then(file => ragdollAssetOf(physicsAssetOf(file)))
      : Promise.resolve(undefined)
    asset
      .then(own => model.ragdoll(own))
      .then(
        ragdoll => made(one, ragdoll),
        (error: unknown) => {
          const said = messageOf(error)
          // A skinned model compiled before the engine fitted ragdolls carries none.
          const hint = said.includes('carries no ragdoll')
            ? '; a model compiled before the engine fitted ragdolls needs compiling again'
            : ''
          deps.log('warning', `${one.actor.name}: no ragdoll (${said})${hint}`)
        },
      )
  }

  const adopt = (actor: ActorOf<'model'>, object: Object3D) => {
    if (!actor.ragdoll) return () => {}
    const one: Held = {
      actor,
      object,
      ragdoll: null,
      control: null,
      asked: false,
      gone: false,
      off: [],
    }
    held.set(actor.id, one)
    return () => {
      release(one)
      if (held.get(actor.id) === one) held.delete(actor.id)
    }
  }
  for (const { actor, object } of deps.models) adopt(actor, object)

  const control = (ragdoll: Ragdoll): RagdollControl => ({
    get mode() {
      return ragdoll.mode
    },
    set mode(next) {
      ragdoll.mode = next
    },
    get strength() {
      return ragdoll.strength
    },
    set strength(next) {
      ragdoll.strength = next
    },
    get hold() {
      return ragdoll.hold
    },
    set hold(next) {
      ragdoll.hold = next
    },
    get reflexes() {
      return ragdoll.reflexes
    },
    get fallen() {
      return ragdoll.fallen
    },
    get settled() {
      return ragdoll.settled
    },
    fall: () => ragdoll.fall(),
    recover: seconds => ragdoll.recover(seconds),
    hit(point, impulse, part) {
      // A part the animation moves takes no push: a hit wakes its muscles first, as a person
      // struck reacts rather than shrugging it off.
      if (ragdoll.mode === 'animated') ragdoll.mode = 'active'
      return ragdoll.hit(xyz(point), xyz(impulse), part).index
    },
    shot(point, impulse, reactions, part) {
      if (ragdoll.mode === 'animated') ragdoll.mode = 'active'
      // `as`: the engine checks each reaction, a name or a value it lacks refused (`RangeError`).
      const said = reactions as Partial<RagdollShotReactions> | undefined
      return ragdoll.shot(xyz(point), xyz(impulse), said, part).index
    },
    // `as`, here and below: a name the engine lacks is refused by it (`RangeError`).
    act: (name, options) =>
      ragdoll.act(
        name as RagdollActName,
        options === null ? null : engineFields<RagdollActOptions>(options, deps.objectOf),
      ),
    acting: name => ragdoll.acting(name as RagdollActName),
    perform: (id, params) =>
      ragdoll.perform(
        id as RagdollBehaviourId,
        engineFields<RagdollPerformParams>(params, deps.objectOf),
      ),
    is: state => ragdoll.is(state as RagdollState),
    lookAt: point => ragdoll.lookAt(point && xyz(point)),
    aim: (point, side) => ragdoll.aim(point && xyz(point), side),
    grab: (point, options) =>
      ragdoll.grab(xyz(point), engineFields<RagdollGrabOptions>(options, deps.objectOf)),
    release: side => ragdoll.release(side),
    get gripping() {
      return ragdoll.gripping
    },
    get tuning() {
      return ragdoll.tuning
    },
    set tuning(patch) {
      // `as`: written as the engine's patch, each group and value checked by it (`RangeError`).
      ragdoll.tuning = patch as RagdollTuningPatch
    },
    resetTuning: () => ragdoll.resetTuning(),
  })

  return {
    /** One frame: a model that has just loaded is asked for its ragdoll. */
    step() {
      for (const one of held.values()) if (!one.asked) ask(one)
    },
    /** A model the game builds later (a sequence's spawnable); the answer takes it away. */
    adopt,
    /** What `self.ragdoll` drives; null until the model has its ragdoll, and for any other actor. */
    control(id: string): RagdollControl | null {
      return held.get(id)?.control ?? null
    },
    dispose() {
      for (const one of held.values()) release(one)
      held.clear()
    },
  }
}
