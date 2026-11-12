import { describe, expect, it, vi } from 'vitest'
import type { Object3D } from 'trillion3d'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { asTheyAre, fakeBuffer, fakeContext } from './fakeAudio.testFixtures'
import { createGameSounds, soundPathOf } from './gameSounds'
import { createMixer } from './mixer'
import { createSoundWorld } from './soundWorld'

/** An engine object standing at `position`, as far as `poseInto` reads one. */
function standing(position: [number, number, number]) {
  const object = {
    position: { set: (x: number, y: number, z: number) => (position = [x, y, z]) },
    updateWorldMatrix: () => object,
    getWorldPosition: () => ({ x: position[0], y: position[1], z: position[2] }),
    getWorldQuaternion: () => ({ x: 0, y: 0, z: 0, w: 1 }),
  }
  // `as`: a stand-in with only the members the sounds read.
  return object as unknown as Object3D
}

function game() {
  const fake = fakeContext()
  // `as`: the stand-in carries only the members the mixer and the voices call.
  const mixer = createMixer(fake.context as unknown as BaseAudioContext)
  const world = createSoundWorld({
    mixer: () => mixer,
    // `as`: the voices read a buffer's duration, nothing else.
    load: async () => fakeBuffer(3) as unknown as AudioBuffer,
    warn: vi.fn(),
    listener: () => ({ position: [0, 0, 0], quaternion: { x: 0, y: 0, z: 0, w: 1 } }),
    hearing: () => asTheyAre,
  })
  const created = createActor('ambientSound', { name: 'Wind' })
  if (created.kind !== 'ambientSound') throw new Error('not a sound')
  const wind: ActorOf<'ambientSound'> = { ...created, sound: 'Audio/Wind.wav', autoActivate: false }
  const windObject = standing([2, 0, 0])
  world.syncAmbient([
    { actor: wind, pose: () => ({ position: [2, 0, 0], quaternion: { x: 0, y: 0, z: 0, w: 1 } }) },
  ])
  const crate = standing([5, 1, 0])
  const log = vi.fn()
  const sounds = createGameSounds({
    world,
    mixer: () => mixer,
    log,
    ambient: name => (name === 'Wind' ? { actor: wind, object: windObject } : null),
    objectOf: actor => (actor === 'Crate' ? crate : null),
  })
  return { ...fake, mixer, sounds, log }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('game.playSound', () => {
  it('finds a bare file name in the Audio folder', () => {
    expect(soundPathOf('Boom.wav')).toBe('Audio/Boom.wav')
    expect(soundPathOf('Sounds/Boom.wav')).toBe('Sounds/Boom.wav')
  })

  it('plays 2D without a place', async () => {
    const test = game()
    const handle = test.sounds.playSound('Boom.wav')
    await settle()
    expect(handle.getPosition()).toBeNull()
    expect(test.panners).toHaveLength(0)
    expect(handle.playing).toBe(true)
  })

  it('plays at a point, which the script may move', async () => {
    const test = game()
    const handle = test.sounds.playSound('Boom.wav', {
      position: [1, 2, 3],
      volume: 0.5,
      group: 'sfx',
    })
    await settle()
    expect(handle.getPosition()).toEqual([1, 2, 3])
    expect(handle.group).toBe('sfx')
    handle.setPosition(4, 5, 6)
    expect(handle.getPosition()).toEqual([4, 5, 6])
    expect(test.panners).toHaveLength(1)
  })

  it('follows the actor it is attached to', async () => {
    const test = game()
    const handle = test.sounds.playSound('Engine.wav', { attachTo: 'Crate', loop: true })
    await settle()
    expect(handle.getPosition()).toEqual([5, 1, 0])
  })

  it('says an unknown sound class and plays it under Master', async () => {
    const test = game()
    // `as`: a script's mistake, typed as it would arrive from plain JavaScript.
    const handle = test.sounds.playSound('Boom.wav', { group: 'drums' as 'sfx' })
    expect(handle.group).toBeNull()
    expect(test.log).toHaveBeenCalledWith('warning', expect.stringContaining('drums'))
  })
})

describe('game.sound', () => {
  it('hands the same handle for an Ambient Sound each time, and null for none', async () => {
    const test = game()
    const wind = test.sounds.sound('Wind')
    expect(wind).toBe(test.sounds.sound('Wind'))
    expect(test.sounds.sound('Nothing')).toBeNull()
    expect(wind?.playing).toBe(false)
    wind?.play()
    await settle()
    expect(wind?.playing).toBe(true)
    expect(wind?.getPosition()).toEqual([2, 0, 0])
  })
})

describe('game.audio', () => {
  it('overrides a class for a while, and gives the project’s back', () => {
    const test = game()
    test.sounds.audio.setVolume('music', 0.25, 0)
    expect(test.sounds.audio.getVolume('music')).toBeCloseTo(0.25)
    test.sounds.audio.clearVolumes(0)
    expect(test.sounds.audio.getVolume('music')).toBe(1)
  })

  it('refuses a class that does not exist', () => {
    const test = game()
    // `as`: a script's mistake, typed as it would arrive from plain JavaScript.
    test.sounds.audio.setVolume('ambience' as 'music', 0.5)
    expect(test.log).toHaveBeenCalledWith('warning', expect.stringContaining('ambience'))
  })
})
