import { describe, expect, it } from 'vitest'
import { watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { walkFiles } from '@/vfs/types'
import { projectFiles } from './untilFilesChange'

describe('the walk every reader shares', () => {
  it('follows written and removed files without walking again', async () => {
    const raw = memoryFileSystem({ 'A/b.png': 'x', 'A/c/d.json': '{}', 'E.txt': 'x' })
    let lists = 0
    const fs = watchedFileSystem({ ...raw, list: dir => ((lists += 1), raw.list(dir)) })
    await projectFiles(fs)
    const once = lists
    await fs.write('A/a.png', 'new')
    await fs.write('E.txt', 'longer')
    await fs.remove('A/c')
    await fs.mkdir('F')
    const patched = await projectFiles(fs)
    expect(lists).toBe(once)
    expect(patched).toEqual(await walkFiles(raw))
  })
})
