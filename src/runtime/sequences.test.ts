import { describe, expect, it, vi } from 'vitest'
import type { SequenceHandle } from '@game'
import type { Object3D, SequenceSpec, World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { patchedActor } from '@/model/edits'
import { createActor } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import { documentStemOf } from '@/model/project'
import { emptySequence, type EventThen, type Sequence } from '@/model/sequence'
import {
  addCut,
  bindActors,
  ensureTrack,
  markPlayer,
  putEvent,
  putSub,
  setKeys,
  spawnActors,
} from '@/model/sequenceEdits'
import { SECOND } from '@shared/domain/time'
import { valueAt } from './sequenceCurve'
import {
  castSequence,
  createGameSequences,
  loadSequences,
  stillSequences,
  type CarriedPlay,
  type SceneAvatar,
  type SequenceCarry,
  type SequenceModule,
  type SequenceStage,
} from './sequences'

/** The engine's sequence as the players drive it: a head that plays, pauses and stops. */
const engineSequence = () => ({
  playing: false,
  time: 0,
  loopCount: 0,
  play() {
    this.playing = true
  },
  pause() {
    this.playing = false
  },
  stop() {
    this.playing = false
  },
  seek: () => {},
  playTo: () => {},
  update: () => false,
  onEvent: () => () => {},
  onFinished: () => () => {},
  dispose: () => {},
})

/** The engine's sequence each spec makes: a head that moves, by default. */
type MakeSequence = (root: unknown, spec: SequenceSpec) => Promise<unknown>

const host = (sequence: MakeSequence = async () => engineSequence()) => ({
  // `as`: the members of the engine a sequence player reaches, its sequence made by `sequence`.
  engine: {
    camera: { perspective: () => ({}) },
    animation: { sequence },
  } as unknown as Engine,
  world: {} as unknown as World,
  bound: () => null,
  model: () => null,
  emit: vi.fn(),
  log: vi.fn(),
})

type Heard = (name: string, payload: unknown, time: number) => void

/**
 * A host whose engine keeps what each sequence made was given to play, and lets a test pass the
 * head over its events, as the engine tells them.
 */
function recording() {
  const specs: SequenceSpec[] = []
  const heard: Heard[] = []
  return {
    specs,
    /** The head of the `made`-th sequence made passes every event key it was given, in order. */
    pass: (made: number) => {
      for (const track of specs[made]?.tracks ?? [])
        if (track.kind === 'event')
          for (const key of track.keys) heard[made]?.(key.name, key.payload, key.time)
    },
    host: host(async (_root, spec) => {
      specs.push(spec)
      return {
        ...engineSequence(),
        onEvent: (listener: Heard) => {
          heard.push(listener)
          return () => {}
        },
      }
    }),
  }
}

/** What the sequence players ask of the game, recorded; the keys down (read live) and the bus. */
function stage(down: readonly string[] = []) {
  const calls: string[] = []
  const heard = new Map<string, () => void>()
  const played: SequenceStage = {
    lockControls: locked => void calls.push(`controls ${locked}`),
    hideAvatar: hidden => void calls.push(`avatar ${hidden}`),
    hideHud: hidden => void calls.push(`hud ${hidden}`),
    driveAvatar: driven => void calls.push(`drive ${driven}`),
    pressed: key => down.includes(key),
    on: (event, listener) => {
      heard.set(event, listener)
      return () => void heard.delete(event)
    },
    loadScene: ({ scene, start }) => void calls.push(`scene ${scene} ${start ?? ''}`),
    blendReads: () => {},
  }
  return { calls, heard, stage: played }
}

const module = (path: string, sequence = emptySequence('cinematic', 'a')): SequenceModule => ({
  path,
  sequence,
})
const INTRO = 'Sequences/Intro.seq.json'
const OUTRO = 'Sequences/Outro.seq.json'
const SILENT = 'Sequences/Silent.seq.json'

/** Ids for the bindings and tracks a test makes. */
const newIds = () => {
  let serial = 0
  return () => `id${++serial}`
}

/** A Sequence Player of the scene, named, as Details or an agent sets it. */
const player = (name: string, patch: Record<string, unknown>): ActorOf<'sequencePlayer'> => {
  const made = patchedActor(createActor('sequencePlayer', { name }), patch)
  if (made.kind !== 'sequencePlayer') throw new Error('not a sequence player')
  return made
}

/** Lets the players' calls, which wait for the engine's sequence, run. */
const settle = () => new Promise<void>(done => setTimeout(done, 0))

/** A sequence whose Player binding walks the avatar a metre: keyed on a crate, its stand-in. */
function walk(): Sequence {
  const crate = createActor('mesh', { name: 'Crate' })
  const made = ensureTrack(
    emptySequence('cinematic', 'a'),
    crate,
    { property: 'transform' },
    newIds(),
  )
  const keyed = setKeys(
    setKeys(made.sequence, made.trackId, 0, [0, 0, 0], 'linear'),
    made.trackId,
    SECOND,
    [1, 0, 0],
    'linear',
  )
  return markPlayer(
    keyed,
    keyed.bindings.map(binding => binding.id),
    true,
  )
}
const avatar: SceneAvatar = { id: 'start', frameOf: () => null }

describe('the sequences of a game', () => {
  it('reads every .seq.json, and says which one it could not', async () => {
    const warn = vi.fn()
    const good = emptySequence('custom', 'a')
    const read = await loadSequences(
      {
        list: async () => ['Sequences/Intro.seq.json', 'Sequences/Broken.seq.json'],
        read: async path => (path.includes('Intro') ? good : { nope: true }),
      },
      warn,
    )
    expect(read.map(one => one.path)).toEqual(['Sequences/Intro.seq.json'])
    expect(warn).toHaveBeenCalledOnce()
  })

  it('plays nothing by itself without a Sequence Player, and finds one by name or path', () => {
    const sequences = createGameSequences(
      [module(INTRO), module(OUTRO)],
      { players: [], avatar: null },
      stage().stage,
      host(),
    )
    expect(sequences.find('Intro')?.playing).toBe(false)
    expect(sequences.find(OUTRO)?.playing).toBe(false)
    // A sequence no player plays loops not, whatever a player elsewhere would say.
    expect(sequences.find('Intro')?.loop).toBe(false)
    expect(sequences.find('Nothing')).toBeNull()
    expect(documentStemOf(INTRO)).toBe('Intro')
  })

  it('starts each Sequence Player as its « when » says once the game begins, each an independent play', async () => {
    const recorded = stage()
    const run = recording()
    const players = [
      player('Opening', { sequence: INTRO, hideHud: true }),
      player('Door', { sequence: INTRO, when: 'trigger', trigger: 'door' }),
      player('Alarm', { sequence: OUTRO, when: 'event', event: 'Alarm', loop: true }),
      player('Later', { sequence: OUTRO, when: 'script' }),
      player('Empty', {}),
    ]
    const sequences = createGameSequences(
      [module(INTRO), module(OUTRO)],
      { players, avatar: null },
      recorded.stage,
      run.host,
    )
    // The scene still loading, its world's frames running: nothing plays, nothing is held, no
    // event is heard — a start sequence played now is half over once the game begins.
    await settle()
    expect(sequences.find('Intro')?.playing).toBe(false)
    expect(run.specs).toEqual([])
    expect(recorded.calls).toEqual([])
    expect(recorded.heard.size).toBe(0)
    sequences.start()
    // Begun once: a second call plays nothing again.
    sequences.start()
    // The scene's start: the first player of the intro plays it; a script finds that play.
    expect(sequences.find('Intro')?.playing).toBe(true)
    expect(recorded.calls).toEqual(['hud true'])
    await settle()
    expect(run.specs).toHaveLength(1)
    expect(sequences.find('Door')?.playing).toBe(false)
    expect([...sequences.triggers]).toEqual(['door'])
    sequences.entered('elsewhere')
    expect(sequences.find('Door')?.playing).toBe(false)
    sequences.entered('door')
    expect(sequences.find('Door')?.playing).toBe(true)
    expect(sequences.find('Alarm')?.playing).toBe(false)
    recorded.heard.get('Alarm')?.()
    expect(sequences.find('Alarm')?.playing).toBe(true)
    // Its own loop: the player's setting.
    expect(sequences.find('Alarm')?.loop).toBe(true)
    expect(sequences.find('Later')?.playing).toBe(false)
    sequences.dispose()
    expect(recorded.heard.size).toBe(0)
    // Let go, the run begins no more.
    sequences.start()
    expect(recorded.heard.size).toBe(0)
  })

  // The field keeps what is typed, spaces too: the game hears the name they surround.
  it('waits on the event its player names, the spaces around it aside', () => {
    const recorded = stage()
    const sequences = createGameSequences(
      [module(INTRO)],
      {
        players: [player('Alarm', { sequence: INTRO, when: 'event', event: ' Alarm ' })],
        avatar: null,
      },
      recorded.stage,
      host(),
    )
    sequences.start()
    recorded.heard.get('Alarm')?.()
    expect(sequences.find('Alarm')?.playing).toBe(true)
    sequences.dispose()
  })

  // Map Check found it, the game did not: it looked for the path as it was written.
  it('finds a player’s sequence with spaces around it or a leading slash, as Map Check does', () => {
    const run = host()
    const sequences = createGameSequences(
      [module(INTRO)],
      { players: [player('Padded', { sequence: ` /${INTRO} ` })], avatar: null },
      stage().stage,
      run,
    )
    sequences.start()
    expect(run.log).not.toHaveBeenCalled()
    expect(sequences.find('Padded')?.playing).toBe(true)
    sequences.dispose()
  })

  // Each player of it, and each sequence it is a sub-sequence of, baked its Player track again;
  // then every one was baked as the run began, played or not.
  it('carries a Player binding’s keys into the avatar’s frame once a run, at its first play', async () => {
    const frame = {
      own: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      keyedIn: { position: [10, 0, 0], rotation: [0, 90, 0], scale: [1, 1, 1] },
      under: null,
      avatarIn: null,
    } satisfies ReturnType<SceneAvatar['frameOf']>
    const frameOf = vi.fn(() => frame)
    const nest = { id: 'sub', path: INTRO, start: 0, duration: SECOND, offset: 0 }
    const outer = putSub(emptySequence('cinematic', 'a'), nest)
    const sequences = createGameSequences(
      [module(INTRO, walk()), module(OUTRO, outer)],
      {
        players: ['First', 'Second'].flatMap(name => [
          player(name, { sequence: INTRO, when: 'script' }),
          player(`${name} outer`, { sequence: OUTRO, when: 'script' }),
        ]),
        avatar: { id: 'start', frameOf },
      },
      stage().stage,
      host(),
    )
    await settle()
    expect(frameOf).not.toHaveBeenCalled()
    for (const name of ['First', 'First outer', 'Second', 'Second outer'])
      sequences.find(name)?.play()
    await settle()
    expect(frameOf).toHaveBeenCalledOnce()
    sequences.dispose()
  })

  // Baked over the sub-sequence's own range: past its end the avatar stood still, the stand-in
  // walking on along its extrapolation.
  it('carries a Player binding of a sub-sequence as far as a section plays it, past its end', async () => {
    const walking = walk()
    const track = walking.bindings[0]?.tracks[0]
    if (!track) throw new Error('a transform track')
    // A second long, walking on past its last key: the section plays it two seconds.
    const inner: Sequence = {
      ...walking,
      end: SECOND,
      bindings: walking.bindings.map(binding => ({
        ...binding,
        tracks: [
          {
            ...track,
            channels: track.channels.map(channel => ({ ...channel, postInfinity: 'linear' })),
          },
        ],
      })),
    }
    const nest = { id: 'sub', path: INTRO, start: 0, duration: 2 * SECOND, offset: 0 }
    const outer = putSub({ ...emptySequence('cinematic', 'a'), end: 2 * SECOND }, nest)
    const start = createActor('playerStart')
    const specs: SequenceSpec[] = []
    const run = {
      ...host(),
      // `as`: the members of the engine a sequence player reaches; the spec it is made with kept.
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: async (_root: unknown, spec: SequenceSpec) => {
            specs.push(spec)
            return engineSequence()
          },
        },
      } as unknown as Engine,
      // `as`: the avatar's object is only handed to its track, which the spec never plays.
      bound: (id: string) => (id === 'start' ? { actor: start, object: {} as Object3D } : null),
    }
    // The avatar hangs under a group 5 m along X: a metre walked is at −4 m in its frame.
    const frame = {
      own: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      keyedIn: null,
      under: null,
      avatarIn: { position: [5, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    } satisfies ReturnType<SceneAvatar['frameOf']>
    const sequences = createGameSequences(
      [module(INTRO, inner), module(OUTRO, outer)],
      {
        players: [player('Outer', { sequence: OUTRO })],
        avatar: { id: 'start', frameOf: () => frame },
      },
      stage().stage,
      run,
    )
    sequences.start()
    await settle()
    const moved = specs[0]?.tracks.find(one => one.kind === 'transform')
    if (moved?.kind !== 'transform') throw new Error('a transform track')
    const last = moved.position?.x?.keys.at(-1)
    expect(last?.time).toBeCloseTo(2, 6)
    expect(last?.value).toBeCloseTo(-3, 4)
    sequences.dispose()
  })

  // Read as far as the longest section of any sequence, played or not: played alone, or under a
  // shorter section, it was baked frame by frame all that way at its first play.
  it('carries a Player binding only as far as the play it is in reads it', async () => {
    const walking = walk()
    const track = walking.bindings[0]?.tracks[0]
    if (!track) throw new Error('a transform track')
    // A second long, walking on past its last key.
    const inner: Sequence = {
      ...walking,
      end: SECOND,
      bindings: walking.bindings.map(binding => ({
        ...binding,
        tracks: [
          {
            ...track,
            channels: track.channels.map(channel => ({ ...channel, postInfinity: 'linear' })),
          },
        ],
      })),
    }
    const section = (seconds: number) =>
      putSub(
        { ...emptySequence('cinematic', 'a'), end: seconds * SECOND },
        { id: 'sub', path: INTRO, start: 0, duration: seconds * SECOND, offset: 0 },
      )
    const start = createActor('playerStart')
    const frame = {
      own: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      keyedIn: null,
      under: null,
      avatarIn: null,
    } satisfies ReturnType<SceneAvatar['frameOf']>
    /** The time of the last key the engine got for the avatar's X, its sequence played by `played`. */
    const lastKey = async (played: string) => {
      const specs: SequenceSpec[] = []
      const run = {
        ...host(),
        // `as`: the members of the engine a sequence player reaches; the spec it is made with kept.
        engine: {
          camera: { perspective: () => ({}) },
          animation: {
            sequence: async (_root: unknown, spec: SequenceSpec) => {
              specs.push(spec)
              return engineSequence()
            },
          },
        } as unknown as Engine,
        // `as`: the avatar's object is only handed to its track, which the spec never plays.
        bound: (id: string) => (id === 'start' ? { actor: start, object: {} as Object3D } : null),
      }
      const sequences = createGameSequences(
        // A minute-long section of a sequence never played here.
        [module(INTRO, inner), module(OUTRO, section(2)), module(SILENT, section(60))],
        {
          players: [player('Played', { sequence: played })],
          avatar: { id: 'start', frameOf: () => frame },
        },
        stage().stage,
        run,
      )
      sequences.start()
      await settle()
      sequences.dispose()
      const moved = specs[0]?.tracks.find(one => one.kind === 'transform')
      if (moved?.kind !== 'transform') throw new Error('a transform track')
      return { time: moved.position?.x?.keys.at(-1)?.time, keys: moved.position?.x?.keys.length }
    }
    const alone = await lastKey(INTRO)
    expect(alone.time).toBeCloseTo(1, 6)
    expect(alone.keys).toBeLessThan(walking.fps + 8)
    expect((await lastKey(OUTRO)).time).toBeCloseTo(2, 6)
  })

  it('says a sequence the game does not have, and plays nothing for it', () => {
    const run = host()
    createGameSequences(
      [],
      { players: [player('Lost', { sequence: INTRO })], avatar: null },
      stage().stage,
      run,
    )
    expect(run.log).toHaveBeenCalledWith('warning', expect.stringContaining(INTRO))
  })

  it('holds the controls, the avatar and the HUD while one plays, once for all who ask', async () => {
    const recorded = stage()
    const asks = { lockControls: true, hidePlayer: true, hideHud: true }
    const sequences = createGameSequences(
      [module(INTRO), module(OUTRO)],
      {
        players: [
          player('One', { sequence: INTRO, ...asks }),
          player('Two', { sequence: OUTRO, when: 'script', lockControls: true }),
        ],
        avatar: null,
      },
      recorded.stage,
      host(),
    )
    sequences.start()
    expect(recorded.calls).toEqual(['controls true', 'avatar true', 'hud true'])
    sequences.find('Two')?.play()
    sequences.find('One')?.stop()
    // Two still locks the controls: only the avatar and the HUD come back.
    expect(recorded.calls.slice(3)).toEqual(['avatar false', 'hud false'])
    sequences.dispose()
    expect(recorded.calls.at(-1)).toBe('controls false')
  })

  it('ends a play on its skip key as if it had finished, then does what follows its end', async () => {
    const down: string[] = []
    const recorded = stage(down)
    const sequences = createGameSequences(
      [module(INTRO), module(OUTRO)],
      {
        players: [
          player('Intro', {
            sequence: INTRO,
            skipKey: 'Space',
            lockControls: true,
            atEnd: 'playSequence',
            endSequence: OUTRO,
          }),
          player('Outro', {
            sequence: OUTRO,
            when: 'script',
            lockControls: true,
            atEnd: 'openScene',
            endScene: { scene: 'Scenes/Town.scene.json', start: 'Gate' },
          }),
        ],
        avatar: null,
      },
      recorded.stage,
      host(),
    )
    sequences.start()
    const finished = vi.fn()
    sequences.find(INTRO)?.onFinished(finished)
    sequences.step(0.1)
    down.push('Space')
    sequences.step(0.1)
    await settle()
    expect(finished).toHaveBeenCalledOnce()
    // The outro plays on from the intro: the controls stay locked throughout.
    expect(recorded.calls).toEqual(['controls true'])
    // It has no key of its own: the next frame's press skips nothing more.
    sequences.step(0.1)
    await settle()
    expect(recorded.calls).toEqual(['controls true'])
    // Stopped by a script, it ends without taking the player anywhere.
    sequences.find(OUTRO)?.stop()
    expect(recorded.calls).toEqual(['controls true', 'controls false'])
    sequences.dispose()
  })

  // Read as typed, a key name with a space around it was never pressed.
  it('hears a skip key named with spaces around it, as its event is', async () => {
    const sequences = createGameSequences(
      [module(INTRO)],
      { players: [player('Padded', { sequence: INTRO, skipKey: ' Space ' })], avatar: null },
      stage(['Space']).stage,
      host(),
    )
    sequences.start()
    const finished = vi.fn()
    sequences.find('Padded')?.onFinished(finished)
    sequences.step(0.1)
    sequences.step(0.1)
    await settle()
    expect(finished).toHaveBeenCalledOnce()
    sequences.dispose()
  })

  it('opens the scene its end names once it has finished, not once a script stops it', async () => {
    const recorded = stage(['Space'])
    const travel = { atEnd: 'openScene', endScene: { scene: 'Scenes/Town.scene.json' } }
    const sequences = createGameSequences(
      [module(INTRO)],
      {
        players: [
          player('Stopped', { sequence: INTRO, ...travel }),
          player('Skipped', { sequence: INTRO, skipKey: 'Space', ...travel }),
        ],
        avatar: null,
      },
      recorded.stage,
      host(),
    )
    sequences.start()
    sequences.find('Stopped')?.stop()
    // The scene's first frame, then the press: the play is skipped.
    sequences.step(0.1)
    sequences.step(0.1)
    await settle()
    expect(recorded.calls).toEqual(['scene Scenes/Town.scene.json '])
    sequences.dispose()
  })

  it('skips nothing on the press that started the play: its key is heard from the next frame', async () => {
    const down: string[] = []
    const recorded = stage(down)
    const sequences = createGameSequences(
      [module(INTRO)],
      {
        players: [
          player('Door', { sequence: INTRO, when: 'event', event: 'Use', skipKey: 'KeyE' }),
        ],
        avatar: null,
      },
      recorded.stage,
      host(),
    )
    sequences.start()
    const finished = vi.fn()
    sequences.find('Door')?.onFinished(finished)
    // A script plays it as E goes down, before the sequences' step of that frame.
    down.push('KeyE')
    recorded.heard.get('Use')?.()
    sequences.step(0.1)
    await settle()
    expect(finished).not.toHaveBeenCalled()
    // E pressed on a later frame skips it.
    sequences.step(0.1)
    await settle()
    expect(finished).toHaveBeenCalledOnce()
    sequences.dispose()
  })

  it('holds the avatar while a play moves it, and lets it go before the controls come back', () => {
    const recorded = stage()
    const sequences = createGameSequences(
      [module(INTRO, walk()), module(OUTRO, walk()), module(SILENT)],
      {
        players: [
          player('Walk', { sequence: INTRO, lockControls: true }),
          player('Still', { sequence: SILENT, when: 'script' }),
        ],
        avatar,
      },
      recorded.stage,
      host(),
    )
    // The game begins: Walk plays.
    sequences.start()
    // A pause neither ends the play nor begins another: the avatar stays held, given back once.
    sequences.find('Walk')?.pause()
    sequences.find('Walk')?.play()
    expect(recorded.calls).toEqual(['drive true', 'controls true'])
    sequences.find('Walk')?.stop()
    sequences.find('Walk')?.stop()
    expect(recorded.calls.slice(2)).toEqual(['drive false', 'controls false'])
    // A sequence a script plays alone moves the avatar too; one that never moves it holds nothing.
    sequences.find(OUTRO)?.play()
    sequences.find(OUTRO)?.stop()
    sequences.find('Still')?.play()
    sequences.find('Still')?.stop()
    expect(recorded.calls.slice(4)).toEqual(['drive true', 'drive false'])
    sequences.dispose()
  })
})

describe('a sequence a script plays with its own settings', () => {
  it('plays it anew, each setting left out at a Sequence Player’s default', async () => {
    const run = recording()
    const sequences = createGameSequences(
      [module(INTRO)],
      { players: [], avatar: null },
      stage().stage,
      run.host,
    )
    const plain = sequences.launch('Intro', undefined)
    await settle()
    expect(plain?.name).toBe('Intro')
    expect(plain?.playing).toBe(true)
    expect(run.specs[0]).toMatchObject({ playRate: 1, loopCount: 0, pauseAtEnd: false })
    // Not the play `game.sequence` finds: a play of its own.
    expect(plain).not.toBe(sequences.find('Intro'))
    const fast = sequences.launch(INTRO, { loop: true, playRate: 2, pauseAtEnd: true })
    await settle()
    expect(run.specs[1]).toMatchObject({ playRate: 2, loopCount: -1, pauseAtEnd: true })
    expect(fast?.loop).toBe(true)
    // One play of a sequence a script began at a time: the last call's is stopped.
    expect(plain?.playing).toBe(false)
    sequences.dispose()
  })

  it('holds what it asks, given back on a stop, on a skip, at its end and when the run ends', async () => {
    const down: string[] = []
    const recorded = stage(down)
    const sequences = createGameSequences(
      [module(INTRO), module(OUTRO)],
      { players: [], avatar: null },
      recorded.stage,
      host(),
    )
    sequences.launch('Intro', { lockControls: true, hidePlayer: true, hideHud: true })?.stop()
    expect(recorded.calls.splice(0)).toEqual([
      'controls true',
      'avatar true',
      'hud true',
      'controls false',
      'avatar false',
      'hud false',
    ])
    const travel = { scene: 'Scenes/Town.scene.json', start: 'Gate' }
    sequences.launch('Intro', {
      lockControls: true,
      skipKey: ' Space ',
      atEnd: 'openScene',
      endScene: travel,
    })
    // The press of the frame it began on skips nothing; the next frame's does.
    down.push('Space')
    sequences.step(0.1)
    await settle()
    expect(recorded.calls).toEqual(['controls true'])
    sequences.step(0.1)
    await settle()
    // What follows its end first, then the controls back.
    expect(recorded.calls.splice(0)).toEqual([
      'controls true',
      'scene Scenes/Town.scene.json Gate',
      'controls false',
    ])
    down.length = 0
    sequences.launch('Outro', { hideHud: true })
    sequences.dispose()
    expect(recorded.calls).toEqual(['hud true', 'hud false'])
    // A script's `game` kept past the run plays nothing.
    expect(sequences.launch('Outro', {})).toBeNull()
  })

  it('gives back what it holds when its sequence cannot be made, and says why', async () => {
    const recorded = stage()
    // An engine that refuses every sequence it is given.
    const failing = host(async () => {
      throw new Error('refused')
    })
    const sequences = createGameSequences(
      [module(INTRO)],
      { players: [], avatar: null },
      recorded.stage,
      failing,
    )
    sequences.launch('Intro', { lockControls: true })
    await settle()
    expect(recorded.calls).toEqual(['controls true', 'controls false'])
    expect(failing.log).toHaveBeenCalledWith('warning', 'Intro: refused')
    sequences.dispose()
  })

  it('refuses a setting it does not know and a sequence the game lacks, and finds a player by name', () => {
    const run = host()
    const sequences = createGameSequences(
      [module(INTRO), module(OUTRO)],
      { players: [player('Credits', { sequence: OUTRO, when: 'script' })], avatar: null },
      stage().stage,
      run,
    )
    expect(sequences.launch('Intro', { lockControl: true })).toBeNull()
    expect(sequences.launch('Intro', { playRate: 0 })).toBeNull()
    expect(sequences.launch('Nothing', {})).toBeNull()
    expect(run.log).toHaveBeenCalledTimes(3)
    expect(run.log).toHaveBeenLastCalledWith(
      'warning',
      "game.playSequence('Nothing'): the game has no sequence Nothing to play",
    )
    // Asked by a button, not a script: the log names the button.
    expect(
      sequences.launch('Nothing', {}, "button 'Play' of interface GUI/Menu.ui.json"),
    ).toBeNull()
    expect(run.log).toHaveBeenLastCalledWith(
      'warning',
      "button 'Play' of interface GUI/Menu.ui.json: the game has no sequence Nothing to play",
    )
    // A Sequence Player's own name: its sequence, played anew with the call's settings.
    const credits = sequences.launch('Credits', {})
    expect(credits?.name).toBe('Outro')
    expect(credits).not.toBe(sequences.find('Credits'))
    sequences.dispose()
  })

  it('plays a sequence by its path or file name as the scene’s first player of it, its overrides kept', async () => {
    const crate = createActor('mesh', { name: 'Crate' })
    const intro = bindActors(emptySequence('cinematic', 'a'), [crate], newIds())
    const bindingId = intro.bindings[0]?.id ?? ''
    const bound = vi.fn((_actorId: string) => null)
    const opening = player('Opening', {
      sequence: INTRO,
      when: 'script',
      bindings: { [bindingId]: 'statue' },
    })
    const sequences = createGameSequences(
      [module(INTRO, intro)],
      { players: [opening], avatar: null },
      stage().stage,
      { ...host(), bound },
    )
    sequences.launch('Intro', {})
    await settle()
    // As `game.sequence('Intro')` finds it: that player's play, the statue in the crate's place.
    expect(bound).toHaveBeenCalledWith('statue')
    expect(bound).not.toHaveBeenCalledWith(crate.id)
    sequences.dispose()
  })

  it('gives back what it held, its end done, when a script plays it again as it ends', async () => {
    const recorded = stage()
    const run = host()
    const sequences = createGameSequences(
      [module(INTRO)],
      { players: [], avatar: null },
      recorded.stage,
      run,
    )
    const town = { scene: 'Scenes/Town.scene.json' }
    const first = sequences.launch('Intro', {
      lockControls: true,
      atEnd: 'openScene',
      endScene: town,
    })
    // Its own listener plays it again as it ends, holding the same.
    const again: (SequenceHandle | null)[] = []
    first?.onFinished(() => void again.push(sequences.launch('Intro', { lockControls: true })))
    await settle()
    first?.skip()
    await settle()
    expect(recorded.calls.splice(0)).toEqual([
      'controls true',
      'scene Scenes/Town.scene.json ',
      'controls false',
      'controls true',
    ])
    // A script hearing its end on the bus, as well.
    run.emit.mockImplementationOnce((event: string) => {
      if (event === 'SequenceFinished') again.push(sequences.launch('Intro', { hideHud: true }))
    })
    again[0]?.skip()
    await settle()
    expect(recorded.calls.splice(0)).toEqual(['controls false', 'hud true'])
    again[1]?.stop()
    expect(recorded.calls).toEqual(['hud false'])
    sequences.dispose()
  })

  it('leaves the handle of a play a later call replaced doing nothing', async () => {
    const run = host()
    const sequences = createGameSequences(
      [module(INTRO)],
      { players: [], avatar: null },
      stage().stage,
      run,
    )
    const replaced = sequences.launch('Intro', {})
    sequences.launch('Intro', {})
    await settle()
    replaced?.play()
    replaced?.skip()
    await settle()
    expect(replaced?.playing).toBe(false)
    expect(run.emit).not.toHaveBeenCalled()
    sequences.dispose()
  })
})

describe('what a sequence’s events do then, in the game', () => {
  it('does nothing an event says then once a script stopped the play on an earlier one', async () => {
    const run = recording()
    const recorded = stage()
    const town: EventThen = { kind: 'openScene', travel: { scene: 'Scenes/Town.scene.json' } }
    const halt = putEvent(emptySequence('cinematic', 'a'), { id: 'e1', at: 0, name: 'Halt' })
    const intro = putEvent(halt, { id: 'e2', at: SECOND / 2, name: 'Leave', then: town })
    const sequences = createGameSequences(
      [module(INTRO, intro)],
      { players: [], avatar: null },
      recorded.stage,
      run.host,
    )
    const played = sequences.find('Intro')
    run.host.emit.mockImplementation((event: string) => {
      if (event === 'Halt') played?.stop()
    })
    played?.play()
    await settle()
    // One sweep passing both, as a long frame or a skip does.
    run.pass(0)
    expect(recorded.calls).toEqual([])
    sequences.dispose()
  })

  it('does it each time the head passes the event, as an end does, the bus told of the event', async () => {
    const run = recording()
    const recorded = stage()
    const town: EventThen = { kind: 'openScene', travel: { scene: 'Scenes/Town.scene.json' } }
    const events = [
      { id: 'e1', at: 0, name: 'Leave', then: town },
      { id: 'e2', at: SECOND / 2, name: 'Roll', then: { kind: 'playSequence', sequence: 'Outro' } },
      { id: 'e3', at: SECOND, name: 'Lost', then: { kind: 'playSequence', sequence: 'Gone' } },
      // Left to choose: it does nothing.
      { id: 'e4', at: SECOND, name: 'Unset', then: { kind: 'openScene' } },
    ] satisfies Sequence['events']
    const intro = events.reduce(
      (made, event) => putEvent(made, event),
      emptySequence('cinematic', 'a'),
    )
    const sequences = createGameSequences(
      [module(INTRO, intro), module(OUTRO)],
      { players: [], avatar: null },
      recorded.stage,
      run.host,
    )
    sequences.find('Intro')?.play()
    await settle()
    run.pass(0)
    expect(recorded.calls).toEqual(['scene Scenes/Town.scene.json '])
    expect(sequences.find('Outro')?.playing).toBe(true)
    expect(run.host.log).toHaveBeenCalledWith(
      'warning',
      'Intro › Lost: the game has no sequence Gone to play',
    )
    expect(run.host.emit.mock.calls.map(([event]) => event)).toEqual([
      'Leave',
      'Roll',
      'Lost',
      'Unset',
    ])
    // Another lap: it does it again.
    run.pass(0)
    expect(recorded.calls).toEqual([
      'scene Scenes/Town.scene.json ',
      'scene Scenes/Town.scene.json ',
    ])
    sequences.dispose()
  })
})

describe('the actors a sequence plays in a scene', () => {
  const crate = createActor('mesh', { name: 'Crate' })
  const camera = createActor('camera', { name: 'Cam' })
  const ghost = createActor('mesh', { name: 'Ghost' })
  let serial = 0
  const ids = () => `b${++serial}`

  /** A sequence binding the crate, the camera on air, and a ghost it spawns. */
  function film(): Sequence {
    const bound = bindActors(emptySequence('cinematic', 'a'), [crate, camera, ghost], ids)
    return addCut(spawnActors(bound, [ghost]), { id: 'cut', cameraId: camera.id, start: 0 })
  }
  const bindingOf = (sequence: Sequence, actorId: string) =>
    sequence.bindings.find(binding => binding.actorId === actorId)

  it('keeps every binding its own where nothing stands in for it', () => {
    const sequence = film()
    expect(castSequence(sequence, { overrides: {}, avatar: { ...avatar, id: 'hero' } })).toBe(
      sequence,
    )
  })

  it('puts the actor an override names in a binding’s place, the cuts following the camera', () => {
    const sequence = film()
    const cameraBinding = bindingOf(sequence, camera.id)?.id ?? ''
    const ghostBinding = bindingOf(sequence, ghost.id)?.id ?? ''
    const cast = castSequence(sequence, {
      overrides: { [cameraBinding]: 'otherCam', [ghostBinding]: 'statue' },
      avatar: null,
    })
    expect(cast.bindings.map(binding => binding.actorId)).toEqual([crate.id, 'otherCam', 'statue'])
    expect(cast.cuts[0]?.cameraId).toBe('otherCam')
    // An actor of the scene plays the ghost: the sequence spawns none.
    expect(cast.bindings[2]?.spawn).toBeUndefined()
  })

  // A scene's rail put in the place of the sequence's own: its camera hung on a rail never built.
  it('hangs what it carries under the actor an override puts in its parent’s place', () => {
    const rail = createActor('cameraRail')
    const lens = { ...createActor('camera', { name: 'Lens' }), parentId: rail.id }
    const carried = [rail, lens]
    const sequence = spawnActors(bindActors(emptySequence('cinematic', 'a'), carried, ids), carried)
    const railBinding = bindingOf(sequence, rail.id)?.id ?? ''

    const cast = castSequence(sequence, { overrides: { [railBinding]: 'sceneRail' }, avatar: null })

    expect(bindingOf(cast, lens.id)?.spawn?.parentId).toBe('sceneRail')
  })

  it('plays the Player binding on the avatar, and nothing of it without one', () => {
    const sequence = film()
    const crateBinding = bindingOf(sequence, crate.id)?.id ?? ''
    const ghostBinding = bindingOf(sequence, ghost.id)?.id ?? ''
    const marked = markPlayer(sequence, [crateBinding, ghostBinding], true)
    const cast = castSequence(marked, { overrides: { [crateBinding]: 'ignored' }, avatar })
    expect(cast.bindings[0]).toMatchObject({ actorId: 'start', player: true })
    // A spawnable standing in for the player: the avatar plays it, nothing is spawned.
    expect(cast.bindings[2]).toMatchObject({ actorId: 'start', player: true })
    expect(cast.bindings[2]?.spawn).toBeUndefined()
    const alone = castSequence(marked, { overrides: {}, avatar: null })
    expect(alone.bindings.map(binding => binding.actorId)).toEqual([camera.id])
  })

  it('writes a Player binding’s keys where its stand-in stood: in its parent’s frame', () => {
    const sequence = walk()
    // The stand-in hangs under a parent 10 m along X turned a quarter left; the avatar at the root.
    const frame = {
      own: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      keyedIn: { position: [10, 0, 0], rotation: [0, 90, 0], scale: [1, 1, 1] },
      under: null,
      avatarIn: null,
    } satisfies ReturnType<SceneAvatar['frameOf']>
    const cast = castSequence(sequence, {
      overrides: {},
      avatar: { id: 'start', frameOf: () => frame },
    })
    const channels = cast.bindings[0]?.tracks[0]?.channels ?? []
    const at = (time: number) =>
      channels.map(channel => valueAt(channel.keys, time, channel) ?? Number.NaN)
    // A metre along the stand-in's X is a metre along the world's −Z, from the parent's place.
    const close = (values: number[], expected: number[]) =>
      expected.forEach((value, axis) => expect(values[axis]).toBeCloseTo(value, 4))
    close(at(0), [10, 0, -0, 0, 90, 0, 1, 1, 1])
    close(at(SECOND / 2), [10, 0, -0.5, 0, 90, 0, 1, 1, 1])
    close(at(SECOND), [10, 0, -1, 0, 90, 0, 1, 1, 1])
    // One frame for both: the keys are the avatar's as they are.
    const same = castSequence(sequence, { overrides: {}, avatar })
    expect(same.bindings[0]?.tracks).toBe(sequence.bindings[0]?.tracks)
  })
})

describe('what the game holds of its sequences from one scene to the next', () => {
  /** A node as a cut camera reads it: where it stands. */
  const standing = (): Object3D =>
    // `as`: a stand-in carrying only the members a cut camera reads and writes.
    ({
      position: {},
      quaternion: {},
      updateWorldMatrix: () => {},
      updateMatrixWorld: () => {},
      getWorldPosition: () => {},
      getWorldQuaternion: () => {},
    }) as unknown as Object3D

  /** The engine's sequence with a head a seek moves. */
  const seekable = () => ({
    ...engineSequence(),
    seek(at: number) {
      this.time = at
    },
  })

  /**
   * One run of a scene: its engine keeps each spec and the sequence it made — a head that seeks,
   * whose events and end a test tells —, and every actor id answers, as a scene sharing the ids of
   * the last would; what the run spawns is kept.
   */
  function sceneRun() {
    const specs: SequenceSpec[] = []
    /** Each sequence made, as far as a test reads and moves its head. */
    const made: Pick<ReturnType<typeof seekable>, 'time' | 'playing' | 'seek'>[] = []
    const heard: Heard[] = []
    const ends: (() => void)[] = []
    const objects = new Map<string, Object3D>()
    /** The node of the scene's actor `id`: one a run. */
    const objectOf = (id: string) => {
      const known = objects.get(id)
      if (known) return known
      const object = standing()
      objects.set(id, object)
      return object
    }
    const spawned: Object3D[] = []
    const host = {
      // `as`: the members of the engine a sequence player reaches.
      engine: {
        camera: { perspective: standing },
        animation: {
          sequence: async (_root: unknown, spec: SequenceSpec) => {
            specs.push(spec)
            const one = {
              ...seekable(),
              onEvent: (listener: Heard) => void heard.push(listener),
              onFinished: (listener: () => void) => void ends.push(listener),
            }
            made.push(one)
            return one
          },
        },
      } as unknown as Engine,
      world: {} as unknown as World,
      bound: (id: string) => ({ actor: createActor('mesh', { name: id }), object: objectOf(id) }),
      model: () => null,
      emit: vi.fn(),
      log: vi.fn(),
      spawn: (actor: Actor) => {
        const object = standing()
        spawned.push(object)
        return { actor, object, presence: { spawned: true }, remove: () => {} }
      },
    }
    /** What the `at`-th sequence made moves, by node. */
    const moved = (at: number) =>
      (specs[at]?.tracks ?? []).flatMap(track => (track.kind === 'transform' ? [track.target] : []))
    const cuts = (at: number) => specs[at]?.tracks.filter(track => track.kind === 'cameraCut') ?? []
    /** The head of the `at`-th sequence made passes every event it was given. */
    const pass = (at: number) => {
      for (const track of specs[at]?.tracks ?? [])
        if (track.kind === 'event')
          for (const key of track.keys) heard[at]?.(key.name, key.payload, key.time)
    }
    return { host, specs, made, ends, objectOf, spawned, moved, cuts, pass }
  }

  const crate = createActor('mesh', { name: 'Crate' })
  const hero = createActor('mesh', { name: 'Hero' })
  const lens = createActor('camera', { name: 'Lens' })

  /**
   * A film moving a crate of its scene, the player through his stand-in, and a camera it carries,
   * on air from the start; an event where the head will stand as the scene changes, another later.
   */
  function film(): Sequence {
    const ids = newIds()
    let made = emptySequence('cinematic', 'a')
    for (const actor of [crate, hero, lens]) {
      const track = ensureTrack(made, actor, { property: 'transform' }, ids)
      made = setKeys(
        setKeys(track.sequence, track.trackId, 0, [0, 0, 0], 'linear'),
        track.trackId,
        SECOND,
        [1, 0, 0],
        'linear',
      )
    }
    const heroBinding = made.bindings.find(binding => binding.actorId === hero.id)?.id ?? ''
    made = markPlayer(spawnActors(made, [lens]), [heroBinding], true)
    made = putEvent(made, { id: 'e1', at: 1.5 * SECOND, name: 'AtHead' })
    made = putEvent(made, { id: 'e2', at: 2 * SECOND, name: 'Later' })
    return addCut(made, { id: 'cut', cameraId: lens.id, start: 0 })
  }

  const avatarIn = (id: string): SceneAvatar => ({ id, frameOf: () => null })
  const holding = { lockControls: true, hideHud: true }
  const carriedPlayer = () => player('Film', { sequence: INTRO, carryOver: true, ...holding })
  /** The play of a Sequence Player Film carried over from a scene before, as it was written. */
  const carriedFilm: CarriedPlay = {
    path: INTRO,
    settings: {},
    who: 'Film',
    launched: false,
    overrides: {},
    time: 1,
    playing: true,
    told: true,
  }

  it('plays the game’s start sequence once, as the first scene begins, after the scene’s own', async () => {
    const first = sceneRun()
    const recorded = stage(['Space'])
    const carry: SequenceCarry = {
      opening: { sequence: 'Intro', lockControls: true, skipKey: 'Space' },
      carried: [],
    }
    const scene = { players: [player('Own', { sequence: OUTRO, hideHud: true })], avatar: null }
    const modules = [module(INTRO), module(OUTRO)]
    const sequences = createGameSequences(modules, scene, recorded.stage, first.host, carry)
    // The scene still loading: nothing of it plays yet, and the game keeps it.
    expect(carry.opening).not.toBeNull()
    sequences.start()
    expect(carry.opening).toBeNull()
    // Begun right after the scene's own start player.
    expect(recorded.calls).toEqual(['hud true', 'controls true'])
    await settle()
    expect(first.specs).toHaveLength(2)
    // Its settings are its own: skipped by its key from the next frame, its hold given back.
    sequences.step(0.1)
    sequences.step(0.1)
    await settle()
    expect(recorded.calls.slice(2)).toEqual(['controls false'])
    sequences.dispose()
    // The scene again, or another: the start sequence is not played again.
    const again = sceneRun()
    const next = createGameSequences(modules, scene, stage().stage, again.host, carry)
    next.start()
    await settle()
    expect(again.specs).toHaveLength(1)
    next.dispose()
  })

  it('says a start sequence the game lacks, and plays nothing for it', () => {
    const run = sceneRun()
    const carry: SequenceCarry = { opening: { sequence: 'Gone' }, carried: [] }
    const sequences = createGameSequences(
      [module(INTRO)],
      { players: [], avatar: null },
      stage().stage,
      run.host,
      carry,
    )
    sequences.start()
    expect(run.host.log).toHaveBeenCalledWith(
      'warning',
      'The start sequence of the game mode: the game has no sequence Gone to play',
    )
    sequences.dispose()
  })

  it('plays on in the next scene a play that carries over: its own actors and cuts, the new avatar', async () => {
    const carry: SequenceCarry = { opening: null, carried: [] }
    const modules = [module(INTRO, film())]
    const left = sceneRun()
    const leftStage = stage()
    const leaving = createGameSequences(
      modules,
      { players: [carriedPlayer()], avatar: avatarIn('startA') },
      leftStage.stage,
      left.host,
      carry,
    )
    leaving.start()
    await settle()
    // In its own scene: the crate, the avatar and the camera it carries.
    expect(left.moved(0)).toEqual(
      expect.arrayContaining([left.objectOf(crate.id), left.objectOf('startA')]),
    )
    expect(left.moved(0)).toHaveLength(3)
    left.made[0]?.seek(1.5)
    // The scene changes: what it held is given back with the scene, the play is noted.
    leaving.dispose()
    expect(leftStage.calls).toEqual([
      'drive true',
      'controls true',
      'hud true',
      'drive false',
      'controls false',
      'hud false',
    ])
    // Of its Sequence Player, only how it plays: not the actor.
    expect(carry.carried).toEqual([
      expect.objectContaining({
        path: INTRO,
        who: 'Film',
        time: 1.5,
        playing: true,
        settings: { carryOver: true, ...holding },
      }),
    ])

    const entered = sceneRun()
    const enteredStage = stage()
    const arriving = createGameSequences(
      modules,
      { players: [], avatar: avatarIn('startB') },
      enteredStage.stage,
      entered.host,
      carry,
    )
    // Nothing before this scene's game begins.
    await settle()
    expect(entered.specs).toEqual([])
    arriving.start()
    expect(carry.carried).toEqual([])
    // Held again here, the next avatar moved.
    expect(enteredStage.calls).toEqual(['drive true', 'controls true', 'hud true'])
    await settle()
    // Of this scene, only its avatar: the crate's binding plays nothing, an actor here sharing its id
    // neither; the camera it carries is built again, and its cut is on air.
    const [carriedLens] = entered.spawned
    expect(entered.moved(0)).toHaveLength(2)
    expect(entered.moved(0)).toEqual(
      expect.arrayContaining([entered.objectOf('startB'), carriedLens]),
    )
    expect(entered.moved(0)).not.toContain(entered.objectOf(crate.id))
    expect(entered.cuts(0)).toHaveLength(1)
    // On from where its head stood, playing; the event standing there is not told again.
    expect(entered.made[0]).toMatchObject({ time: 1.5, playing: true })
    entered.pass(0)
    expect(entered.host.emit).toHaveBeenCalledWith('Later', null)
    expect(entered.host.emit).not.toHaveBeenCalledWith('AtHead', null)
    // Its end gives back what it holds, once.
    for (const end of entered.ends) end()
    expect(enteredStage.calls.slice(3)).toEqual(['drive false', 'controls false', 'hud false'])
    arriving.dispose()
    expect(enteredStage.calls).toHaveLength(6)
    // Ended, it carries on no further.
    expect(carry.carried).toEqual([])
  })

  it('gives back what a carried play holds once at the end of the game, and carries a paused one paused', async () => {
    const carry: SequenceCarry = {
      opening: null,
      carried: [{ ...carriedFilm, settings: holding, time: 0.5, playing: false }],
    }
    const run = sceneRun()
    const recorded = stage()
    const sequences = createGameSequences(
      [module(INTRO, film())],
      { players: [], avatar: null },
      recorded.stage,
      run.host,
      carry,
    )
    sequences.start()
    await settle()
    expect(run.made[0]).toMatchObject({ time: 0.5, playing: false })
    sequences.dispose()
    expect(recorded.calls).toEqual(['controls true', 'hud true', 'controls false', 'hud false'])
  })

  it('stops with the scene a play that does not carry over, as a change of scene always did', async () => {
    const carry: SequenceCarry = { opening: null, carried: [] }
    const modules = [module(INTRO, film())]
    const left = sceneRun()
    const leaving = createGameSequences(
      modules,
      { players: [player('Film', { sequence: INTRO })], avatar: avatarIn('startA') },
      stage().stage,
      left.host,
      carry,
    )
    leaving.start()
    // A script's play, carrying over, ended before the change: nothing of it either.
    leaving.launch('Intro', { carryOver: true })?.stop()
    await settle()
    leaving.dispose()
    expect(carry.carried).toEqual([])
    const entered = sceneRun()
    const arriving = createGameSequences(
      modules,
      { players: [], avatar: avatarIn('startB') },
      stage().stage,
      entered.host,
      carry,
    )
    arriving.start()
    await settle()
    expect(entered.specs).toEqual([])
    arriving.dispose()
  })

  it('leaves what it carries to the next run when a run is let go before it began', () => {
    const carried = [carriedFilm]
    const carry: SequenceCarry = { opening: { sequence: INTRO }, carried }
    // A scene that could not start: its run is let go before the game began there.
    createGameSequences(
      [module(INTRO)],
      { players: [], avatar: null },
      stage().stage,
      sceneRun().host,
      carry,
    ).dispose()
    expect(carry).toEqual({ opening: { sequence: INTRO }, carried })
  })

  /** A run of `scene` playing `players`, on `carry`; `avatar` the id of its avatar, none without. */
  const runOf = (
    modules: readonly SequenceModule[],
    carry: SequenceCarry,
    players: ActorOf<'sequencePlayer'>[],
    scene: string,
    avatar: string | null = null,
  ) => {
    const made = sceneRun()
    const recorded = stage()
    const sequences = createGameSequences(
      modules,
      { players, avatar: avatar === null ? null : avatarIn(avatar), scene },
      recorded.stage,
      made.host,
      carry,
    )
    return { ...made, calls: recorded.calls, sequences }
  }

  // Music carrying over in both scenes played twice in the next: double sound, double spawnables.
  it('goes on as the next scene’s own start player of its sequence: one play, its head taken on', async () => {
    const carry: SequenceCarry = { opening: null, carried: [] }
    const modules = [module(INTRO, film())]
    const left = runOf(modules, carry, [carriedPlayer()], 'A', 'startA')
    left.sequences.start()
    await settle()
    left.made[0]?.seek(1.5)
    left.sequences.dispose()
    const music = player('Music', { sequence: INTRO, carryOver: true, hideHud: true })
    const entered = runOf(modules, carry, [music], 'B', 'startB')
    entered.sequences.start()
    await settle()
    expect(entered.specs).toHaveLength(1)
    expect(entered.made[0]).toMatchObject({ time: 1.5, playing: true })
    expect(entered.sequences.find('Music')).toMatchObject({ time: 1.5, playing: true })
    // The scene's player's own: what it holds, the actors of its scene.
    expect(entered.calls).toEqual(['drive true', 'hud true'])
    expect(entered.moved(0)).toContain(entered.objectOf(crate.id))
    entered.sequences.dispose()
  })

  // Paused by a script, it came back paused, holding the controls, with no handle to reach it.
  it('answers a script of the next scene with a carried play, paused as it was', async () => {
    const carry: SequenceCarry = { opening: null, carried: [] }
    const modules = [module(INTRO, film())]
    const left = runOf(modules, carry, [carriedPlayer()], 'A')
    left.sequences.start()
    await settle()
    left.made[0]?.seek(0.5)
    left.sequences.find('Film')?.pause()
    await settle()
    left.sequences.dispose()
    const entered = runOf(modules, carry, [], 'B')
    entered.sequences.start()
    await settle()
    // By its sequence, and by the Sequence Player it is the play of.
    const carried = entered.sequences.find('Intro')
    expect(entered.sequences.find('Film')).toBe(carried)
    expect(carried).toMatchObject({ playing: false, time: 0.5 })
    carried?.play()
    await settle()
    expect(entered.made[0]?.playing).toBe(true)
    carried?.stop()
    entered.sequences.dispose()
    // Held from the scene's start, given back once.
    expect(entered.calls).toEqual(['controls true', 'hud true', 'controls false', 'hud false'])
  })

  it('answers a script with the start sequence’s play, whose end it hears', async () => {
    const run = runOf([module(INTRO)], { opening: { sequence: 'Intro' }, carried: [] }, [], 'A')
    run.sequences.start()
    const opening = run.sequences.find('Intro')
    expect(opening?.playing).toBe(true)
    const finished = vi.fn()
    opening?.onFinished(finished)
    await settle()
    for (const end of run.ends) end()
    expect(finished).toHaveBeenCalledOnce()
    run.sequences.dispose()
  })

  // Keyed by its sequence, the second play carried in stopped the first.
  it('plays on every carried play of one sequence, a later call replacing only what a call began', async () => {
    const carry: SequenceCarry = { opening: null, carried: [] }
    const modules = [module(INTRO)]
    const players = [
      player('One', { sequence: INTRO, carryOver: true, lockControls: true }),
      player('Two', { sequence: INTRO, carryOver: true, hideHud: true }),
    ]
    const left = runOf(modules, carry, players, 'A')
    left.sequences.start()
    left.sequences.launch('Intro', { carryOver: true, hidePlayer: true })
    await settle()
    left.sequences.dispose()
    expect(carry.carried).toHaveLength(3)
    const entered = runOf(modules, carry, [], 'B')
    entered.sequences.start()
    await settle()
    expect(entered.calls).toEqual(['controls true', 'hud true', 'avatar true'])
    // As in the scene it came from: the play a call began, not the Sequence Players'.
    entered.sequences.launch('Intro', {})
    expect(entered.calls.slice(3)).toEqual(['avatar false'])
    entered.sequences.dispose()
  })

  // Found as `game.playSequence` finds a name, it played a Sequence Player of the first scene.
  it('finds the start sequence among the game’s sequences only, as Map Check does', async () => {
    const carry: SequenceCarry = { opening: { sequence: 'Opening' }, carried: [] }
    const opening = player('Opening', { sequence: OUTRO, when: 'script' })
    const run = runOf([module(INTRO), module(OUTRO)], carry, [opening], 'A')
    run.sequences.start()
    await settle()
    expect(run.specs).toEqual([])
    expect(run.host.log).toHaveBeenCalledWith(
      'warning',
      'The start sequence of the game mode: the game has no sequence Opening to play',
    )
    run.sequences.dispose()
  })

  // Begun in the frame the scene changed, its events at its head were told in neither scene.
  it('tells the events on the head of a carried play the engine had not swept there yet', async () => {
    const carry: SequenceCarry = { opening: null, carried: [] }
    const modules = [module(INTRO, putEvent(film(), { id: 'e0', at: 0, name: 'AtStart' }))]
    const left = runOf(modules, carry, [carriedPlayer()], 'A')
    left.sequences.start()
    await settle()
    left.sequences.dispose()
    const entered = runOf(modules, carry, [], 'B')
    entered.sequences.start()
    await settle()
    entered.pass(0)
    expect(entered.host.emit).toHaveBeenCalledWith('AtStart', null)
    entered.sequences.dispose()
  })

  // Restarted, the scene it was begun in played only its avatar and its own actors.
  it('plays the actors of the scene it was begun in when carried back there, as they stood in', async () => {
    const carry: SequenceCarry = { opening: null, carried: [] }
    const sequence = film()
    const crateBinding = sequence.bindings.find(binding => binding.actorId === crate.id)?.id ?? ''
    const modules = [module(INTRO, sequence)]
    const scripted = () => [
      player('Film', {
        sequence: INTRO,
        when: 'script',
        carryOver: true,
        bindings: { [crateBinding]: 'statue' },
      }),
    ]
    const first = runOf(modules, carry, scripted(), 'A', 'startA')
    first.sequences.start()
    first.sequences.find('Film')?.play()
    await settle()
    first.made[0]?.seek(1)
    first.sequences.dispose()
    // Away and back: the same film, back home.
    const away = runOf(modules, carry, [], 'B', 'startB')
    away.sequences.start()
    await settle()
    expect(away.moved(0)).not.toContain(away.objectOf('statue'))
    away.sequences.dispose()
    const again = runOf(modules, carry, scripted(), 'A', 'startA')
    again.sequences.start()
    await settle()
    expect(again.moved(0)).toEqual(
      expect.arrayContaining([again.objectOf('statue'), again.objectOf('startA')]),
    )
    expect(again.moved(0)).not.toContain(again.objectOf(crate.id))
    again.sequences.dispose()
  })
})

describe('the sequences of a game whose project switches the animation off', () => {
  /** The still sequences of a run of a scene of `players`: the scenes they open told to `opened`,
   *  a listener's throw to `logged`, the events they hear in `heard`. */
  function stillRun(carry?: SequenceCarry, players: ActorOf<'sequencePlayer'>[] = []) {
    const opened: string[] = []
    const logged: string[] = []
    const heard = new Map<string, () => void>()
    const still = stillSequences(
      { players },
      {
        loadScene: ({ scene }) => void opened.push(scene),
        on: (event, listener) => {
          heard.set(event, listener)
          return () => void heard.delete(event)
        },
      },
      (_level, text) => void logged.push(text),
      carry,
    )
    return { still, opened, logged, heard }
  }

  // A script asks as ever and goes on: nothing plays, nothing is thrown, nothing is said.
  it('answers every name with a still handle, the same for a name, which keeps what is set', () => {
    const { still } = stillRun()
    const intro = still.find('Sequences/Intro.seq.json')

    expect(intro).toMatchObject({ name: 'Intro', playing: false, time: 0, duration: 0 })
    expect(() => {
      intro?.seek(2)
      intro?.pause()
      still.start()
      still.entered('door')
      still.step(1)
    }).not.toThrow()
    if (intro) intro.loop = true
    expect(still.find('Intro')).toBe(intro)
    expect(still.find('Intro')?.loop).toBe(true)
    expect(still.launch('Intro', { loop: false })).toBe(intro)
    expect(intro).toMatchObject({ playing: false, time: 0 })
    expect([...still.triggers]).toEqual([])
  })

  // A game waiting for its intro to end — to open its first scene — waited for ever.
  it('ends what is played, launched or skipped at the next step, never during the call', () => {
    const { still, logged } = stillRun()
    const finished: string[] = []
    const intro = still.launch('Intro', {})
    intro?.onFinished(() => void finished.push('launched'))
    expect(finished).toEqual([])
    still.step(0.016)
    expect(finished).toEqual(['launched'])
    still.step(0.016)
    expect(finished).toEqual(['launched'])

    intro?.play()
    still.step(0.016)
    intro?.skip()
    still.step(0.016)
    expect(finished).toEqual(['launched', 'launched', 'launched'])

    // Stopped before the step: it ends without finishing.
    intro?.play()
    intro?.stop()
    still.step(0.016)
    expect(finished).toHaveLength(3)

    // A listener that throws is said, the others still told; one taken off hears nothing.
    const off = intro?.onFinished(() => void finished.push('off'))
    off?.()
    intro?.onFinished(() => {
      throw new Error('broken')
    })
    intro?.play()
    still.step(0.016)
    expect(finished).toEqual(['launched', 'launched', 'launched', 'launched'])
    expect(logged).toEqual([expect.stringContaining('Intro.onFinished')])
  })

  it('does what the end of a launch asks: a scene opened, a sequence played, which ends too', () => {
    const { still, opened } = stillRun()
    const outro: string[] = []
    still.find('Outro')?.onFinished(() => void outro.push('ended'))
    still.launch('Intro', { atEnd: 'playSequence', endSequence: 'Outro' })
    still.step(0.016)
    expect(outro).toEqual([])
    still.step(0.016)
    expect(outro).toEqual(['ended'])

    still.launch('Menu', { atEnd: 'openScene', endScene: { scene: 'Scenes/Level1.scene.json' } })
    still.step(0.016)
    expect(opened).toEqual(['Scenes/Level1.scene.json'])
  })

  // The game mode's start sequence opening the first scene at its end: the game stayed on its
  // intro scene. The plays carried over from a scene before end so too, taken out of the carry.
  it('ends the start sequence and the carried plays as the game begins', () => {
    const carry: SequenceCarry = {
      opening: {
        sequence: 'Intro',
        atEnd: 'openScene',
        endScene: { scene: 'Scenes/Level1.scene.json' },
      },
      carried: [
        {
          path: 'Sequences/Ride.seq.json',
          launched: true,
          overrides: {},
          settings: { atEnd: 'openScene', endScene: { scene: 'Scenes/Town.scene.json' } },
          who: 'Ride',
          time: 1,
          playing: true,
          told: false,
        },
      ],
    }
    const { still, opened } = stillRun(carry)
    still.start()
    expect(carry).toEqual({ opening: null, carried: [] })
    expect(opened).toEqual([])
    still.step(0.016)
    expect(opened).toEqual(['Scenes/Town.scene.json', 'Scenes/Level1.scene.json'])
  })

  // An intro scene whose Sequence Player opens the first level at its end stood there for ever.
  it('ends a Sequence Player where it would play, its own end done', () => {
    const toScene = (scene: string) => ({ atEnd: 'openScene', endScene: { scene } })
    const players = [
      player('Intro', toScene('Scenes/Start.scene.json')),
      player('Door', { when: 'trigger', trigger: 'gate', ...toScene('Scenes/Hall.scene.json') }),
      player('Alarm', { when: 'event', event: ' Ring ', ...toScene('Scenes/Out.scene.json') }),
    ]
    const { still, opened, heard } = stillRun(undefined, players)

    expect([...still.triggers]).toEqual(['gate'])
    still.start()
    still.step(0.016)
    expect(opened).toEqual(['Scenes/Start.scene.json'])

    still.entered('gate')
    heard.get('Ring')?.()
    still.step(0.016)
    expect(opened).toEqual([
      'Scenes/Start.scene.json',
      'Scenes/Hall.scene.json',
      'Scenes/Out.scene.json',
    ])

    // Found by its own name, it plays with its own settings.
    still.find('Door')?.play()
    still.step(0.016)
    expect(opened.at(-1)).toBe('Scenes/Hall.scene.json')
    still.dispose()
    expect([...heard.keys()]).toEqual([])
  })

  it('tells nothing more once the run is let go', () => {
    const { still } = stillRun()
    const finished = vi.fn()
    const intro = still.launch('Intro', {})
    intro?.onFinished(finished)
    still.dispose()
    still.step(0.016)
    intro?.play()
    still.step(0.016)
    expect(finished).not.toHaveBeenCalled()
  })
})
