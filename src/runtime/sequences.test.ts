import { describe, expect, it, vi } from 'vitest'
import type { World } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { documentStemOf } from '@/model/project'
import { emptySequence } from '@/model/sequence'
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

  it('plays on start only what was made for this scene, and finds one by name or path', () => {
    const modules = [
      {
        path: 'Sequences/Intro.seq.json',
        sequence: { ...emptySequence('intro', 'a'), playOnStart: true },
      },
      {
        path: 'Sequences/Other.seq.json',
        sequence: { ...emptySequence('intro', 'b'), playOnStart: true },
      },
    ]
    const sequences = createGameSequences(modules, 'a', host)
    expect(sequences.find('Intro')?.playing).toBe(true)
    expect(sequences.find('Sequences/Other.seq.json')?.playing).toBe(false)
    expect(sequences.find('Nothing')).toBeNull()
    expect(documentStemOf('Sequences/Intro.seq.json')).toBe('Intro')
  })
})
