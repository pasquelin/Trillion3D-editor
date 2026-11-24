import type {
  Clip,
  Object3D,
  Ragdoll,
  RagdollActName,
  RagdollActOptions,
  RagdollAsset,
  RagdollBehaviourId,
  RagdollEvent,
  RagdollGrabOptions,
  RagdollMode,
  RagdollPartControl,
  RagdollPerformParams,
  RagdollReflexes,
  RagdollShotReactions,
  RagdollState,
  RagdollTuning,
  RagdollTuningPatch,
} from 'trillion3d'
import { sameValues } from '@/helpers/objects'
import type { Actor, ActorOf, JsonValue } from '@/model/level'
import {
  GET_UP_CLIPS,
  keyedParts,
  PARTS,
  ragdollAssetFileOf,
  type RagdollAssetFile,
} from '@/model/ragdollAsset'
import { isVector3 } from '@shared/domain/propertySpec'
import { isPlainRecord, messageOf } from '@shared/guards'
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
 * A ragdoll asset's parts, and the tuning its body changes, as the engine takes them (its tuning
 * under the one each character sets). Its roles and sides are the file's words: the
 * engine checks every one before it makes or swaps a ragdoll (`model.ragdoll`, `setAsset`),
 * refusing an asset whole, so nothing it does not hold is ever simulated.
 */
export const ragdollAssetOf = (asset: RagdollAssetFile): RagdollAsset =>
  // Narrowed by the engine's own check at each use, as the comment above says.
  ({ parts: asset.parts, ...(asset.tuning && { tuning: asset.tuning }) }) as RagdollAsset

/** What a ragdoll tells, as the game's bus names it: `stumbled` is `RagdollStumbled`. */
const busName = (event: RagdollEvent) => `Ragdoll${event[0]?.toUpperCase()}${event.slice(1)}`

/**
 * The event a ragdoll's physics writes only while it is heard (`Ragdoll.on('struck')`: « a ragdoll
 * none hears has none written »), each blow in the buffer the scripts' contacts share: heard only
 * while a script listens to it on the bus. Its schema marks none so (`docs/fr/ecarts-moteur.md`).
 */
const ON_DEMAND: RagdollEvent = 'struck'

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
  const fields: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(options)) {
    // An `object` left undefined or null is left out, as the engine reads one not given.
    if (key === 'object') {
      if (value !== undefined && value !== null) fields[key] = engineObject(value, objectOf)
    } else fields[key] = isVector3(value) ? xyz(value) : value
  }
  // `as`: the engine's own check of each option, as the comment above says.
  return fields as T
}

/** An actor's ragdoll as the level keeps it: its controls, and its families of values. */
type Settings = Readonly<Record<string, JsonValue>>
const NO_SETTINGS: Settings = {}

/**
 * The families a live ragdoll takes as a patch (`ragdoll.tuning = { fall: { land: 0.6 } }`); the
 * engine marks none of them so (`docs/fr/ecarts-moteur.md`).
 */
const FAMILIES: ReadonlySet<string> = new Set(['reflexes', 'damping', 'tuning'])

/**
 * Each part's key (`keyedParts`), in the order of the asset a ragdoll is made of: read once per
 * asset, not at each blow an event tells of a part.
 */
const partKeys = new WeakMap<RagdollAsset, readonly string[]>()
function keysOf(asset: RagdollAsset): readonly string[] {
  const known = partKeys.get(asset)
  if (known) return known
  const keys = keyedParts(asset.parts).map(([key]) => key)
  partKeys.set(asset, keys)
  return keys
}

/**
 * Whether the ragdoll has a control `field`: a setter of that name, on itself or the prototype that
 * first holds the name. A method (`dispose`), a reading with no setter (`fallen`) or an inner field
 * is none — written, a method would be lost to the value, and the ragdoll never given back.
 */
function settable(ragdoll: object, field: string): boolean {
  for (let at: object | null = ragdoll; at; at = Reflect.getPrototypeOf(at)) {
    const own = Reflect.getOwnPropertyDescriptor(at, field)
    if (own) return own.set !== undefined
  }
  return false
}

/** The patch that sets the value at `path` of a family alone (`{ fall: { land: 0.6 } }`). */
const patchAt = (path: readonly string[], value: unknown) =>
  path.reduceRight<unknown>((inner, key) => ({ [key]: inner }), value)

