import { beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { availableDocumentPath } from './documentPaths'

beforeEach(() => {
  useProjectStore.setState({
    fs: memoryFileSystem({
      'Effects/fire.particles.json': '{}',
      'Effects/Fire-2.particles.json': '{}',
    }),
  })
})

describe('where a new document goes', () => {
  it('takes its name when the folder has none of it', async () => {
    expect(await availableDocumentPath('smoke', 'Effects', '.particles.json')).toBe(
      'Effects/smoke.particles.json',
    )
  })

  // Case aside: two files a case-blind disk cannot tell apart are one.
  it('walks past the names the folder holds, whatever their case', async () => {
    expect(await availableDocumentPath('Fire', 'Effects', '.particles.json')).toBe(
      'Effects/Fire-3.particles.json',
    )
  })

  it('walks past the paths it is given instead of the folder’s', async () => {
    const taken = ['Controls/character.input.json']
    expect(await availableDocumentPath('character', 'Controls', '.input.json', taken)).toBe(
      'Controls/character-2.input.json',
    )
  })
})
