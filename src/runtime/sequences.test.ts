import { describe, expect, it, vi } from 'vitest'
import type { World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { emptySequence, sequenceName } from '@/model/sequence'
import { sequenceOf, sequenceToOtio } from '@/model/sequenceOtio'
import { putAudio, putEvent } from '@/model/sequenceEdits'
import { createGameSequences, loadSequences } from './sequences'

const host = {
  // `as`: the engine is only asked for once a sequence plays, which a call here lets it fail at.
  engine: { camera: { perspective: () => ({}) } } as unknown as Engine,
  world: {} as unknown as World,
  bound: () => null,
  model: () => null,
  emit: vi.fn(),
  log: vi.fn(),
}

describe('the sequences of a game', () => {
  it('reads every .otio, and says which one it could not', async () => {
    const warn = vi.fn()
    const good = sequenceToOtio(emptySequence('custom', 'a'), {
      name: 'Intro',
      cameraName: id => id,
    })
    const read = await loadSequences(
      {
        list: async () => ['Video/Intro.otio', 'Video/Broken.otio'],
        read: async path => (path.includes('Intro') ? good : { nope: true }),
      },
      warn,
    )
    expect(read.map(one => one.path)).toEqual(['Video/Intro.otio'])
    expect(warn).toHaveBeenCalledOnce()
  })

  it('plays on start only what was made for this scene, and finds one by name or path', () => {
    const modules = [
      { path: 'Video/Intro.otio', sequence: { ...emptySequence('intro', 'a'), playOnStart: true } },
      { path: 'Video/Other.otio', sequence: { ...emptySequence('intro', 'b'), playOnStart: true } },
    ]
    const sequences = createGameSequences(modules, 'a', host)
    expect(sequences.find('Intro')?.playing).toBe(true)
    expect(sequences.find('Video/Other.otio')?.playing).toBe(false)
    expect(sequences.find('Nothing')).toBeNull()
    expect(sequenceName('Video/Intro.otio')).toBe('Intro')
  })
})

describe('the engine’s own settings in the .otio file', () => {
  it('come back as they were written', () => {
    const base = { ...emptySequence('custom', 'a'), playRate: 2, pauseAtEnd: true }
    const written = putAudio(
      putEvent(base, {
        id: 'e',
        at: 1_000_000,
        name: 'Hum',
        until: 2_000_000,
        fireBackwards: false,
      }),
      {
        id: 's',
        path: 'Audio/Wind.wav',
        start: 0,
        duration: 1_000_000,
        offset: 0,
        volume: 1,
        loop: true,
      },
    )
    const file = sequenceToOtio(written, { name: 'Wind', cameraName: id => id })
    const read = sequenceOf(JSON.parse(JSON.stringify(file)))
    expect(read).toMatchObject({ playRate: 2, pauseAtEnd: true })
    expect(read.events[0]).toMatchObject({ until: 2_000_000, fireBackwards: false })
    expect(read.audio[0]?.loop).toBe(true)
  })
})