/**
 * The value at `path` of a family as the live ragdoll holds it (`ragdoll.reflexes`, read whole):
 * walked by name, its members being on its prototype; undefined for a name it lacks.
 */
const valueAt = (family: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>(
    (at, key) => (typeof at === 'object' && at !== null ? Reflect.get(at, key) : undefined),
    family,
  )

/**
 * Each value `held` keeps under the family `family`, by its whole name (`tuning.fall.land`), with
 * its path in the family: written alone (`patchAt`), the finest the engine takes, so that one it
 * refuses leaves the others set. Anything but a record is a value of its own.
 */
function valuesOf(family: string, held: JsonValue | undefined) {
  const values = new Map<string, { value: JsonValue; path: readonly string[] }>()
  const walk = (value: JsonValue, path: readonly string[]): void => {
    if (isPlainRecord(value)) {
      for (const [key, inner] of Object.entries(value)) walk(inner, [...path, key])
      return
    }
    values.set([family, ...path].join('.'), { value, path })
  }
  if (held !== undefined) walk(held, [])
  return values
}

/**
 * Each control `held` sets on the parts, by its whole name (`parts.thigh_l.strength`), with its
 * part's key and its name (`RAGDOLL_SCHEMA.partControl`): written whole on its part, a pose or a
 * collision. The parts that are no record, in a scene file written by hand, name no control; a
 * part's entry that is none is left out of them, kept apart by its name (`loose`), to be said.
 */
function partValuesOf(held: JsonValue | undefined) {
  const values = new Map<string, { value: JsonValue; path: readonly [string, string] }>()
  const loose = new Map<string, JsonValue>()
  if (!isPlainRecord(held)) return { values, loose }
  for (const [key, controls] of Object.entries(held))
    if (!isPlainRecord(controls)) loose.set(`${PARTS}.${key}`, controls)
    else
      for (const [name, value] of Object.entries(controls))
        values.set(`${PARTS}.${key}.${name}`, { value, path: [key, name] })
  return { values, loose }
}

type Held = {
  /** The actor as the editor last gave it: what its ragdoll is made from, and what a change while
   *  the game plays is read against. */
  actor: ActorOf<'model'>
  object: Object3D
  ragdoll: Ragdoll | null
  /** What `self.ragdoll` drives, one object for the ragdoll's life. */
  control: RagdollControl | null
  /** Asked of the engine and not answered yet, or refused: asked no more. */
  asked: boolean
  gone: boolean
  off: (() => void)[]
  /** What stops it hearing its blows (`ON_DEMAND`), while a script listens to them. */
  blows: (() => void) | null
  /**
   * Each control and each value of a family the ragdoll took from the actor (`strength`,
   * `tuning.fall.land`), with what it held before: what it takes back, that value alone,
   * once the actor's goes back to its default while the game plays — then forgotten, read anew
   * when the actor sets it again (`docs/fr/ecarts-moteur.md`).
   */
  readonly start: Map<string, unknown>
  /** Bumped by each change of the clips it gets up by: an answer for an older one is dropped. */
  clips: number
}

/**
 * The game's ragdolls: every model actor whose Details › Ragdoll is on gets the ragdoll its
 * compile fitted (`model.ragdoll`) once its model has loaded, set as the actor says — its
 * controls and its families, `reflexes`, `damping`, `tuning`, its parts' own controls and the
 * clips it gets up by —, set again as it is edited while the game plays (`tune`), and answers
 * `self.ragdoll`. Every event it tells goes on the game's bus (`RagdollStumbled` …
 * `RagdollStruck`), with its actor, and the part and the actor that struck where it tells them;
 * its blows only while a script listens to them.
 */
export function createRagdolls(deps: {
  log: ScriptLog
  /** Every event a ragdoll tells, as the engine lists them (`RAGDOLL_EVENTS`, the schema's
   *  `ragdoll.on.event`): one the engine adds reaches the scripts with no change here. */
  events: readonly RagdollEvent[]
  /** A project file as the game reads it: a ragdoll asset an actor names. */
  read(path: string): Promise<unknown>
  /** The engine's clip `clip` names for the model actor `id` — its own, a motion file retargeted
   *  onto it —, once its model has loaded; null for one it cannot have. */
  clipOf(id: string, clip: string): Promise<Clip | null>
  emit(event: string, data: Record<string, unknown>): void
  /** Tells `told` whether a script listens to the bus's `event`, at once while one does, then as
   *  its first listener comes and its last goes (`GameApi.listened`); returns what stops it. */
  listened(event: string, told: (listening: boolean) => void): () => void
  /** The name of the actor standing as `object` — what struck a ragdoll —; null for none. */
  actorNameOf(object: Object3D): string | null
  /** The node of the actor a script names by handle or by name; null for none standing. */
  objectOf(actor: unknown): Object3D | null
  models: readonly { actor: ActorOf<'model'>; object: Object3D }[]
}) {
  const held = new Map<string, Held>()

  const say = (one: Held, name: string, why: string) =>
    deps.log('warning', `${one.actor.name}: ragdoll ${name} (${why})`)

  /**
   * `value` written on `target`'s `field` — the ragdoll's, one of its parts'. Checked against the
   * engine's schema when it was set
   * (`model.setRagdoll`), it may meet another pin of the engine: refused — a name it no longer has,
   * a value past its new bounds, a collision profile it lacks, whatever the error —, it is said by
   * `name` and the rest is still set, as `writeOrNote` goes on; so is a family the ragdoll holds no
   * setter for, which takes nothing without a word (`Reflect.set` false). Whether it was taken.
   */
  const write = (one: Held, target: object, field: string, value: unknown, name = field) => {
    try {
      if (Reflect.set(target, field, value)) return true
      say(one, name, 'the engine takes no value there')
    } catch (error) {
      say(one, name, messageOf(error))
    }
    return false
  }

  /** What the ragdoll held under `key` before the actor set it, written back by `put`, then
   *  forgotten: set again, it is read again, whatever a script set meanwhile. */
  const giveBack = (one: Held, key: string, put: (start: unknown) => void) => {
    if (!one.start.has(key)) return
    put(one.start.get(key))
    one.start.delete(key)
  }

  /** The actor's value under `key`, written by `put`: once taken, what the ragdoll held there
   *  before (`was`) is kept for `giveBack`, unless an earlier value of the actor's kept it. */
  const take = (one: Held, key: string, was: unknown, put: () => boolean) => {
    if (put() && !one.start.has(key)) one.start.set(key, was)
  }

  /** A control the actor's settings `after` give, or take back to its default where absent. */
  const setControl = (one: Held, ragdoll: Ragdoll, field: string, after: Settings) => {
    if (!Object.hasOwn(after, field))
      giveBack(one, field, start => write(one, ragdoll, field, start))
    else if (!settable(ragdoll, field)) say(one, field, 'the engine has no such control')
    else
      take(one, field, Reflect.get(ragdoll, field), () => write(one, ragdoll, field, after[field]))
  }

  /**
   * The family `name`, held `before` then `after`, written value by value: one gone back to its
   * default takes back what the ragdoll held before the actor set it, that value alone — the rest
   * of the family, what a script set in it included, stays as it is.
   */
  const setFamily = (
    one: Held,
    ragdoll: Ragdoll,
    name: string,
    before: JsonValue | undefined,
    after: JsonValue | undefined,
  ) => {
    if (before === after) return
    const was = valuesOf(name, before)
    const now = valuesOf(name, after)
    const changed = [...now].filter(([key, { value }]) => !sameValues(was.get(key)?.value, value))
    // The family read once, before any value is written — those given back included —, and only
    // for a value whose earlier one is not kept yet: the engine copies its tuning whole at the
    // first read after a change — at each step of a drag, else.
    const living: unknown = changed.some(([key]) => !one.start.has(key))
      ? Reflect.get(ragdoll, name)
      : undefined
    for (const [key, { path }] of was)
      if (!now.has(key))
        giveBack(one, key, start => write(one, ragdoll, name, patchAt(path, start), key))
    for (const [key, { value, path }] of changed)
      take(one, key, valueAt(living, path), () =>
        write(one, ragdoll, name, patchAt(path, value), key),
      )
  }

  /**
   * The parts' controls, held `before` then `after`, written value by value on the part each names
   * (`keyedParts`, read on the asset the ragdoll is made of): one gone back to its default takes
   * back what that part held before the actor set it, as a family's value does. A part the ragdoll
   * lacks — another asset, another skeleton — is said by the value's name, and the rest still set.
   */
  const setParts = (
    one: Held,
    ragdoll: Ragdoll,
    before: JsonValue | undefined,
    after: JsonValue | undefined,
  ) => {
    if (before === after) return
    const { values: was, loose: wasLoose } = partValuesOf(before)
    const { values: now, loose } = partValuesOf(after)
    // A part's entry that is no record is said as it comes, not again at each change of another.
    for (const [key, entry] of loose)
      if (!sameValues(wasLoose.get(key), entry)) say(one, key, 'it holds no part controls')
    const keys = keysOf(ragdoll.asset)
    const partOf = (key: string, name: string): RagdollPartControl | null => {
      const found = ragdoll.parts[keys.indexOf(name)]
      if (!found) say(one, key, 'no part of the ragdoll moves that bone')
      return found ?? null
    }
    for (const [
      key,
      {
        path: [name, field],
      },
    ] of was)
      if (!now.has(key))
        giveBack(one, key, start => {
          const part = partOf(key, name)
          if (part) write(one, part, field, start, key)
        })
    for (const [
      key,
      {
        value,
        path: [name, field],
      },
    ] of now) {
      if (sameValues(was.get(key)?.value, value)) continue
      const part = partOf(key, name)
      if (!part) continue
      if (!settable(part, field)) say(one, key, 'the engine has no such part control')
      else take(one, key, Reflect.get(part, field), () => write(one, part, field, value, key))
    }
  }

  /** The clips `named` by side, each made for the actor's model (`clipOf`): a side whose clip
   *  cannot be had is left out, and gets up by its own muscles; none, null. The sides are made
   *  together: each may fetch a motion file and fit it to the model. */
  const clipsOf = async (one: Held, named: Readonly<Record<string, JsonValue>>) => {
    const made = await Promise.all(
      Object.entries(named).map(async ([side, clip]) => ({
        side,
        clip: typeof clip === 'string' ? await deps.clipOf(one.actor.id, clip) : null,
      })),
    )
    const clips: Record<string, Clip> = {}
    for (const { side, clip } of made) if (clip) clips[side] = clip
    return Object.keys(clips).length ? clips : null
  }

  /**
   * The clips it gets up by, as the actor's settings `after` name them, set whole once made. None
   * named, it takes back what it held before the actor set them. An answer a later change
   * overtook, or one for a ragdoll let go, is dropped.
   */
  const setGetUpClips = (one: Held, ragdoll: Ragdoll, after: JsonValue | undefined) => {
    const asked = ++one.clips
    if (!isPlainRecord(after))
      return giveBack(one, GET_UP_CLIPS, start => write(one, ragdoll, GET_UP_CLIPS, start))
    // What it gets up by before the actor's first clips, read before any is made.
    const was: unknown = ragdoll.getUpClips
    void clipsOf(one, after).then(clips => {
      if (asked === one.clips && !one.gone)
        take(one, GET_UP_CLIPS, was, () => write(one, ragdoll, GET_UP_CLIPS, clips))
    })
  }

  /** What the actor's settings `after` change from `before`, written on its ragdoll. */
  const apply = (one: Held, ragdoll: Ragdoll, before: Settings, after: Settings) => {
    for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (FAMILIES.has(field)) setFamily(one, ragdoll, field, before[field], after[field])
      else if (field === PARTS) setParts(one, ragdoll, before[field], after[field])
      else if (sameValues(before[field], after[field])) continue
      else if (field === GET_UP_CLIPS) setGetUpClips(one, ragdoll, after[field])
      else setControl(one, ragdoll, field, after)
    }
  }

  /** A part as a script reads it: its key (`keyedParts`), the rank of its bone, its role and its
   *  side. */
  const partInfo = (ragdoll: Ragdoll, part: RagdollPartControl) => ({
    key: keysOf(ragdoll.asset)[part.index] ?? String(part.bone),
    bone: part.bone,
    role: part.role,
    side: part.side,
  })

  /**
   * `event` of `one`'s ragdoll put on the bus with its actor, and the part and the actor that
   * struck where the engine tells them (`torn`, `struck`); what stops it.
   */
  const hear = (one: Held, ragdoll: Ragdoll, event: RagdollEvent) =>
    ragdoll.on(event, (part?: RagdollPartControl, by?: Object3D | null) => {
      const striker = by ? deps.actorNameOf(by) : null
      deps.emit(busName(event), {
        actor: one.actor.name,
        ...(part ? { part: partInfo(ragdoll, part) } : {}),
        ...(striker ? { by: striker } : {}),
      })
    })

  /** Whether a script listens to the blows (`ON_DEMAND`): the ragdolls hear theirs only then. */
  let blowsHeard = false
  const hearBlows = (one: Held) => {
    if (!blowsHeard || !one.ragdoll || one.gone || one.blows) return
    one.blows = hear(one, one.ragdoll, ON_DEMAND)
  }
  const deafen = (one: Held) => {
    one.blows?.()
    one.blows = null
  }

  const made = (one: Held, ragdoll: Ragdoll) => {
    if (one.gone) return ragdoll.dispose()
    one.ragdoll = ragdoll
    one.control = control(ragdoll)
    apply(one, ragdoll, NO_SETTINGS, one.actor.ragdoll ?? NO_SETTINGS)
    for (const event of deps.events)
      if (event !== ON_DEMAND) one.off.push(hear(one, ragdoll, event))
    hearBlows(one)
  }

  /** The bones given back to the animation; a ragdoll answered later goes at once. */
  const release = (one: Held) => {
    one.gone = true
    for (const off of one.off) off()
    deafen(one)
    one.ragdoll?.dispose()
  }

  const ask = (one: Held) => {
    const model = modelIn(one.object)
    if (!model) return
    one.asked = true
    const path = one.actor.ragdollAsset
    const asset = path
      ? deps.read(path).then(file => ragdollAssetOf(ragdollAssetFileOf(file)))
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

  /** What is held of `actor`'s ragdoll on `object`; null for one whose ragdoll is off. */
  const holding = (actor: ActorOf<'model'>, object: Object3D): Held | null => {
    if (!actor.ragdoll) return null
    return {
      actor,
      object,
      ragdoll: null,
      control: null,
      asked: false,
      gone: false,
      off: [],
      blows: null,
      start: new Map(),
      clips: 0,
    }
  }
  for (const { actor, object } of deps.models) {
    const one = holding(actor, object)
    if (one) held.set(actor.id, one)
  }
  /**
   * The models a sequence spawns: neither handle nor script (`session.ts`, `spawn`), so never read
   * by id — one bearing a placed actor's id takes neither its edits (`tune`) nor its
   * `self.ragdoll`, and lets go of nothing of it.
   */
  const spawned = new Set<Held>()
  const adopt = (actor: ActorOf<'model'>, object: Object3D) => {
    const one = holding(actor, object)
    if (!one) return () => {}
    spawned.add(one)
    return () => {
      release(one)
      spawned.delete(one)
    }
  }
  // The first script listening to the blows has every ragdoll hear them, the last one gone none:
  // an engine that tells none has none heard.
  const stopBlows = deps.listened(busName(ON_DEMAND), listening => {
    blowsHeard = listening && deps.events.includes(ON_DEMAND)
    for (const one of [...held.values(), ...spawned]) (blowsHeard ? hearBlows : deafen)(one)
  })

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
      for (const one of spawned) if (!one.asked) ask(one)
    },
    /** A model the game builds later (a sequence's spawnable); the answer takes it away. */
    adopt,
    /**
     * The level's actors as edited while the game plays: a ragdoll made takes what its actor's
     * settings changed at once, one still asked is made from the actor as edited — one made of
     * another asset, turned on or off, waits for the next run, as a vehicle made another machine
     * does. What it was set against is the actor itself, replaced here and let go with the ragdoll.
     */
    tune(actors: readonly Actor[]) {
      if (!held.size) return
      for (const actor of actors) {
        const one = held.get(actor.id)
        if (!one || actor.kind !== 'model' || !actor.ragdoll) continue
        const before = one.actor.ragdoll ?? NO_SETTINGS
        one.actor = actor
        if (one.ragdoll && before !== actor.ragdoll) apply(one, one.ragdoll, before, actor.ragdoll)
      }
    },
    /** What `self.ragdoll` drives; null until the model has its ragdoll, and for any other actor. */
    control(id: string): RagdollControl | null {
      return held.get(id)?.control ?? null
    },
    dispose() {
      stopBlows()
      for (const one of held.values()) release(one)
      for (const one of spawned) release(one)
      held.clear()
      spawned.clear()
    },
  }
}
