import { describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { attenuationOf } from '@/model/sound'
import type { Pose, Vec3 } from './attenuation'
import { fakeBuffer, fakeContext, reaches, type FakeNode } from './fakeAudio.testFixtures'
import { createMixer } from './mixer'
import { createSoundWorld, type VolumeEntry } from './soundWorld'

const still = (position: Vec3): Pose => ({ position, quaternion: { x: 0, y: 0, z: 0, w: 1 } })

/** A world whose buffers are decoded at once, its listener wherever the test puts it. */
function world(options: { blocked?: () => Promise<boolean> } = {}) {
  const fake = fakeContext()
  // `as`: the stand-in carries only the members the mixer and the voices call.
  const mixer = createMixer(fake.context as unknown as BaseAudioContext)
  let ear: Vec3 = [0, 0, 0]
  const warn = vi.fn()
  const sounds = createSoundWorld({
    mixer: () => mixer,
    // `as`: the voices read a buffer's duration, nothing else.
    load: async () => fakeBuffer(10) as unknown as AudioBuffer,
    warn,
    listener: () => still(ear),
    blocked: options.blocked,
  })
  return {
    ...fake,
    mixer,
    sounds,
    warn,
    listen: (at: Vec3) => (ear = at),
    // `as`: the fake's nodes are what it handed out.
    node: (value: AudioNode) => value as unknown as FakeNode,
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

function ambient(fields: Partial<ActorOf<'ambientSound'>> = {}): ActorOf<'ambientSound'> {
  const actor = createActor('ambientSound')
  if (actor.kind !== 'ambientSound') throw new Error('not a sound')
  return { ...actor, sound: 'Audio/Wind.wav', ...fields }
}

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
    test.sounds.frame(1 / 60)
    expect(gain()).toBe(1)
    test.listen([3, 0, 0])
    test.sounds.frame(1 / 60)
    expect(gain()).toBeCloseTo(0.5)
    test.listen([-10, 0, 0])
    test.sounds.frame(1 / 60)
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
    test.sounds.frame(0)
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
  const box = (fields: Partial<ActorOf<'audioVolume'>> = {}): VolumeEntry => {
    const actor = createActor('audioVolume')
    if (actor.kind !== 'audioVolume') throw new Error('not a volume')
    return {
      actor: { ...actor, ...fields },
      contains: ([x, y, z]) => Math.abs(x) <= 5 && Math.abs(y) <= 3 && Math.abs(z) <= 5,
    }
  }

  it('plays its room while the listener stands inside it, and lets it go outside', async () => {
    const test = world()
    test.sounds.syncVolumes([box({ reverb: { volume: 1, gain: 0.5 } })])
    test.listen([0, 0, 0])
    test.sounds.frame(0)
    expect(test.convolvers).toHaveLength(1)
    const wet = test.convolvers[0]?.outputs[0]?.gain
    expect(wet && typeof wet === 'object' && 'value' in wet ? wet.value : null).toBe(0.5)
    test.listen([50, 0, 0])
    test.sounds.frame(0)
    expect(wet && typeof wet === 'object' && 'value' in wet ? wet.value : null).toBe(0)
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
    test.sounds.frame(0)
    expect(test.sounds.readings()[0]?.cutoff).toBe(800)
    test.listen([30, 0, 0])
    test.sounds.frame(0)
    expect(test.sounds.readings()[0]?.cutoff).toBe(20000)
  })
})

describe('occlusion', () => {
  it('muffles a sound once geometry stands between it and the listener', async () => {
    const test = world({ blocked: async () => true })
    const sound = test.sounds.play({
      sound: 'Audio/Radio.wav',
      attenuation: attenuationOf({ occlusion: true, occlusionLowPass: 1000, occlusionVolume: 0.5 }),
      at: () => still([3, 0, 0]),
    })
    sound.play()
    await settle()
    test.sounds.frame(0.2)
    await settle()
    test.sounds.frame(0.2)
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
