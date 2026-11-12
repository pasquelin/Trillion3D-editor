import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Object3D } from 'trillion3d'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { attenuationOf } from '@/model/sound'
import type { Pose, Vec3 } from './attenuation'
import {
  asTheyAre,
  curvesOf,
  fakeBuffer,
  fakeContext,
  paramValue,
  reaches,
  type FakeNode,
} from './fakeAudio.testFixtures'
import { createMixer } from './mixer'
import { createSoundWorld, type Hearing, type SoundWorldDeps, type VolumeEntry } from './soundWorld'

afterEach(() => vi.restoreAllMocks())

const still = (position: Vec3): Pose => ({ position, quaternion: { x: 0, y: 0, z: 0, w: 1 } })

/** A world whose buffers are decoded at once, its listener wherever the test puts it. */
function world(
  options: {
    blocked?: SoundWorldDeps['blocked']
    hearing?: () => Hearing
    strict?: boolean
  } = {},
) {
  const fake = fakeContext({ strict: options.strict })
  // `as`: the stand-in carries only the members the mixer and the voices call.
  const mixer = createMixer(fake.context as unknown as BaseAudioContext)
  let ear: Vec3 = [0, 0, 0]
  // The real time, which the audio clock does not follow while a game is paused.
  let real = 100
  vi.spyOn(performance, 'now').mockImplementation(() => real * 1000)
  const warn = vi.fn()
  const sounds = createSoundWorld({
    mixer: () => mixer,
    // `as`: the voices read a buffer's duration, nothing else.
    load: async () => fakeBuffer(10) as unknown as AudioBuffer,
    warn,
    listener: () => still(ear),
    blocked: options.blocked,
    hearing: options.hearing ?? (() => asTheyAre),
  })
  return {
    ...fake,
    mixer,
    sounds,
    warn,
    listen: (at: Vec3) => (ear = at),
    /** `seconds` of real time pass; the audio clock stands. */
    tick: (seconds: number) => (real += seconds),
    // `as`: the fake's nodes are what it handed out.
    node: (value: AudioNode) => value as unknown as FakeNode,
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

/** The level gain of the sound heard from the `at`th source: its chain is source, fader, level. */
type Chain = { sources: FakeNode[] }
const levelOf = (test: Chain, at: number) =>
  paramValue(test.sources[at]?.outputs[0]?.outputs[0]?.gain)

/** The fader gain of the `at`th source: the first node of its chain. */
const faderOf = (test: Chain, at = 0) => paramValue(test.sources[at]?.outputs[0]?.gain)

function ambient(fields: Partial<ActorOf<'ambientSound'>> = {}): ActorOf<'ambientSound'> {
  const actor = createActor('ambientSound')
  if (actor.kind !== 'ambientSound') throw new Error('not a sound')
  return { ...actor, sound: 'Audio/Wind.wav', ...fields }
}

/** An Audio Volume of ten metres by six, centred on the origin. */
const box = (fields: Partial<ActorOf<'audioVolume'>> = {}): VolumeEntry => {
  const actor = createActor('audioVolume')
  if (actor.kind !== 'audioVolume') throw new Error('not a volume')
  return {
    actor: { ...actor, ...fields },
    contains: ([x, y, z]) => Math.abs(x) <= 5 && Math.abs(y) <= 3 && Math.abs(z) <= 5,
  }
}

/** The attenuation of a radio that a wall muffles. */
const radioAttenuation = () =>
  attenuationOf({ occlusion: true, occlusionLowPass: 1000, occlusionVolume: 0.5 })

/** The attenuation gain node a voice ends on: the one connected to the class input. */
const attenuationNode = (gains: FakeNode[], input: FakeNode) =>
  gains.find(gain => gain.outputs.includes(input))

describe('the Ambient Sounds of a world', () => {
  it('plays an auto-activated one, looping, from its start time, into its class', async () => {
    const test = world()
    test.sounds.syncAmbient([
      { actor: ambient({ startTime: 2, group: 'music' }), pose: () => still([0, 0, 0]) },
    ])
    await settle()
    const [source] = test.sources
    expect(source?.started?.offset).toBe(2)
    expect(source?.loop).toBe(true)
    expect(source && reaches(source, test.node(test.mixer.input('music')))).toBe(true)
  })

  it('waits for a script when Auto Activate is off', async () => {
    const test = world()
    const actor = ambient({ autoActivate: false })
    test.sounds.syncAmbient([{ actor, pose: () => still([0, 0, 0]) }])
    await settle()
    expect(test.sources).toHaveLength(0)
    test.sounds.ambientOf(actor.id)?.play()
    await settle()
    expect(test.sources).toHaveLength(1)
  })

  it('starts again when edited, not when moved', async () => {
    const test = world()
    const actor = ambient()
    test.sounds.syncAmbient([{ actor, pose: () => still([0, 0, 0]) }])
    await settle()
    test.sounds.syncAmbient([
      {
        actor: { ...actor, transform: { ...actor.transform, position: [5, 0, 0] } },
        pose: () => still([5, 0, 0]),
      },
    ])
    await settle()
    expect(test.sources).toHaveLength(1)
    test.sounds.syncAmbient([{ actor: { ...actor, volume: 0.5 }, pose: () => still([5, 0, 0]) }])
    await settle()
    expect(test.sources).toHaveLength(2)
    expect(test.sources[0]?.stopped).toBe(true)
  })

  it('fades with the listener’s distance and pans from where it stands', async () => {
    const test = world()
    const actor = ambient({ attenuation: { radius: 2, falloffDistance: 10 } })
    test.sounds.syncAmbient([{ actor, pose: () => still([10, 0, 0]) }])
    await settle()
    const input = test.node(test.mixer.input(null))
    const gain = () => {
      const node = attenuationNode(test.gains, input)?.gain
      return node && typeof node === 'object' && 'value' in node ? Number(node.value) : NaN
    }
    test.listen([9, 0, 0])
    test.sounds.frame()
    expect(gain()).toBe(1)
    test.listen([3, 0, 0])
    test.sounds.frame()
    expect(gain()).toBeCloseTo(0.5)
    test.listen([-10, 0, 0])
    test.sounds.frame()
    expect(gain()).toBe(0)
    const [reading] = test.sounds.readings()
    expect(reading?.position).toEqual([10, 0, 0])
    expect(test.context.listener.positionX.value).toBe(-10)
  })

  it('forgets one taken out of the scene', async () => {
    const test = world()
    test.sounds.syncAmbient([{ actor: ambient(), pose: () => still([0, 0, 0]) }])
    await settle()
    test.sounds.syncAmbient([])
    expect(test.sources[0]?.stopped).toBe(true)
    expect(test.sounds.readings()).toHaveLength(0)
  })
})

describe('an Ambient Sound whose node was rebuilt', () => {
  it('follows the new node without starting over', async () => {
    const test = world()
    const actor = ambient()
    // as: the sound world only holds a node as the owner a ray passes by
    const before = {} as unknown as Object3D
    const after = {} as unknown as Object3D
    test.sounds.syncAmbient([{ actor, object: before, pose: () => still([5, 0, 0]) }])
    await settle()
    test.sounds.syncAmbient([{ actor, object: after, pose: () => still([30, 0, 0]) }])
    test.listen([0, 0, 0])
    test.sounds.frame()
    expect(test.sources).toHaveLength(1)
    expect(test.sounds.readings()[0]?.position).toEqual([30, 0, 0])
  })
})

describe('the sounds scripts start', () => {
  it('is 2D without an attenuation, and finishes when its buffer ends', async () => {
    const test = world()
    const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
    const finished = vi.fn()
    sound.onFinished(finished)
    sound.play()
    await settle()
    expect(test.panners).toHaveLength(0)
    expect(sound.playing).toBe(true)
    test.sources[0]?.end()
    expect(finished).toHaveBeenCalledTimes(1)
    expect(sound.playing).toBe(false)
  })

  it('starts silent and rises over a fade in, then falls and stops over a fade out', async () => {
    vi.useFakeTimers()
    try {
      const test = world()
      const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
      sound.fadeIn(2, 0.8)
      await vi.runAllTimersAsync()
      expect(test.sounds.readings()[0]?.fader).toBe(0.8)
      sound.fadeOut(1)
      expect(sound.playing).toBe(true)
      test.context.currentTime = 1
      await vi.advanceTimersByTimeAsync(1000)
      expect(test.sources[0]?.stopped).toBe(true)
      expect(sound.playing).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it("stops a fade out on the audio clock, which a paused game's held context stands still", async () => {
    vi.useFakeTimers()
    try {
      const test = world()
      const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
      sound.play()
      await vi.runAllTimersAsync()
      sound.fadeOut(1)
      test.context.currentTime = 0.5
      await vi.advanceTimersByTimeAsync(3000)
      expect(sound.playing).toBe(true)
      test.context.currentTime = 1
      await vi.advanceTimersByTimeAsync(500)
      expect(test.sources[0]?.stopped).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('changes its volume and pitch while it plays, the pitch kept within 0.125 and 4', async () => {
    const test = world()
    const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
    sound.play()
    await settle()
    sound.volume = 0.25
    sound.pitch = 9
    expect(test.sounds.readings()[0]).toMatchObject({ volume: 0.25, pitch: 4 })
    expect(test.sources[0]?.playbackRate.value).toBe(4)
  })

  it('plays at its pitch times the listener’s pace, the sounds playing and to come', async () => {
    const heard: Hearing = { pace: 1, volume: 1, traces: 8 }
    const test = world({ hearing: () => heard })
    const first = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null, pitch: 2 })
    first.play()
    await settle()
    heard.pace = 0.5
    test.sounds.frame()
    expect(test.sources[0]?.playbackRate.value).toBe(1)
    first.pitch = 3
    expect(test.sources[0]?.playbackRate.value).toBe(1.5)
    test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null }).play()
    await settle()
    expect(test.sources[1]?.playbackRate.value).toBe(0.5)
    heard.pace = 1
    test.sounds.frame()
    expect(test.sources[1]?.playbackRate.value).toBe(1)
  })

  it('keeps an interface sound at real time, levelled by the listener’s volume', async () => {
    const heard: Hearing = { pace: 0.25, volume: 0.5, traces: 8 }
    const test = world({ hearing: () => heard })
    test.sounds.play({ sound: 'Audio/Click.wav', attenuation: null, ui: true }).play()
    test.sounds.play({ sound: 'Audio/Wind.wav', attenuation: null }).play()
    await settle()
    test.sounds.frame()
    expect(test.sources[0]?.playbackRate.value).toBe(1)
    expect(test.sources[1]?.playbackRate.value).toBe(0.25)
    expect(levelOf(test, 0)).toBe(0.5)
    expect(levelOf(test, 1)).toBe(0.5)
  })

  it('stretches a fade out with the pace: it stops later on the audio clock', async () => {
    vi.useFakeTimers()
    try {
      const heard: Hearing = { pace: 0.5, volume: 1, traces: 8 }
      const test = world({ hearing: () => heard })
      const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
      sound.play()
      await vi.runAllTimersAsync()
      test.sounds.frame()
      sound.fadeOut(1)
      test.context.currentTime = 1
      await vi.advanceTimersByTimeAsync(1000)
      expect(sound.playing).toBe(true)
      test.context.currentTime = 2
      await vi.advanceTimersByTimeAsync(1000)
      expect(sound.playing).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('holds a sound at pace 0, silent, while an interface sound plays on', async () => {
    const heard: Hearing = { pace: 0, volume: 1, traces: 8 }
    const test = world({ hearing: () => heard })
    test.sounds.play({ sound: 'Audio/Click.wav', attenuation: null, ui: true }).play()
    test.sounds.play({ sound: 'Audio/Wind.wav', attenuation: null }).play()
    await settle()
    test.sounds.frame()
    expect(test.sources[0]?.playbackRate.value).toBe(1)
    expect(levelOf(test, 0)).toBe(1)
    expect(test.sources[1]?.playbackRate.value).toBe(0)
    expect(levelOf(test, 1)).toBe(0)
    heard.pace = 1
    test.sounds.frame()
    expect(test.sources[1]?.playbackRate.value).toBe(1)
    expect(levelOf(test, 1)).toBe(1)
  })

  it.each([
    { from: 0, clock: 0, left: 1 },
    { from: 0.25, clock: 1, left: 0.75 },
  ])('re-times a fade out held at pace $from once the pace is 1', async ({ from, clock, left }) => {
    vi.useFakeTimers()
    try {
      const heard: Hearing = { pace: from, volume: 1, traces: 8 }
      const test = world({ hearing: () => heard })
      const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
      sound.play()
      await vi.runAllTimersAsync()
      test.sounds.frame()
      sound.fadeOut(1)
      test.context.currentTime = clock
      heard.pace = 1
      test.sounds.frame()
      // Not at the stretched time, which is hours away: where what is left of the fade ends.
      test.context.currentTime = clock + left - 0.01
      await vi.advanceTimersByTimeAsync(left * 1000)
      expect(sound.playing).toBe(true)
      test.context.currentTime = clock + left
      await vi.advanceTimersByTimeAsync(100)
      expect(sound.playing).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('rises from silence over a linear fade in, not from the full level', async () => {
    const test = world({ strict: true })
    test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null }).fadeIn(2)
    await settle()
    expect(faderOf(test)).toBe(0)
    test.context.currentTime = 1
    expect(faderOf(test)).toBeCloseTo(0.5)
  })

  it('goes on from where an interrupted fade stands, not from its old target', async () => {
    const test = world({ strict: true })
    const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
    sound.fadeIn(2)
    await settle()
    test.context.currentTime = 1
    sound.adjustVolume(2, 0)
    // A moment on: what is asked at this very time is rendered by the next block of audio.
    test.context.currentTime = 1.001
    expect(faderOf(test)).toBeCloseTo(0.5, 2)
    test.context.currentTime = 2
    expect(faderOf(test)).toBeCloseTo(0.25)
  })

  it('arms no stop for a fade out held at pace 0, until the pace is raised', async () => {
    vi.useFakeTimers()
    try {
      const heard: Hearing = { pace: 0, volume: 1, traces: 8 }
      const test = world({ hearing: () => heard })
      const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
      sound.play()
      await vi.runAllTimersAsync()
      test.sounds.frame()
      sound.fadeOut(1)
      expect(vi.getTimerCount()).toBe(0)
      heard.pace = 1
      test.sounds.frame()
      expect(vi.getTimerCount()).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('arms the stop of a fade out held at pace 0 for any pace above 0', async () => {
    vi.useFakeTimers()
    try {
      const heard: Hearing = { pace: 0, volume: 1, traces: 8 }
      const test = world({ hearing: () => heard })
      const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
      sound.play()
      await vi.runAllTimersAsync()
      test.sounds.frame()
      sound.fadeOut(1)
      expect(vi.getTimerCount()).toBe(0)
      heard.pace = 0.00010005
      test.sounds.frame()
      expect(vi.getTimerCount()).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops at once for a fade out of no length, in a world that holds its sounds', async () => {
    const heard: Hearing = { pace: 0, volume: 1, traces: 8 }
    const test = world({ hearing: () => heard })
    const sound = test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null })
    sound.play()
    await settle()
    test.sounds.frame()
    sound.fadeOut(0)
    expect(sound.playing).toBe(false)
  })

  it('keeps the curve of a fade whose pace changed, not one whose pace did not', async () => {
    const heard: Hearing = { pace: 1, volume: 1, traces: 8 }
    const test = world({ hearing: () => heard, strict: true })
    // Started by the fade in, which makes the voice: its fader is the one source there is.
    test.sounds.play({ sound: 'Audio/Boom.wav', attenuation: null }).fadeIn(2, 1, 0, 'sin')
    await settle()
    const curves = () => curvesOf(test.sources[0]?.outputs[0]?.gain)
    expect(curves()).toHaveLength(1)
    test.context.currentTime = 1
    test.sounds.frame()
    expect(curves()).toHaveLength(1)
    heard.pace = 2
    test.sounds.frame()
    // The same curve from its middle (half the sine's rise), over the second left at double pace.
    expect(curves()).toHaveLength(2)
    const second = curves()[1]
    expect(second?.values[0]).toBeCloseTo(Math.SQRT1_2)
    expect(second?.values[second.values.length - 1]).toBe(1)
    expect(second?.duration).toBeCloseTo(0.5)
  })

  it('asks no trace for a sound with no place of its own, at the listener', async () => {
    const blocked = vi.fn(async () => false)
    const test = world({ blocked })
    test.sounds.play({ sound: 'Audio/Radio.wav', attenuation: radioAttenuation() }).play()
    await settle()
    test.sounds.frame()
    expect(blocked).not.toHaveBeenCalled()
  })

  it('reads the Audio Volumes for a sound starting before any frame, then each frame', async () => {
    const test = world()
    const refresh = vi.fn()
    test.sounds.syncVolumes([{ ...box(), refresh }])
    expect(refresh).not.toHaveBeenCalled()
    test.sounds.play({ sound: 'Audio/Rain.wav', attenuation: null }).play()
    await settle()
    expect(refresh).toHaveBeenCalledTimes(1)
    test.sounds.frame()
    test.sounds.play({ sound: 'Audio/Rain.wav', attenuation: null }).play()
    await settle()
    expect(refresh).toHaveBeenCalledTimes(2)
    test.sounds.frame()
    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it('says a sound it could not load and plays nothing', async () => {
    const fake = fakeContext()
    // `as`: the stand-in carries only the members the mixer calls.
    const mixer = createMixer(fake.context as unknown as BaseAudioContext)
    const warn = vi.fn()
    const sounds = createSoundWorld({
      mixer: () => mixer,
      load: async () => Promise.reject(new Error('404')),
      warn,
      listener: () => null,
      hearing: () => asTheyAre,
    })
    const sound = sounds.play({ sound: 'Audio/Lost.wav' })
    sound.play()
    await settle()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Audio/Lost.wav'))
    expect(sound.playing).toBe(false)
  })
})

describe('concurrency', () => {
  it('refuses a newcomer past the count under « prevent new »', async () => {
    const test = world()
    test.mixer.apply({ groups: { sfx: { maxCount: 1, rule: 'preventNew' } } })
    const first = test.sounds.play({ sound: 'Audio/A.wav', group: 'sfx', attenuation: null })
    const second = test.sounds.play({ sound: 'Audio/B.wav', group: 'sfx', attenuation: null })
    first.play()
    await settle()
    second.play()
    await settle()
    expect(first.playing).toBe(true)
    expect(second.playing).toBe(false)
  })

  it('stops the oldest under « stop oldest »', async () => {
    const test = world()
    test.mixer.apply({ groups: { sfx: { maxCount: 1, rule: 'stopOldest' } } })
    const first = test.sounds.play({ sound: 'Audio/A.wav', group: 'sfx', attenuation: null })
    const second = test.sounds.play({ sound: 'Audio/B.wav', group: 'sfx', attenuation: null })
    first.play()
    await settle()
    second.play()
    await settle()
    expect(first.playing).toBe(false)
    expect(second.playing).toBe(true)
  })

  it('stops the farthest, the default rule, and keeps a nearer newcomer', async () => {
    const test = world()
    test.mixer.apply({ groups: { master: { maxCount: 1 } } })
    const settings = attenuationOf({})
    const far = test.sounds.play({
      sound: 'Audio/A.wav',
      attenuation: settings,
      at: () => still([30, 0, 0]),
    })
    far.play()
    await settle()
    test.sounds.frame()
    const near = test.sounds.play({
      sound: 'Audio/B.wav',
      attenuation: settings,
      at: () => still([1, 0, 0]),
    })
    near.play()
    await settle()
    expect(far.playing).toBe(false)
    expect(near.playing).toBe(true)
  })
})

describe('Audio Volumes', () => {
  it('plays its room while the listener stands inside it, and lets it go outside', async () => {
    const test = world()
    test.sounds.syncVolumes([box({ reverb: { volume: 1, gain: 0.5 } })])
    test.listen([0, 0, 0])
    test.sounds.frame()
    expect(test.convolvers).toHaveLength(1)
    const wet = test.convolvers[0]?.outputs[0]?.gain
    expect(wet && typeof wet === 'object' && 'value' in wet ? wet.value : null).toBe(0.5)
    test.listen([50, 0, 0])
    test.sounds.frame()
    expect(wet && typeof wet === 'object' && 'value' in wet ? wet.value : null).toBe(0)
  })

  it('lets a dropped room go: nothing feeds its convolver any more', async () => {
    const test = world()
    test.sounds.syncVolumes([box({ reverb: { volume: 1, gain: 0.5 } })])
    test.listen([0, 0, 0])
    test.sounds.frame()
    const convolver = test.convolvers[0]
    const bus = test.node(test.mixer.reverbBus)
    expect(convolver && reaches(bus, convolver)).toBe(true)
    test.sounds.syncVolumes([])
    expect(convolver && reaches(bus, convolver)).toBe(false)
  })

  it('lowers and muffles the sounds outside for the listener inside', async () => {
    const test = world()
    test.sounds.syncVolumes([box({ ambientZone: { exteriorVolume: 0.3, exteriorLPF: 800 } })])
    const sound = test.sounds.play({
      sound: 'Audio/Rain.wav',
      attenuation: attenuationOf({ attenuate: false }),
      at: () => still([20, 0, 0]),
    })
    sound.play()
    await settle()
    test.listen([0, 0, 0])
    test.sounds.frame()
    expect(test.sounds.readings()[0]?.cutoff).toBe(800)
    test.listen([30, 0, 0])
    test.sounds.frame()
    expect(test.sounds.readings()[0]?.cutoff).toBe(20000)
  })
})

describe('occlusion', () => {
  it('muffles a sound once geometry stands between it and the listener', async () => {
    const test = world({ blocked: async () => true })
    const sound = test.sounds.play({
      sound: 'Audio/Radio.wav',
      attenuation: radioAttenuation(),
      at: () => still([3, 0, 0]),
    })
    sound.play()
    await settle()
    test.sounds.frame()
    await settle()
    test.sounds.frame()
    const [reading] = test.sounds.readings()
    expect(reading?.occluded).toBe(true)
    expect(reading?.cutoff).toBe(1000)
  })
})

describe('a sound file written again', () => {
  it('plays the bytes the file holds now, not the ones it held when first played', async () => {
    const fake = fakeContext()
    // `as`: the stand-in carries only the members the mixer and the voices call.
    const mixer = createMixer(fake.context as unknown as BaseAudioContext)
    const before = fakeBuffer(10)
    let held = before
    const sounds = createSoundWorld({
      mixer: () => mixer,
      // `as`: the voices read a buffer's duration, nothing else.
      load: async () => held as unknown as AudioBuffer,
      warn: vi.fn(),
      listener: () => null,
      hearing: () => asTheyAre,
    })
    const sound = sounds.play({ sound: 'Audio/Wind.wav' })
    sound.play()
    await settle()

    const after = fakeBuffer(10)
    held = after
    sound.play()
    await settle()

    const [first, second] = fake.sources.map(source => Reflect.get(source, 'buffer'))
    expect(first).toBe(before)
    expect(second).toBe(after)
  })
})

describe('the occlusion traces', () => {
  const startRadio = (test: ReturnType<typeof world>) =>
    test.sounds
      .play({
        sound: 'Audio/Radio.wav',
        attenuation: radioAttenuation(),
        at: () => still([3, 0, 0]),
      })
      .play()

  it('hands a trace copies of the ears’ place and the sound’s', async () => {
    const seen: number[][] = []
    const blocked = vi.fn(async (from: Vec3) => {
      seen.push(from)
      return false
    })
    const test = world({ blocked })
    startRadio(test)
    await settle()
    test.listen([0, 0, 0])
    test.sounds.frame()
    test.listen([7, 0, 0])
    test.sounds.frame()
    expect(seen[0]).toEqual([0, 0, 0])
  })

  it('traces the longest waiting first, a few a frame', async () => {
    const blocked = vi.fn(async () => false)
    const heard: Hearing = { pace: 1, volume: 1, traces: 2 }
    const test = world({ blocked, hearing: () => heard })
    for (let one = 0; one < 4; one++) startRadio(test)
    await settle()
    test.sounds.frame()
    expect(blocked).toHaveBeenCalledTimes(2)
    await settle()
    test.tick(0.05)
    test.sounds.frame()
    // The two not traced yet go before the two traced a frame ago, which are not due.
    expect(blocked).toHaveBeenCalledTimes(4)
  })

  it('stops being occluded once it can no longer be traced', async () => {
    const blocked = vi.fn(async () => true)
    const test = world({ blocked })
    let place: Pose | null = still([3, 0, 0])
    test.sounds
      .play({ sound: 'Audio/Radio.wav', attenuation: radioAttenuation(), at: () => place })
      .play()
    await settle()
    test.sounds.frame()
    await settle()
    expect(test.sounds.readings()[0]?.occluded).toBe(true)
    place = null
    test.sounds.frame()
    expect(test.sounds.readings()[0]?.occluded).toBe(false)
  })

  it('clear on a line found clear, and keep the last state when a trace fails', async () => {
    const answers: (boolean | Error)[] = [true, new Error('no size'), false]
    const blocked = vi.fn(async () => {
      const next = answers.shift() ?? false
      if (next instanceof Error) throw next
      return next
    })
    const test = world({ blocked })
    startRadio(test)
    await settle()
    const asked = async () => {
      test.tick(0.2)
      test.sounds.frame()
      await settle()
      return test.sounds.readings()[0]?.occluded
    }
    expect(await asked()).toBe(true)
    expect(await asked()).toBe(true)
    expect(await asked()).toBe(false)
  })

  it('are all cleared when the listener allows none', async () => {
    const blocked = vi.fn(async () => true)
    const heard: Hearing = { pace: 1, volume: 1, traces: 8 }
    const test = world({ blocked, hearing: () => heard })
    startRadio(test)
    await settle()
    test.sounds.frame()
    await settle()
    expect(test.sounds.readings()[0]?.occluded).toBe(true)
    heard.traces = 0
    test.sounds.frame()
    expect(test.sounds.readings()[0]?.occluded).toBe(false)
  })

  it('are asked of a sound by its distance, not for one standing at the listener', async () => {
    const blocked = vi.fn(async () => false)
    const test = world({ blocked })
    test.sounds
      .play({
        sound: 'Audio/Radio.wav',
        attenuation: radioAttenuation(),
        at: () => still([0.1, 0, 0]),
      })
      .play()
    await settle()
    test.sounds.frame()
    expect(blocked).not.toHaveBeenCalled()
  })

  it('are asked at a real-time cadence, whatever the world’s pace or the audio clock', async () => {
    const blocked = vi.fn(async () => false)
    const heard: Hearing = { pace: 0.01, volume: 1, traces: 8 }
    const test = world({ blocked, hearing: () => heard })
    startRadio(test)
    await settle()
    test.sounds.frame()
    await settle()
    test.sounds.frame()
    expect(blocked).toHaveBeenCalledTimes(1)
    test.tick(0.2)
    test.sounds.frame()
    expect(blocked).toHaveBeenCalledTimes(2)
  })
})
