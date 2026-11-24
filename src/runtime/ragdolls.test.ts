import type { Clip, Object3D, RagdollEvent } from 'trillion3d'
import { describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import { Actor, type ActorOf } from '@/model/level'
import { ragdollAssetFile } from '@/model/ragdollAsset'
import { isPlainRecord } from '@shared/guards'
import { ragdollPart } from '@/testing/ragdoll-fixtures'
import schemaText from '../../public/engine/schema.json?raw'
import { createBus } from './gameApi'
import { createRagdolls, ragdollAssetOf } from './ragdolls'

/** Every event a ragdoll tells, as the engine's schema lists them (`ragdoll.on.event`): what the
 *  game is handed (`RAGDOLL_EVENTS`). */
const EVENTS: readonly RagdollEvent[] = JSON.parse(schemaText).ragdoll.on.event.enum

/** A model that has no clip to get up by: what the game makes of a name it cannot have. */
const NO_CLIP = async () => null

/**
 * A ragdoll as the engine hands it: its controls, each a getter and a setter as the engine's are
 * (a reading such as `fallen` a getter alone), its events, what was asked of it.
 */
function fakeRagdoll() {
  const heard = new Map<string, (...told: unknown[]) => void>()
  /** Each event a listener was asked for, in order. */
  const asked: string[] = []
  const controls = { mode: 'animated', strength: 1, hold: 1 }
  const ragdoll = {
    get mode() {
      return controls.mode
    },
    set mode(next: string) {
      controls.mode = next
    },
    get strength() {
      return controls.strength
    },
    set strength(next: number) {
      controls.strength = next
    },
    get hold() {
      return controls.hold
    },
    set hold(next: number) {
      controls.hold = next
    },
    get fallen() {
      return false
    },
    get settled() {
      return false
    },
    hits: [] as unknown[],
    disposed: false,
    fall: vi.fn(),
    recover: vi.fn(),
    hit(point: unknown, impulse: unknown) {
      ragdoll.hits.push([ragdoll.mode, point, impulse])
      return { index: 3 }
    },
    shot(point: unknown, impulse: unknown, reactions: unknown, part: unknown) {
      ragdoll.hits.push(['shot', ragdoll.mode, point, impulse, reactions, part])
      return { index: 5 }
    },
    acts: [] as unknown[],
    act(name: string, options: unknown) {
      ragdoll.acts.push([name, options])
    },
    on(event: string, listener: (...told: unknown[]) => void) {
      asked.push(event)
      heard.set(event, listener)
      return () => heard.delete(event)
    },
    dispose() {
      ragdoll.disposed = true
    },
  }
  return {
    ragdoll,
    tell: (event: string, ...told: unknown[]) => heard.get(event)?.(...told),
    hears: (event: string) => heard.has(event),
    asked,
  }
}

/** A bus whose scripts listen to nothing. */
const UNHEARD = () => () => {}

/** What struck a ragdoll is no actor's. */
const NO_ACTOR = () => null

/** An actor's group with its model loaded under it, or not yet. */
function scene(answer: Promise<unknown>) {
  const model = { isLoadedModel: true, skeleton: {}, ragdoll: vi.fn(() => answer) }
  const group = { children: [] as unknown[] }
  return {
    // The engine's object, reduced to what the ragdolls read of it.
    group: group as unknown as Object3D,
    load: () => group.children.push(model),
    model,
  }
}

/** A family as a live ragdoll holds it, read whole: the tuning by group. */
type Living = Record<string, unknown>

/** `patch` laid over `living`, group by group, as the engine takes one; copied, so that the patch
 *  noted stays as it was sent. */
function layOver(living: Living, patch: Living): void {
  for (const [key, value] of Object.entries(patch)) {
    const inner = living[key]
    if (isPlainRecord(value) && isPlainRecord(inner)) layOver(inner, value)
    else living[key] = structuredClone(value)
  }
}

/**
 * The engine's live families on `ragdoll`, each holding what `own` gives it as the ragdoll is made
 * — its defaults, its asset's tuning —, read whole by the reader returned: each patch it takes laid
 * over them and noted in `heard`; a patch `refuses` names is refused whole by a `RangeError`, as
 * the engine does. None resets: a family is never taken back whole.
 */
function liveFamilies(
  ragdoll: object,
  heard: unknown[],
  refuses: RegExp | null = null,
  own: Readonly<Record<string, Living>> = {},
) {
  const living = new Map<string, Living>()
  for (const family of ['reflexes', 'damping', 'tuning']) {
    living.set(family, structuredClone(own[family] ?? {}))
    Object.defineProperty(ragdoll, family, {
      get: () => living.get(family),
      set(patch: unknown) {
        const said = JSON.stringify(patch)
        if (refuses?.test(said)) throw new RangeError(`A ragdoll takes no ${said}.`)
        heard.push([family, patch])
        const values = living.get(family)
        if (values && isPlainRecord(patch)) layOver(values, patch)
      },
    })
  }
  return (family: string) => living.get(family)
}

function hero(ragdoll?: ActorOf<'model'>['ragdoll']): ActorOf<'model'> {
  const actor = createActor('model', { name: 'Hero' })
  if (actor.kind !== 'model') throw new Error('a model actor')
  return { ...actor, source: 'Models/Hero/manifest.json', ...(ragdoll ? { ragdoll } : {}) }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe("the game's ragdolls", () => {
  it('asks the loaded model for its ragdoll once, set as the actor says', async () => {
    const { ragdoll } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    const actor = hero({ mode: 'active', strength: 2 })
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    expect(place.model.ragdoll).not.toHaveBeenCalled()
    place.load()
    ragdolls.step()
    ragdolls.step()
    await settle()
    expect(place.model.ragdoll).toHaveBeenCalledTimes(1)
    expect(ragdoll).toMatchObject({ mode: 'active', strength: 2 })
    expect(ragdolls.control(actor.id)?.mode).toBe('active')
  })

  // Six of the engine's thirteen were copied by hand: a fall over a wall, a grip or a blow never
  // reached a script.
  it('puts every event the engine lists on the bus, each under its own name', async () => {
    const { ragdoll, tell } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const emit = vi.fn()
    const actor = hero({})
    // A script listens to the blows, which are heard only then.
    const bus = createBus(vi.fn())
    bus.on('RagdollStruck', () => {})
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: bus.listened,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit,
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    for (const event of EVENTS) tell(event)
    const told = emit.mock.calls.map(([name]) => name)
    expect(told).toEqual(EVENTS.map(event => `Ragdoll${event[0]?.toUpperCase()}${event.slice(1)}`))
    expect(told).toContain('RagdollStruck')
    expect(emit).toHaveBeenCalledWith('RagdollTeetering', { actor: 'Hero' })
  })

  // Heard on every ragdoll, each blow went through the physics' buffer the scripts' contacts
  // share, then to a bus no script listened to.
  it('hears the blows only while a script listens to them, the other events all along', async () => {
    const { ragdoll, hears, asked } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const bus = createBus(vi.fn())
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: bus.listened,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: bus.emit,
      objectOf: () => null,
      models: [{ actor: hero({}), object: place.group }],
    })
    ragdolls.step()
    await settle()
    const others = EVENTS.filter(event => event !== 'struck')
    expect(others.every(hears)).toBe(true)
    expect(hears('struck')).toBe(false)

    const first = bus.on('RagdollStruck', () => {})
    const second = bus.on('RagdollStruck', () => {})
    expect(hears('struck')).toBe(true)
    expect(asked.filter(event => event === 'struck')).toHaveLength(1)
    first()
    expect(hears('struck')).toBe(true)
    second()
    expect(hears('struck')).toBe(false)
    expect(others.every(hears)).toBe(true)
  })

  // A part torn off or struck reached the scripts without the part, nor what struck it.
  it('hands the part an event tells of, and the actor that struck it', async () => {
    const { ragdoll, tell } = fakeRagdoll()
    Object.assign(ragdoll, { asset: { parts: [{ bone: 0 }, { bone: 3, boneName: 'thigh_l' }] } })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const emit = vi.fn()
    // The engine's node, reduced to what is compared: the very object.
    const crate = { name: 'crate node' } as unknown as Object3D
    const bus = createBus(vi.fn())
    bus.on('RagdollStruck', () => {})
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: bus.listened,
      actorNameOf: object => (object === crate ? 'Crate' : null),
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit,
      objectOf: () => null,
      models: [{ actor: hero({}), object: place.group }],
    })
    ragdolls.step()
    await settle()
    const thigh = { index: 1, bone: 3, role: 'thigh', side: -1 }
    tell('torn', thigh)
    tell('struck', thigh, crate)
    tell('struck', thigh, null)
    const part = { key: 'thigh_l', bone: 3, role: 'thigh', side: -1 }
    expect(emit.mock.calls).toEqual([
      ['RagdollTorn', { actor: 'Hero', part }],
      ['RagdollStruck', { actor: 'Hero', part, by: 'Crate' }],
      ['RagdollStruck', { actor: 'Hero', part }],
    ])
  })

  it('sets the damping and the tuning the actor keeps, each as the patch the engine takes', async () => {
    const { ragdoll } = fakeRagdoll()
    const written: unknown[] = []
    liveFamilies(ragdoll, written)
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const log = vi.fn()
    const actor = hero({ damping: { tumble: 2 }, tuning: { fall: { land: 0.6 } } })
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(written).toEqual([
      ['damping', { tumble: 2 }],
      ['tuning', { fall: { land: 0.6 } }],
    ])
    expect(log).not.toHaveBeenCalled()
  })

  // One value the engine no longer took refused its whole family: nothing else of it was set.
  it('sets every value the engine takes, each one it refuses said once by its name', async () => {
    const { ragdoll } = fakeRagdoll()
    const heard: unknown[] = []
    // Since the actor was set, the engine lost the reflex `dance` and the group `gone`, and holds
    // `fall.drop` to less than 9.
    liveFamilies(ragdoll, heard, /"dance"|"gone"|"drop":9/)
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const log = vi.fn()
    const actor = hero({
      strength: 2,
      reflexes: { dance: 1, balance: 0.5 },
      tuning: { gone: { step: 1 }, fall: { land: 0.6, drop: 9 } },
    })
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(heard).toEqual([
      ['reflexes', { balance: 0.5 }],
      ['tuning', { fall: { land: 0.6 } }],
    ])
    expect(ragdoll.strength).toBe(2)
    expect(log.mock.calls).toEqual([
      ['warning', expect.stringContaining('Hero: ragdoll reflexes.dance (')],
      ['warning', expect.stringContaining('Hero: ragdoll tuning.gone.step (')],
      ['warning', expect.stringContaining('Hero: ragdoll tuning.fall.drop (')],
    ])
  })

  // Only a `RangeError` was said: a collision profile the engine lacks threw out of the making,
  // which left the rest unset and the ragdoll's events unheard.
  it('says a control the engine refuses by any error, and still sets the rest and hears it', async () => {
    const { ragdoll, tell } = fakeRagdoll()
    Object.defineProperty(ragdoll, 'collision', {
      set() {
        throw new Error('Collision profile "gone" does not exist.')
      },
    })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const log = vi.fn()
    const emit = vi.fn()
    const actor = hero({ collision: { profile: 'gone' }, strength: 2 })
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit,
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(ragdoll.strength).toBe(2)
    expect(log.mock.calls).toEqual([
      ['warning', expect.stringContaining('Hero: ragdoll collision (')],
    ])
    tell('fallen')
    expect(emit).toHaveBeenCalledWith('RagdollFallen', { actor: 'Hero' })
  })

  // A scene written by hand named `dispose` among the controls: the ragdoll's method was lost to
  // the value, and the game's end threw before it gave back that ragdoll and every one after it.
  it('writes no method nor reading of the ragdoll, says each by name, and gives every ragdoll back', async () => {
    const first = fakeRagdoll()
    const next = fakeRagdoll()
    // Its members on its prototype, as the engine's are on its class.
    const handed: typeof first.ragdoll = Object.create(first.ragdoll)
    const here = scene(Promise.resolve(handed))
    here.load()
    const there = scene(Promise.resolve(next.ragdoll))
    there.load()
    const log = vi.fn()
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [
        { actor: hero({ dispose: 1, fallen: true, strength: 2 }), object: here.group },
        { actor: hero({}), object: there.group },
      ],
    })
    ragdolls.step()
    await settle()
    expect(handed.strength).toBe(2)
    expect(handed.fallen).toBe(false)
    expect(Object.hasOwn(handed, 'dispose')).toBe(false)
    expect(log.mock.calls).toEqual([
      ['warning', 'Hero: ragdoll dispose (the engine has no such control)'],
      ['warning', 'Hero: ragdoll fallen (the engine has no such control)'],
    ])

    ragdolls.dispose()
    expect(first.ragdoll.disposed).toBe(true)
    expect(next.ragdoll.disposed).toBe(true)
  })

  // Written on a family the ragdoll can only be read from, a value was taken without a word.
  it('says a value of a family the ragdoll takes no patch for, and takes nothing back of it', async () => {
    const { ragdoll } = fakeRagdoll()
    Object.defineProperty(ragdoll, 'damping', { get: () => ({ tumble: 1 }) })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const log = vi.fn()
    const actor = hero({ damping: { tumble: 2 } })
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(log.mock.calls).toEqual([
      ['warning', 'Hero: ragdoll damping.tumble (the engine takes no value there)'],
    ])

    // Back to its default: nothing was taken, so nothing is given back.
    ragdolls.tune([{ ...actor, ragdoll: {} }])
    expect(log).toHaveBeenCalledTimes(1)
  })

  // Edited while the game played, a ragdoll kept what the game had begun with. Then a value taken
  // back to its default took its whole family back (`resetTuning`): what a script had set in it was
  // lost, and the tuning came back to the engine's defaults where the asset carries its own.
  it('takes what its actor changes while the game plays, a value back to its default alone', async () => {
    const { ragdoll } = fakeRagdoll()
    const heard: unknown[] = []
    // As the ragdoll is made: its asset's tuning over the engine's defaults.
    const livingOf = liveFamilies(ragdoll, heard, null, {
      tuning: { fall: { land: 0.5, drop: 0.2 } },
      reflexes: { brace: 1 },
    })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const log = vi.fn()
    const actor = hero({
      strength: 2,
      damping: { tumble: 2 },
      tuning: { fall: { land: 0.6, drop: 0.3 } },
    })
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    // A script sets a value of the same family, as `self.ragdoll.tuning = …` reaches it.
    Reflect.set(ragdoll, 'tuning', { body: { reaction: 0.1 } })
    heard.length = 0

    // Its strength and `fall.drop` back to their defaults, `fall.land` changed, a reflex set, its
    // damping as it was.
    const edited = {
      ...actor,
      ragdoll: { damping: { tumble: 2 }, tuning: { fall: { land: 0.7 } }, reflexes: { brace: 0 } },
    }
    ragdolls.tune([edited])
    expect(heard).toEqual([
      // What the ragdoll held before the actor set it: its asset's.
      ['tuning', { fall: { drop: 0.2 } }],
      ['tuning', { fall: { land: 0.7 } }],
      ['reflexes', { brace: 0 }],
    ])
    // What the script set stands.
    expect(livingOf('tuning')).toEqual({ fall: { land: 0.7, drop: 0.2 }, body: { reaction: 0.1 } })
    // The engine's own, as it made the ragdoll.
    expect(ragdoll.strength).toBe(1)

    // Edited elsewhere than its ragdoll — renamed, moved —, it keeps its settings: nothing written.
    heard.length = 0
    ragdolls.tune([{ ...edited, name: 'Renamed' }])
    expect(heard).toEqual([])

    // Once the game is over, nothing of it is held: an edit reaches no ragdoll.
    ragdolls.dispose()
    ragdolls.tune([{ ...edited, ragdoll: { tuning: { fall: { land: 0.8 } } } }])
    expect(heard).toEqual([])
    expect(log).not.toHaveBeenCalled()
  })

  // What a value went back to was kept once given back: set again after a script had changed it,
  // then back to its default, it took the ragdoll's first value again, not the script's.
  it('reads anew what a value goes back to each time the actor sets it again', async () => {
    const { ragdoll } = fakeRagdoll()
    const livingOf = liveFamilies(ragdoll, [], null, { tuning: { fall: { land: 0.5 } } })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const actor = hero({ strength: 2, tuning: { fall: { land: 0.6 } } })
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    const unset = { ...actor, ragdoll: {} }
    ragdolls.tune([unset])
    expect(ragdoll.strength).toBe(1)
    expect(livingOf('tuning')).toEqual({ fall: { land: 0.5 } })

    // A script sets both meanwhile; the actor sets them again, then takes them back.
    ragdoll.strength = 0.3
    Reflect.set(ragdoll, 'tuning', { fall: { land: 0.9 } })
    ragdolls.tune([{ ...actor, ragdoll: { strength: 3, tuning: { fall: { land: 0.7 } } } }])
    expect(ragdoll.strength).toBe(3)
    ragdolls.tune([unset])
    expect(ragdoll.strength).toBe(0.3)
    expect(livingOf('tuning')).toEqual({ fall: { land: 0.9 } })
  })

  // Kept anew at each change, what a value goes back to would be a step of the drag, not the
  // ragdoll's own.
  it('takes back what the ragdoll held before the first of several changes', async () => {
    const { ragdoll } = fakeRagdoll()
    const livingOf = liveFamilies(ragdoll, [], null, { tuning: { fall: { land: 0.5 } } })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const actor = hero({})
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()

    // A drag: both set, then changed at each step.
    for (const step of [0.6, 0.7, 0.8])
      ragdolls.tune([{ ...actor, ragdoll: { strength: step, tuning: { fall: { land: step } } } }])
    expect(ragdoll.strength).toBe(0.8)
    expect(livingOf('tuning')).toEqual({ fall: { land: 0.8 } })

    // Let go of: what the ragdoll held before the drag began.
    ragdolls.tune([{ ...actor, ragdoll: {} }])
    expect(ragdoll.strength).toBe(1)
    expect(livingOf('tuning')).toEqual({ fall: { land: 0.5 } })
  })

  // A control the engine refused still kept what the ragdoll held then: taken back to its default,
  // it wrote that over what a script had set since, where a refused family value writes nothing.
  it('takes nothing back of a control the engine refused', async () => {
    const { ragdoll } = fakeRagdoll()
    let strength = 1
    Object.defineProperty(ragdoll, 'strength', {
      get: () => strength,
      set(next: number) {
        if (next > 5) throw new RangeError('strength must be at most 5')
        strength = next
      },
    })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const actor = hero({ strength: 9 })
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(ragdoll.strength).toBe(1)

    // A script sets it; the actor's goes back to its default.
    ragdoll.strength = 0.3
    ragdolls.tune([{ ...actor, ragdoll: {} }])
    expect(ragdoll.strength).toBe(0.3)
  })

  // A spawned object bearing a placed actor's id took its place: the placed model was never asked
  // for its ragdoll, its edits went to the spawned one, and the spawn's end took `self.ragdoll`.
  it('keeps a spawned model apart from the placed actor whose id it bears', async () => {
    const placed = fakeRagdoll()
    const twin = fakeRagdoll()
    const here = scene(Promise.resolve(placed.ragdoll))
    here.load()
    const there = scene(Promise.resolve(twin.ragdoll))
    there.load()
    const actor = hero({ strength: 2 })
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: here.group }],
    })
    const drop = ragdolls.adopt({ ...actor, ragdoll: { strength: 5 } }, there.group)
    ragdolls.step()
    await settle()
    expect(placed.ragdoll.strength).toBe(2)
    expect(twin.ragdoll.strength).toBe(5)

    // Edited, the placed actor sets its own ragdoll alone, the one `self.ragdoll` drives.
    ragdolls.tune([{ ...actor, ragdoll: { strength: 3 } }])
    expect(placed.ragdoll.strength).toBe(3)
    expect(twin.ragdoll.strength).toBe(5)
    expect(ragdolls.control(actor.id)?.strength).toBe(3)

    // The spawn ends: its ragdoll goes, the placed one stays; the game's end takes the rest.
    drop()
    expect(twin.ragdoll.disposed).toBe(true)
    expect(placed.ragdoll.disposed).toBe(false)
    expect(ragdolls.control(actor.id)?.strength).toBe(3)
    ragdolls.dispose()
    expect(placed.ragdoll.disposed).toBe(true)
  })

  // Held apart, a spawned object is let go of by the game's end too: its ragdoll given back, and
  // nothing kept of it — one whose model had not loaded yet is asked of no model loaded after.
  it("gives back a spawned object's ragdoll when the game ends, and asks nothing more", async () => {
    const made = fakeRagdoll()
    const standing = scene(Promise.resolve(made.ragdoll))
    standing.load()
    const late = scene(Promise.resolve(fakeRagdoll().ragdoll))
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [],
    })
    ragdolls.adopt(hero({}), standing.group)
    ragdolls.adopt(hero({}), late.group)
    ragdolls.step()
    await settle()
    expect(made.ragdoll.disposed).toBe(false)

    ragdolls.dispose()
    expect(made.ragdoll.disposed).toBe(true)
    late.load()
    ragdolls.step()
    await settle()
    expect(late.model.ragdoll).not.toHaveBeenCalled()
  })

  it('makes it of the ragdoll asset the actor names, in place of the compiled one', async () => {
    const { ragdoll } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const read = vi.fn(async () =>
      ragdollAssetFile('Models/Hero/manifest.json', [ragdollPart(0, -1, 'pelvis')]),
    )
    const actor = { ...hero({}), ragdollAsset: 'Models/Hero.physics.json' }
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read,
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(read).toHaveBeenCalledWith('Models/Hero.physics.json')
    expect(place.model.ragdoll).toHaveBeenCalledWith({ parts: expect.any(Array) })
  })

  it('asks nothing of a model whose ragdoll is off', () => {
    const place = scene(Promise.resolve(fakeRagdoll().ragdoll))
    place.load()
    const actor = hero()
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    expect(place.model.ragdoll).not.toHaveBeenCalled()
    expect(ragdolls.control(actor.id)).toBeNull()
  })

  it('wakes an animated body before a hit, and puts its falls on the bus', async () => {
    const { ragdoll, tell } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const emit = vi.fn()
    const actor = hero({})
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit,
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(ragdolls.control(actor.id)?.hit([0, 1, 0], [5, 0, 0])).toBe(3)
    expect(ragdoll.hits).toEqual([['active', { x: 0, y: 1, z: 0 }, { x: 5, y: 0, z: 0 }]])
    tell('fallen')
    expect(emit).toHaveBeenCalledWith('RagdollFallen', { actor: 'Hero' })
  })

  it('hands an act its options, a point written [x, y, z] as the engine takes it', async () => {
    const { ragdoll } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const actor = hero({})
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    const control = ragdolls.control(actor.id)
    control?.act('lean', { point: [1, 0, 2], weight: 0.5 })
    control?.act('lean', null)
    // A shot wakes an animated body as a hit does, and names the part it struck.
    expect(control?.shot([0, 1, 0], [9, 0, 0], { arms: 1 }, 2)).toBe(5)
    expect(ragdoll.hits.at(-1)).toEqual([
      'shot',
      'active',
      { x: 0, y: 1, z: 0 },
      { x: 9, y: 0, z: 0 },
      { arms: 1 },
      2,
    ])
    expect(ragdoll.acts).toEqual([
      ['lean', { point: { x: 1, y: 0, z: 2 }, weight: 0.5 }],
      ['lean', null],
    ])
  })

  it('turns an object option, an actor by handle or by name, into its node', async () => {
    const { ragdoll } = fakeRagdoll()
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const actor = hero({})
    // The engine's node of the other actor, which the ragdolls only pass on.
    const crate = { name: 'crate node' } as unknown as Object3D
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: named => (named === 'Crate' ? crate : null),
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    const control = ragdolls.control(actor.id)
    control?.act('lean', { object: 'Crate', at: [0, 1, 0] })
    expect(ragdoll.acts.at(-1)).toEqual(['lean', { object: crate, at: { x: 0, y: 1, z: 0 } }])
    expect(() => control?.act('lean', { object: 'Nobody' })).toThrow(TypeError)
    // Left out, as the engine reads an object not given: the point stays where it is.
    control?.act('lean', { object: null, at: [0, 1, 0] })
    expect(ragdoll.acts.at(-1)).toEqual(['lean', { at: { x: 0, y: 1, z: 0 } }])
  })

  it('says why a model has none, and gives a late one back when the game is gone', async () => {
    const log = vi.fn()
    const refused = scene(
      Promise.reject(
        new RangeError('Model Hero carries no ragdoll: give one (model.ragdoll(asset)).'),
      ),
    )
    refused.load()
    const late = fakeRagdoll()
    let answer: (value: unknown) => void = () => {}
    const slow = scene(new Promise(resolve => (answer = resolve)))
    slow.load()
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [
        { actor: hero({}), object: refused.group },
        { actor: hero({}), object: slow.group },
      ],
    })
    ragdolls.step()
    await settle()
    expect(log).toHaveBeenCalledWith('warning', expect.stringContaining('compiling again'))
    ragdolls.dispose()
    answer(late.ragdoll)
    await settle()
    expect(late.ragdoll.disposed).toBe(true)
  })
})

