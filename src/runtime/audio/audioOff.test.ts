import type { Object3D, World } from 'trillion3d'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
import type { ProjectModules } from '@/engine/projectModules'
import { createActor } from '@/model/factory'
import type { ProjectAudio } from '@/model/sound'
import type { Pace } from '../sequencePace'
import { createSequenceVoices } from '../sequenceVoice'
import { asTheyAre, countedContexts, fakeBuffer } from './fakeAudio.testFixtures'
import { holdPageAudio, wakePageAudio } from './pageContext'
import { madePageMixer } from './pageMixer'
import { createSessionSounds } from './sessionSounds'
import { createSoundWorld } from './soundWorld'
import { audioSwitched, worldAudio } from './worldAudio'

/**
 * The editor's own sound — the page's Web Audio, which plays the viewport's, a sequence's, play
 * mode's and the exported game's sounds — under the project's word on the audio module: switched
 * off, a world makes no audio context, decodes no sound file and plays none, whatever its scene
 * holds or a script asks, and keeps none of what played suspended; switched back on, it sounds
 * again, where its world's clock says. Web Audio's contexts are counted as the page makes them,
 * the page holding one for all its worlds: each test reads what it made as a difference, and lets
 * go of what it made.
 */

/**
 * A run's sound files: asked of the game's assets as the page asks them, each decoded at once to a
 * buffer of a hundred seconds — no file is fetched here.
 */
vi.mock('./pageContext', async importOriginal => ({
  ...(await importOriginal<typeof import('./pageContext')>()),
  soundLoader:
    (assets: { url(path: string): Promise<string> }) =>
    async (path: string): Promise<AudioBuffer> => {
      await assets.url(path)
      // `as`: a voice reads a buffer's length alone.
      return { duration: 100, sampleRate: 48000 } as unknown as AudioBuffer
    },
}))

/** Web Audio's context, counted (`Context`), and every one the page made, in order (`made`). */
const { made, Context: CountedContext } = countedContexts()

/** The project's word with the audio switched off. */
const SILENT: ProjectModules = { audio: false }

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

/** A loader that counts what it is asked to decode: a buffer of `seconds`. */
// `as`: a voice reads a buffer's length alone.
const counting = (seconds = 1) => vi.fn(async () => fakeBuffer(seconds) as unknown as AudioBuffer)

/** What a test made, let go of once it is over, whatever it asserted. */
const releases: (() => void)[] = []

beforeEach(() => vi.stubGlobal('AudioContext', CountedContext))
afterEach(() => {
  for (const release of releases.splice(0)) release()
  holdPageAudio(false, 'audioOff')
  holdPageAudio(false)
  vi.unstubAllGlobals()
})

/** The page's one context, made if it was not yet, and the sources made on it from now on. */
function pageSources() {
  worldAudio(() => undefined).context()
  const page = made[0]
  if (!page) throw new Error('the page made no context')
  const spy = vi.spyOn(page, 'createBufferSource')
  releases.push(() => spy.mockRestore())
  return () => spy.mock.results.flatMap(result => (result.type === 'return' ? [result.value] : []))
}

/** A world's clock the test moves (`clock.at`, seconds), at a steady pace. */
function steady() {
  const clock = { at: 0 }
  const pace: Pace = {
    volume: () => 1,
    rate: () => 1,
    clock: () => clock.at,
    onChange: () => () => undefined,
  }
  return { clock, pace }
}

/**
 * A run of play mode or of the exported game under the word `word` reads, its project's classes
 * `audio`: its scene's one Ambient Sound, `Audio/Wind.wav`, plays from the start.
 */
function session(word: () => ProjectModules, audio?: ProjectAudio) {
  const url = vi.fn(async (path: string) => path)
  const placed = createActor('ambientSound')
  const wind = placed.kind === 'ambientSound' ? { ...placed, sound: 'Audio/Wind.wav' } : placed
  // `as`: a sound follows its node lazily, read through a guard.
  const object = {} as Object3D
  const run = createSessionSounds({
    // `as`: the engine and the world are read only once a sound is heard.
    engine: {} as Engine,
    world: {
      camera: {},
      scene: {},
      listener: { node: null, paused: false, timeScale: 1, volume: 1, occlusionTraces: 0 },
      clock: { paused: false, timeDilation: 1 },
    } as unknown as World,
    assets: { url, read: async () => null },
    log: vi.fn(),
    audio,
    sound: worldAudio(word),
    actors: () => [{ actor: wind, object, alive: true }],
    actorObjects: new Set<Object3D>(),
    avatar: () => null,
    objectOf: () => null,
  })
  releases.push(() => run.dispose())
  return { run, url, wind }
}

