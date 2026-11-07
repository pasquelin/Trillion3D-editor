import { describe, expect, it } from 'vitest'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { editJsonFile } from './jsonFile'

const FILE = 'Data/List.json'

const appended = (value: string) => (current: unknown) => [
  ...(Array.isArray(current) ? current : []),
  value,
]

describe('an edit of a project’s JSON file', () => {
  // Started together, each reads what the one before it wrote: neither write is lost.
  it('keeps every edit started together', async () => {
    const fs = memoryFileSystem()

    await Promise.all(['a', 'b', 'c'].map(value => editJsonFile(FILE, appended(value), { fs })))

    expect(await readJson(fs, FILE)).toEqual(['a', 'b', 'c'])
  })

  it('refuses, writing nothing, a file that is not JSON', async () => {
    const fs = memoryFileSystem({ [FILE]: '{ broken' })

    await expect(editJsonFile(FILE, appended('a'), { fs })).rejects.toThrow(FILE)
    expect(new TextDecoder().decode(await fs.read(FILE))).toBe('{ broken')
  })
})
