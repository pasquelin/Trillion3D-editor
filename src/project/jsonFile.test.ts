import { describe, expect, it } from 'vitest'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { editJsonFile, inFileTurn } from './jsonFile'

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

  // A save naming the file `/Data/List.json` took no turn with an edit naming it `Data/List.json`.
  it('takes one turn per file, however its path is spelt', async () => {
    const fs = memoryFileSystem()
    let land = () => {}
    const landed = new Promise<void>(resolve => (land = resolve))
    const turn = inFileTurn(`/${FILE}`, () => landed)
    const edit = editJsonFile(`./${FILE}`, appended('a'), { fs })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(await fs.stat(FILE)).toBeFalsy()
    land()
    await Promise.all([turn, edit])
    expect(await readJson(fs, FILE)).toEqual(['a'])
  })

  it('refuses, writing nothing, a file that is not JSON', async () => {
    const fs = memoryFileSystem({ [FILE]: '{ broken' })

    await expect(editJsonFile(FILE, appended('a'), { fs })).rejects.toThrow(FILE)
    expect(new TextDecoder().decode(await fs.read(FILE))).toBe('{ broken')
  })
})
