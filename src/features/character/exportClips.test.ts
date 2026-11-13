// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encoder } from '@/vfs/types'
import { libraryClipsFor } from './exportClips'

afterEach(() => vi.unstubAllGlobals())

describe('the library clips an exported game carries', () => {
  it('ships those a graph or a script names, not those the project holds already', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) =>
        String(url).endsWith('/files.json')
          ? new Response(JSON.stringify(['Idle', 'Jump', 'TurnLeft']))
          : new Response(new Uint8Array([1, 2, 3])),
      ),
    )
    const files = new Map([
      [
        'game/Animations/character.anim.json',
        encoder.encode('{"source":{"kind":"bundled","name":"Idle"}}'),
      ],
      ['game/Scripts/Dance.js', encoder.encode("self.anim.play('Jump')")],
      ['game/Animations/Jump.glb', new Uint8Array([9])],
    ])
    const shipped = await libraryClipsFor(files, 'game')
    expect([...shipped.keys()]).toEqual(['animations/Idle/animation.glb'])
  })
})

describe('the library clips a sequence names', () => {
  it('ships a clip a section names by its library name', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) =>
        String(url).endsWith('/files.json')
          ? new Response(JSON.stringify(['Idle', 'Jump', 'TurnLeft']))
          : new Response(new Uint8Array([1])),
      ),
    )
    const files = new Map([
      ['game/Sequences/Intro.seq.json', encoder.encode('{"clip":"TurnLeft"}')],
    ])
    expect([...(await libraryClipsFor(files, 'game')).keys()]).toEqual([
      'animations/TurnLeft/animation.glb',
    ])
  })
})