describe('a world while the project switches the audio off', () => {
  it('reaches no audio context and no sound class', () => {
    const before = made.length
    const audio = worldAudio(() => SILENT)

    expect(audio.on()).toBe(false)
    expect(audio.context()).toBeNull()
    expect(audio.mixer()).toBeNull()
    expect(made).toHaveLength(before)
  })

  // The viewport's, play mode's and the exported game's sounds: an Ambient Sound, a script's.
  it('decodes no sound it is asked to play, which ends as it starts', async () => {
    const before = made.length
    const load = counting()
    const sounds = createSoundWorld({
      mixer: worldAudio(() => SILENT).mixer,
      load,
      warn: vi.fn(),
      listener: () => null,
      hearing: () => asTheyAre,
    })
    releases.push(() => sounds.dispose())
    const ended = vi.fn()
    const sound = sounds.play({ sound: 'Audio/Boom.wav' })
    sound.onFinished(ended)

    sound.play()
    await settle()

    expect(load).not.toHaveBeenCalled()
    expect(ended).toHaveBeenCalledTimes(1)
    expect(made).toHaveLength(before)
  })

  // A sequence's audio track: in the editor's preview, in play and in the exported game.
  it('decodes no sound of a sequence, played or sought', async () => {
    const before = made.length
    const load = counting()
    const audio = worldAudio(() => SILENT)
    const voices = createSequenceVoices(audio.context, load, vi.fn(), audio.input)
    releases.push(() => voices.stopAll())
    const voice = voices.voice('Audio/Theme.mp3', null, false)

    voice.play(0)
    voice.seek(2)
    await settle()

    expect(load).not.toHaveBeenCalled()
    expect(made).toHaveLength(before)
  })

  // A run of play mode or of the exported game: its scene's Ambient Sound, a script's call.
  it('runs a game whose sounds and scripts make no sound, nothing thrown', async () => {
    const before = made.length
    const { run, url } = session(() => SILENT)

    run.api.playSound('Audio/Boom.wav', { volume: 0.5 })
    run.api.audio.setVolume('music', 0.2)
    await settle()

    expect(url).not.toHaveBeenCalled()
    // The project's volume, as Project Settings › Audio sets it: no class plays, none is lost.
    expect(run.api.audio.getVolume('master')).toBe(1)
    expect(run.bus('music')).toBeNull()
    expect(made).toHaveLength(before)
  })

  it('makes the page’s one context once the audio is back on', () => {
    let word: ProjectModules = SILENT
    const audio = worldAudio(() => word)
    expect(audio.context()).toBeNull()

    word = undefined

    expect(audio.on()).toBe(true)
    expect(audio.context()).not.toBeNull()
    expect(made).toHaveLength(1)
  })
})

describe('a sequence’s sound across the audio switched off and on', () => {
  /** A voice of a hundred-second line on the page's sound under `word`, at the world's `pace`. */
  function line(word: () => ProjectModules, pace: Pace) {
    const audio = worldAudio(word)
    const load = counting(100)
    const voices = createSequenceVoices(
      audio.context,
      load,
      vi.fn(),
      audio.input,
      pace,
      audio.onSwitch,
    )
    releases.push(() => voices.stopAll())
    return { voice: voices.voice('Audio/Line.mp3', null, false), load }
  }

  // The dialogue under way is no longer late on the image by the time spent off.
  it('keeps none while off, and starts where the world’s clock stands once back', async () => {
    const sources = pageSources()
    let word: ProjectModules = undefined
    const { clock, pace } = steady()
    const { voice } = line(() => word, pace)
    voice.play(0)
    await settle()
    expect(sources().map(one => one.started?.offset)).toEqual([0])

    word = SILENT
    audioSwitched()
    clock.at = 5

    expect(sources()[0]?.stopped).toBe(true)

    word = undefined
    audioSwitched()

    expect(sources().map(one => one.started?.offset)).toEqual([0, 5])
  })

  // The head moved while off: the sound under way is cut, never resumed at its old place.
  it('cuts the sound a seek finds while off, and starts from the seek once back', async () => {
    const sources = pageSources()
    let word: ProjectModules = undefined
    const { clock, pace } = steady()
    const { voice } = line(() => word, pace)
    voice.play(0)
    await settle()

    word = SILENT
    audioSwitched()
    clock.at = 2
    voice.seek(10)

    expect(sources()).toHaveLength(1)
    expect(sources()[0]?.stopped).toBe(true)

    clock.at = 3
    word = undefined
    audioSwitched()

    expect(sources().map(one => one.started?.offset)).toEqual([0, 11])
  })

  // A seek the head makes while off, before any word of the switch reaches the voice.
  it('cuts the sound under way at a seek while off, never resumed where it stood', async () => {
    const sources = pageSources()
    let word: ProjectModules = undefined
    const audio = worldAudio(() => word)
    const voices = createSequenceVoices(audio.context, counting(100), vi.fn(), audio.input)
    releases.push(() => voices.stopAll())
    const voice = voices.voice('Audio/Line.mp3', null, false)
    voice.play(0)
    await settle()

    word = SILENT
    voice.seek(10)

    expect(sources()).toHaveLength(1)
    expect(sources()[0]?.stopped).toBe(true)
  })

  // A section the head entered while off sounds from where the head stands, not at its next jump.
  it('starts a sound asked while off once back, where the clock says it stands', async () => {
    const sources = pageSources()
    let word: ProjectModules = SILENT
    const { clock, pace } = steady()
    const { voice, load } = line(() => word, pace)
    clock.at = 1
    voice.play(4)
    await settle()

    expect(load).not.toHaveBeenCalled()
    expect(sources()).toEqual([])

    clock.at = 3
    word = undefined
    audioSwitched()
    await settle()

    expect(sources().map(one => one.started?.offset)).toEqual([6])
  })
})

