import { beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { createAnimationGraphFile } from '@/features/animation/createAnimationGraph'
import { createInputMapFile } from './createInputMap'

/**
 * Ported from AI Desktop Studio's `createInputMap.test.ts`: the role folder is the editor's
 * `Controls`, and the file lands in the project rather than through a desktop bridge.
 */
/** A project, which always holds its `Content` folder — a level here — and the files given. */
const fsHolding = (paths: readonly string[]) => {
  const fs = memoryFileSystem({
    'Scenes/Main.scene.json': '{}',
    ...Object.fromEntries(paths.map(path => [path, '{}'])),
  })
  useProjectStore.setState({ fs })
  return fs
}

beforeEach(() => fsHolding([]))

describe('input map creation', () => {
  it('writes the chosen preset in the role folder', async () => {
    const fs = fsHolding([])

    const { path } = await createInputMapFile({ preset: 'character' })

    expect(path).toBe('Controls/character.input.json')
    expect(await readJson(fs, path)).toMatchObject({ id: 'character' })
  })

  /** The FILE names the context: a map filed elsewhere must not rename what a scene resolves. */
  it('walks to a free name and names the context after it, folder left out', async () => {
    const fs = fsHolding(['Controls/character.input.json'])

    const { path } = await createInputMapFile({ preset: 'character' })

    expect(path).toBe('Controls/character-2.input.json')
    expect(await readJson(fs, path)).toMatchObject({ id: 'character-2' })
  })

  it('walks past a map of the same name in another folder: one context, one name', async () => {
    fsHolding(['Input/character.input.json'])

    const { path } = await createInputMapFile({ preset: 'character' })

    expect(path).toBe('Controls/character-2.input.json')
    await expect(createInputMapFile({ preset: 'vehicle', name: 'character' })).rejects.toThrow(
      'already exists',
    )
  })

  it('gives two maps made at once in two folders two names', async () => {
    const made = await Promise.all([
      createInputMapFile({ preset: 'character', folder: 'Controls' }),
      createInputMapFile({ preset: 'character', folder: 'Input' }),
    ])

    expect(made.map(one => one.map.id).sort()).toEqual(['character', 'character-2'])
  })

  it('refuses a name already taken rather than writing over it', async () => {
    fsHolding(['Controls/hero.input.json'])

    await expect(createInputMapFile({ preset: 'vehicle', name: 'hero' })).rejects.toThrow(
      'already exists',
    )
  })
})

describe('animation graph creation', () => {
  it('writes the preset under the name given, the id following the file', async () => {
    const fs = fsHolding([])

    const { path } = await createAnimationGraphFile({ preset: 'character', name: 'hero' })

    expect(path).toBe('Animations/hero.anim.json')
    expect(await readJson(fs, path)).toMatchObject({ id: 'hero', version: 1 })
  })
})
