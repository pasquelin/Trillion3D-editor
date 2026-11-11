import { describe, expect, it } from 'vitest'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { walkEntries, walkFiles, type FileEntry } from './types'

describe('a walk of the project while a folder moves', () => {
  // A move is a copy, then the old folder taken away: a walk that had found it, listing it next,
  // failed whole — and with it the References, the models' sources and the compile window.
  it('leaves out a folder gone before its listing, and what it held', async () => {
    const files = memoryFileSystem({
      'Models/Hero/robot.glb': 'glb',
      'Models/Hero/Parts/arm.glb': 'arm',
      'Models/crate.glb': 'crate',
      'Textures/Wall.png': 'png',
    })
    const fs = {
      ...files,
      list: async (dir: string) => {
        const listed = await files.list(dir)
        // Gone between the walk finding it and listing it.
        if (dir === 'Models') await files.remove('Models/Hero')
        return listed
      },
    }

    const walked = await walkEntries(fs)

    expect(walked.map(entry => entry.path)).toEqual([
      'Models',
      'Models/crate.glb',
      'Textures',
      'Textures/Wall.png',
    ])
    expect((await walkFiles(fs, 'Textures')).map(entry => entry.path)).toEqual([
      'Textures/Wall.png',
    ])
    // The folder asked for is listed or the walk fails: only what it found under it may go.
    await expect(walkEntries(fs, 'Models/Hero')).rejects.toThrow('No folder')
  })

  // A folder moved away and a file written under its name: listed, its handle says it is a file.
  it('leaves out a folder a file stands in for before its listing, the folder asked for kept strict', async () => {
    const files = memoryFileSystem({ 'Models/Hero/robot.glb': 'glb', 'Models/crate.glb': 'crate' })
    const fs = {
      ...files,
      list: async (dir: string) => {
        if (dir === 'Models/Hero') throw new DOMException('A file is there', 'TypeMismatchError')
        return files.list(dir)
      },
    }

    const walked = await walkEntries(fs)

    expect(walked.map(entry => entry.path)).toEqual(['Models', 'Models/crate.glb'])
    await expect(walkEntries(fs, 'Models/Hero')).rejects.toThrow('A file is there')
  })

  // Spread into one call, a listing that large was past what its arguments hold: a RangeError.
  it('walks a folder of two hundred thousand files', async () => {
    const files = memoryFileSystem()
    const many: FileEntry[] = Array.from({ length: 200_000 }, (_, at) => ({
      path: `Frames/${at}.png`,
      name: `${at}.png`,
      kind: 'file',
      size: 0,
      modified: 0,
    }))
    const fs = { ...files, list: async (dir: string) => (dir === 'Frames' ? many : []) }

    expect(await walkEntries(fs, 'Frames')).toHaveLength(200_000)
  })

  it('fails on anything else a listing says', async () => {
    const files = memoryFileSystem({ 'Models/Hero/robot.glb': 'glb' })
    const fs = {
      ...files,
      list: async (dir: string) => {
        if (dir === 'Models/Hero') throw new Error('The disk went away')
        return files.list(dir)
      },
    }

    await expect(walkEntries(fs)).rejects.toThrow('The disk went away')
  })
})