describe('a run’s sounds across the audio switched off and on', () => {
  // Play begun with the audio off, then on during the game.
  it('plays its Ambient Sounds again once the audio is back', async () => {
    let word: ProjectModules = SILENT
    const { run } = session(() => word)
    await settle()
    expect(run.readings()).toEqual([])

    word = undefined
    audioSwitched()
    await settle()

    expect(run.readings().map(one => one.sound)).toEqual(['Audio/Wind.wav'])
  })

  it('leaves an Ambient Sound a script stopped while off silent once it is back', async () => {
    let word: ProjectModules = undefined
    const { run, wind } = session(() => word)
    await settle()

    word = SILENT
    audioSwitched()
    run.api.sound(wind.name)?.stop()
    word = undefined
    audioSwitched()
    await settle()

    expect(run.readings()).toEqual([])
  })

  // A script that waits for a sound's end is told it as the audio goes off.
  it('stops what plays as the audio goes off, its end told', async () => {
    let word: ProjectModules = undefined
    const { run } = session(() => word)
    const boom = run.api.playSound('Audio/Boom.wav')
    const ended = vi.fn()
    boom.onFinished(ended)
    await settle()
    expect(boom.playing).toBe(true)

    word = SILENT
    audioSwitched()

    expect(ended).toHaveBeenCalledTimes(1)
    expect(boom.playing).toBe(false)
    expect(run.readings()).toEqual([])
  })

  it('never plays a sound whose file was still decoding as the audio went off', async () => {
    let word: ProjectModules = undefined
    const { run } = session(() => word)
    const boom = run.api.playSound('Audio/Boom.wav')
    const ended = vi.fn()
    boom.onFinished(ended)

    word = SILENT
    audioSwitched()
    await settle()

    expect(ended).toHaveBeenCalledTimes(1)
    expect(run.readings()).toEqual([])
  })

  // The page's classes outlive the run: the editor's view, the Sequence editor, the next scene.
  it('lets go of a script’s volumes on the page’s classes at its end, the audio off', () => {
    let word: ProjectModules = undefined
    const { run } = session(() => word)
    run.api.audio.setVolume('music', 0, 0)
    expect(madePageMixer()?.volumeOf('music')).toBe(0)

    word = SILENT
    audioSwitched()
    run.dispose()

    expect(madePageMixer()?.volumeOf('music')).toBe(1)
  })

  it('lets go of a script’s volumes it clears while off, none set again once back', () => {
    let word: ProjectModules = undefined
    const { run } = session(() => word)
    run.api.audio.setVolume('music', 0, 0)

    word = SILENT
    audioSwitched()
    run.api.audio.clearVolumes(0)
    word = undefined
    audioSwitched()

    expect(madePageMixer()?.volumeOf('music')).toBe(1)
  })

  // A script's options slider: the project's volume while off, its own set once back.
  it('answers a script the project’s volumes while off, and sets its own once back', () => {
    let word: ProjectModules = SILENT
    const { run } = session(() => word, { groups: { music: { volume: 0.5 } } })

    expect(run.api.audio.getVolume('music')).toBe(0.5)
    run.api.audio.setVolume('music', 0.2, 0)
    expect(run.api.audio.getVolume('music')).toBeCloseTo(0.1)

    word = undefined
    audioSwitched()

    expect(madePageMixer()?.volumeOf('music')).toBeCloseTo(0.1)
    expect(run.api.audio.getVolume('music')).toBeCloseTo(0.1)
  })
})

describe('the page’s sound held while the audio is off', () => {
  // A context made before the switch: a game's pause let go, or a gesture, starts nothing.
  it('stays suspended until the audio is back, whatever else lets it go', () => {
    worldAudio(() => undefined).context()
    const [counted] = made
    expect(made).toHaveLength(1)
    counted?.suspend.mockClear()
    counted?.resume.mockClear()

    holdPageAudio(true, 'audioOff')
    holdPageAudio(true)
    holdPageAudio(false)
    wakePageAudio()

    expect(counted?.suspend).toHaveBeenCalledTimes(1)
    expect(counted?.resume).not.toHaveBeenCalled()

    holdPageAudio(false, 'audioOff')

    expect(counted?.resume).toHaveBeenCalledTimes(1)
  })
})
