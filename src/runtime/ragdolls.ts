import type {
  LoadedModel,
  Object3D,
  Ragdoll,
  RagdollAsset,
  RagdollEvent,
  RagdollMode,
  RagdollReflexes,
} from 'trillion3d'
import type { ActorOf } from '@/model/level'
import { physicsAssetOf, type PhysicsAsset } from '@/model/physicsAsset'
import { messageOf } from '@shared/guards'
import type { ScriptLog } from './scripting'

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
  hit(point: readonly number[], impulse: readonly number[]): void
}

/**
 * A physics asset's parts as the engine takes them. Its roles and sides are the file's words: the
 * engine checks every one before it makes or swaps a ragdoll (`model.ragdoll`, `setAsset`),
 * refusing an asset whole, so nothing it does not hold is ever simulated.
 */
export const ragdollAssetOf = (asset: PhysicsAsset): RagdollAsset =>
  // Narrowed by the engine's own check at each use, as the comment above says.
  ({ parts: asset.parts }) as RagdollAsset

/** The compiled model `scene.load` hung under an actor's group, once it has. */
function modelIn(group: Object3D): LoadedModel | null {
  for (const child of group.children)
    if ('ragdoll' in child && typeof child.ragdoll === 'function' && 'skeleton' in child)
      // A child with the loaded model's `ragdoll` and `skeleton`: the LoadedModel itself.
      return child as LoadedModel
  return null
}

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
    hit(point, impulse) {
      // A part the animation moves takes no push: a hit wakes its muscles first, as a person
      // struck reacts rather than shrugging it off.
      if (ragdoll.mode === 'animated') ragdoll.mode = 'active'
      ragdoll.hit(xyz(point), xyz(impulse))
    },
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