/** A part as the engine hands it: the bone it moves, and its controls, each a getter and a setter
 *  as the engine's are; `held` is what it holds. */
function fakePart(bone: number) {
  const held: Record<string, unknown> = { strength: 1, blend: 1, pose: null, collision: null }
  const part = { bone }
  for (const field of Object.keys(held))
    Object.defineProperty(part, field, {
      get: () => held[field],
      set: (next: unknown) => {
        held[field] = next
      },
    })
  return { part, held }
}

describe("a ragdoll's parts and its get-up in the game", () => {
  it("writes each part's controls on the part moving its bone, as the saved level keeps them", async () => {
    const { ragdoll } = fakeRagdoll()
    const pelvis = fakePart(0)
    const thigh = fakePart(3)
    // Bound to its skeleton: the pelvis by its bone's name, the thigh's bone left unnamed.
    const asset = { parts: [{ bone: 0, boneName: 'hips' }, { bone: 3 }] }
    Object.assign(ragdoll, { parts: [pelvis.part, thigh.part], asset })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const log = vi.fn()
    // As the level file keeps it, and a load reads it again.
    const settings = {
      parts: { hips: { strength: 2 }, 3: { strength: 0.5, pose: { plane: 0.2 } }, 9: { blend: 0 } },
    }
    const saved = Actor.parse(JSON.parse(JSON.stringify(hero(settings))))
    if (saved.kind !== 'model') throw new Error('a model actor')
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor: saved, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(thigh.held).toEqual({ strength: 0.5, blend: 1, pose: { plane: 0.2 }, collision: null })
    expect(pelvis.held).toMatchObject({ strength: 2, blend: 1 })
    // No part of this ragdoll moves bone 9: said by its name, the rest set.
    expect(log).toHaveBeenCalledWith(
      'warning',
      'Hero: ragdoll parts.9.blend (no part of the ragdoll moves that bone)',
    )
  })

  // Two bones of one name gave their parts one key: the settings of both landed on the first.
  it('tells two parts whose bones share a name apart by their rank, a name borne once by itself', async () => {
    const { ragdoll } = fakeRagdoll()
    const head = fakePart(2)
    const left = fakePart(5)
    const right = fakePart(9)
    const asset = {
      parts: [
        { bone: 2, boneName: 'head' },
        { bone: 5, boneName: 'hand' },
        { bone: 9, boneName: 'hand' },
      ],
    }
    Object.assign(ragdoll, { parts: [head.part, left.part, right.part], asset })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const parts = { head: { blend: 0.5 }, 'hand#5': { strength: 2 }, 'hand#9': { strength: 3 } }
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor: hero({ parts }), object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(head.held).toMatchObject({ blend: 0.5 })
    expect(left.held).toMatchObject({ strength: 2 })
    expect(right.held).toMatchObject({ strength: 3 })
  })

  // A part's entry that is no record, in a scene file written by hand, was handed to its part as a
  // control of no name; then skipped, it was said nowhere.
  it('skips an entry of the parts that is no record, and sets the rest', async () => {
    const { ragdoll } = fakeRagdoll()
    const pelvis = fakePart(0)
    const thigh = fakePart(3)
    const asset = { parts: [{ bone: 0 }, { bone: 3 }] }
    Object.assign(ragdoll, { parts: [pelvis.part, thigh.part], asset })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const log = vi.fn()
    const actor = hero({ parts: { 0: { strength: 2 }, 3: 0.5 } })
    const ragdolls = createRagdolls({
      log,
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(pelvis.held).toMatchObject({ strength: 2 })
    expect(thigh.held).toEqual({ strength: 1, blend: 1, pose: null, collision: null })
    const said = ['warning', 'Hero: ragdoll parts.3 (it holds no part controls)']
    expect(log.mock.calls).toEqual([said])

    // Said once: not again as another part changes while the game plays.
    ragdolls.tune([{ ...actor, ragdoll: { parts: { 0: { strength: 3 }, 3: 0.5 } } }])
    expect(pelvis.held).toMatchObject({ strength: 3 })
    expect(log.mock.calls).toEqual([said])
  })

  it('takes back what a part held before the actor set it, that value alone, while the game plays', async () => {
    const { ragdoll } = fakeRagdoll()
    const thigh = fakePart(3)
    // What the part held before the actor's: its asset's, or a script's.
    thigh.held.strength = 2
    Object.assign(ragdoll, { parts: [thigh.part], asset: { parts: [{ bone: 3 }] } })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    const actor = hero({ parts: { 3: { strength: 0.5, blend: 0.4 } } })
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf: NO_CLIP,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(thigh.held).toMatchObject({ strength: 0.5, blend: 0.4 })
    ragdolls.tune([{ ...actor, ragdoll: { parts: { 3: { blend: 0.4 } } } }])
    expect(thigh.held).toMatchObject({ strength: 2, blend: 0.4 })
    ragdolls.tune([{ ...actor, ragdoll: {} }])
    expect(thigh.held).toMatchObject({ strength: 2, blend: 1 })
  })

  it('gets up by the clips the actor names, made for its model, by its muscles once they go', async () => {
    const { ragdoll } = fakeRagdoll()
    Object.assign(ragdoll, { getUpClips: null })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    // The engine's clip, reduced to what is compared: the very object.
    const getUp = { name: 'GetUp' } as unknown as Clip
    const made = new Map([['Animations/GetUp.glb', getUp]])
    const clipOf = vi.fn(async (_id: string, clip: string) => made.get(clip) ?? null)
    const actor = hero({ getUpClips: { faceUp: 'Animations/GetUp.glb', faceDown: 'Gone' } })
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    expect(clipOf).toHaveBeenCalledWith(actor.id, 'Animations/GetUp.glb')
    // A clip it cannot have leaves its side to its muscles.
    expect(Reflect.get(ragdoll, 'getUpClips')).toEqual({ faceUp: getUp })
    ragdolls.tune([{ ...actor, ragdoll: {} }])
    expect(Reflect.get(ragdoll, 'getUpClips')).toBeNull()
  })

  it('drops the clips of a change a later one overtook', async () => {
    const { ragdoll } = fakeRagdoll()
    Object.assign(ragdoll, { getUpClips: null })
    const place = scene(Promise.resolve(ragdoll))
    place.load()
    // The engine's clips, reduced to what is compared: the very objects.
    const slow = { name: 'Slow' } as unknown as Clip
    const fast = { name: 'Fast' } as unknown as Clip
    let answer: (clip: Clip) => void = () => {}
    const answers = new Map<string, Promise<Clip | null>>([
      ['Slow.glb', new Promise(resolve => (answer = resolve))],
      ['Fast.glb', Promise.resolve(fast)],
    ])
    const clipOf = vi.fn((_id: string, clip: string) => answers.get(clip) ?? Promise.resolve(null))
    const actor = hero({ getUpClips: { faceUp: 'Slow.glb' } })
    const ragdolls = createRagdolls({
      log: vi.fn(),
      events: EVENTS,
      listened: UNHEARD,
      actorNameOf: NO_ACTOR,
      clipOf,
      read: vi.fn(),
      emit: vi.fn(),
      objectOf: () => null,
      models: [{ actor, object: place.group }],
    })
    ragdolls.step()
    await settle()
    ragdolls.tune([{ ...actor, ragdoll: { getUpClips: { faceUp: 'Fast.glb' } } }])
    await settle()
    answer(slow)
    await settle()
    expect(Reflect.get(ragdoll, 'getUpClips')).toEqual({ faceUp: fast })
  })

  it('hands the engine the tuning a ragdoll asset changes, with its parts', () => {
    const tuning = { fall: { land: 0.6 } }
    const file = ragdollAssetFile('Models/Hero/manifest.json', [], tuning)
    expect(ragdollAssetOf(file)).toEqual({ parts: [], tuning })
  })
})
