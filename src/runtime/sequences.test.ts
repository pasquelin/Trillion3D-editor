import { describe, expect, it, vi } from 'vitest'
import type { World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { emptySequence, sequenceName } from '@/model/sequence'
import { sequenceToOtio } from '@/model/sequenceOtio'
import { createGameSequences, loadSequences } from './sequences'

const host = {
  // `as`: the players are never stepped here, so nothing of the engine or the world is read.
  engine: { camera: { perspective: () => ({}) } } as unknown as Engine,
  world: {} as unknown as World,
  bound: () => null,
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
