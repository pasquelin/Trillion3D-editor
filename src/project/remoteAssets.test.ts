import { describe, expect, it, vi } from 'vitest'
import { REMOTE_ASSETS_FILE } from '@shared/domain/project'
import { aimAtProject, ProjectChanged, writableWhileOpen } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { moveFiles } from './fileOps'
import { heldRemoteAssets, rememberRemoteAssets } from './remoteAssets'

const BYTES = new Uint8Array([1])

const held = async (fs: Parameters<typeof heldRemoteAssets>[0], ...ids: string[]) =>
  Object.fromEntries(await heldRemoteAssets(fs, ids))

describe('what the project holds of the library', () => {
  it('knows nothing before anything landed', async () => {
    expect(await held(memoryFileSystem({}), 'a')).toEqual({})
  })

  it('knows a landed file by its asset, and writes no more than asked', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': BYTES })
    await rememberRemoteAssets(fs, [{ assetId: 'a', path: 'Images/a.png' }])

    expect(await held(fs, 'a', 'b')).toEqual({ a: 'Images/a.png' })
  })

  it('keeps what it knew when something else lands', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': BYTES, 'Images/b.png': BYTES })
    await rememberRemoteAssets(fs, [{ assetId: 'a', path: 'Images/a.png' }])
    await rememberRemoteAssets(fs, [{ assetId: 'b', path: 'Images/b.png' }])

    expect(await held(fs, 'a', 'b')).toEqual({ a: 'Images/a.png', b: 'Images/b.png' })
  })

  it('forgets a file that went, so it can be brought in again', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': BYTES })
    await rememberRemoteAssets(fs, [{ assetId: 'a', path: 'Images/a.png' }])
    await fs.remove('Images/a.png')

    expect(await held(fs, 'a')).toEqual({})
  })

  it('reads a broken index as an empty one: the machine can start over', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': BYTES })
    await fs.write(REMOTE_ASSETS_FILE, new TextEncoder().encode('{ not json'))

    expect(await held(fs, 'a')).toEqual({})
    await rememberRemoteAssets(fs, [{ assetId: 'a', path: 'Images/a.png' }])
    expect(await held(fs, 'a')).toEqual({ a: 'Images/a.png' })
  })

  it('never throws over a store that refuses to keep the memory', async () => {
    const fs = memoryFileSystem({})
    const refusing = {
      ...fs,
      write: async () => {
        throw new Error('quota')
      },
    }

    await expect(
      rememberRemoteAssets(refusing, [{ assetId: 'a', path: 'a.png' }]),
    ).resolves.toBeUndefined()
  })

  it('tells a refusal of long work’s guard, whose file landed with no line', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': BYTES })
    openInStore(fs)
    const out = writableWhileOpen(aimAtProject())
    openInStore(memoryFileSystem({}), 'next')

    await expect(
      rememberRemoteAssets(out, [{ assetId: 'a', path: 'Images/a.png' }]),
    ).rejects.toBeInstanceOf(ProjectChanged)
    openInStore(null)
    expect(await held(fs, 'a')).toEqual({})
  })

  it('writes the lines waiting for their turn together, the index read and written once', async () => {
    const fs = memoryFileSystem({ 'a.png': BYTES, 'b.png': BYTES, 'c.png': BYTES })
    const write = vi.spyOn(fs, 'write')

    await Promise.all(
      ['a', 'b', 'c'].map(id => rememberRemoteAssets(fs, [{ assetId: id, path: `${id}.png` }])),
    )

    expect(write.mock.calls.map(([path]) => path)).toEqual([REMOTE_ASSETS_FILE])
    expect(await held(fs, 'a', 'b', 'c')).toEqual({ a: 'a.png', b: 'b.png', c: 'c.png' })
  })

  it('leaves no line out that came while the index was being written', async () => {
    const fs = memoryFileSystem({ 'a.png': BYTES, 'b.png': BYTES, 'c.png': BYTES })
    const write = fs.write.bind(fs)
    const later: Promise<void>[] = []
    vi.spyOn(fs, 'write').mockImplementation(async (path, data) => {
      // Two more land while the first line is written: they go in the next write, together.
      if (later.length === 0)
        later.push(
          rememberRemoteAssets(fs, [{ assetId: 'b', path: 'b.png' }]),
          rememberRemoteAssets(fs, [{ assetId: 'c', path: 'c.png' }]),
        )
      await write(path, data)
    })

    await rememberRemoteAssets(fs, [{ assetId: 'a', path: 'a.png' }])
    await Promise.all(later)

    expect(fs.write).toHaveBeenCalledTimes(2)
    expect(await held(fs, 'a', 'b', 'c')).toEqual({ a: 'a.png', b: 'b.png', c: 'c.png' })
  })
})

describe('a reader that read before', () => {
  it('asks the store only about a file a removal reached or the index moved', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': BYTES, 'Images/b.png': BYTES })
    await rememberRemoteAssets(fs, [
      { assetId: 'a', path: 'Images/a.png' },
      { assetId: 'b', path: 'Images/b.png' },
    ])
    const before = await heldRemoteAssets(fs, ['a', 'b'])
    const stat = vi.spyOn(fs, 'stat')
    const statted = () =>
      stat.mock.calls.map(([path]) => path).filter(path => path.endsWith('.png'))

    expect(await heldRemoteAssets(fs, ['a', 'b'], { held: before, removed: [] })).toEqual(before)
    expect(statted()).toEqual([])

    await fs.remove('Images/b.png')
    const after = await heldRemoteAssets(fs, ['a', 'b'], { held: before, removed: ['Images'] })
    expect(Object.fromEntries(after)).toEqual({ a: 'Images/a.png' })
    expect(statted()).toEqual(['Images/a.png', 'Images/b.png'])
  })
})

describe('a file of the library that moves', () => {
  it('stays known, renamed or carried off with its folder', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': BYTES, 'Images/b.png': BYTES })
    await rememberRemoteAssets(fs, [
      { assetId: 'a', path: 'Images/a.png' },
      { assetId: 'b', path: 'Images/b.png' },
    ])

    await moveFiles(fs, [{ from: 'Images/a.png', to: 'Images/Walls/stone.png' }])
    expect(await held(fs, 'a')).toEqual({ a: 'Images/Walls/stone.png' })

    await moveFiles(fs, [{ from: 'Images', to: 'Pictures' }])
    expect(await held(fs, 'a', 'b')).toEqual({
      a: 'Pictures/Walls/stone.png',
      b: 'Pictures/b.png',
    })
  })

  it('stops counting in the trash, and counts again once restored', async () => {
    const fs = memoryFileSystem({ 'Images/a.png': BYTES })
    await rememberRemoteAssets(fs, [{ assetId: 'a', path: 'Images/a.png' }])

    await moveFiles(fs, [{ from: 'Images/a.png', to: '.trash/Images/a.png' }])
    expect(await held(fs, 'a')).toEqual({})

    await moveFiles(fs, [{ from: '.trash/Images/a.png', to: 'Images/a.png' }])
    expect(await held(fs, 'a')).toEqual({ a: 'Images/a.png' })
  })
})
