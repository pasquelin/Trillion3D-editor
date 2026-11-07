// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THUMBNAILS_FOLDER } from '@shared/domain/project'
import { useProjectStore, watchedFileSystem, type FileChange } from '@/stores/project'
import { act, render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { FILES_BURST_MS, useFilesSettled } from './useFilesSettled'

/**
 * A reader of the files is woken by a write, and only its answer draws it: a write it finds nothing
 * new in costs its panel no render, however large the panel.
 */

let fs: FileSystem
const reads = vi.fn()
let renders = 0

function Reader({ tag, touches }: { tag: string; touches?: (change: FileChange) => boolean }) {
  renders += 1
  useFilesSettled(
    (_fs, alive) => {
      reads(tag, alive)
      return Promise.resolve()
    },
    [],
    touches,
  )
  return null
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(FILES_BURST_MS + 1))
const write = (path: string) => act(() => fs.write(path, 'x'))

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  renders = 0
  fs = watchedFileSystem(memoryFileSystem())
  useProjectStore.setState({ fs })
})

afterEach(() => {
  vi.useRealTimers()
  useProjectStore.setState({ fs: null })
})

describe('a reader of the project’s files', () => {
  it('reads once at the start, and again once a burst of changes has settled', async () => {
    render(<Reader tag="one" />)
    await settle()
    expect(reads).toHaveBeenCalledTimes(1)

    await write('a.txt')
    await write('b.txt')
    await write('c.txt')
    await settle()

    expect(reads).toHaveBeenCalledTimes(2)
  })

  it('is not drawn by a write: only its answer draws it', async () => {
    render(<Reader tag="one" />)
    await settle()
    const drawn = renders

    await write('a.txt')
    await settle()

    expect(reads).toHaveBeenCalledTimes(2)
    expect(renders).toBe(drawn)
  })

  it('is not drawn by a change it keeps either', async () => {
    const touches = ({ path }: FileChange) => path === 'a.txt'
    render(<Reader tag="one" touches={touches} />)
    await settle()
    const drawn = renders

    await write('b.txt')
    await settle()
    expect(reads).toHaveBeenCalledTimes(1)

    await write('a.txt')
    await settle()
    expect(reads).toHaveBeenCalledTimes(2)
    expect(renders).toBe(drawn)
  })

  // The browser's own drawings are in no listing: each one the grid draws would read it all again.
  it('is not woken by a thumbnail written', async () => {
    render(<Reader tag="one" />)
    await settle()

    await write(`${THUMBNAILS_FOLDER}/key.png`)
    await settle()

    expect(reads).toHaveBeenCalledTimes(1)
  })

  // What a read asks of is the last render's, not the one it was armed in.
  it('reads with what the last render knew', async () => {
    let setTag: (tag: string) => void = () => undefined
    function Tagged() {
      const [tag, set] = useState('first')
      setTag = set
      return <Reader tag={tag} />
    }
    render(<Tagged />)
    await settle()
    act(() => setTag('second'))

    await write('a.txt')
    await settle()

    expect(reads).toHaveBeenLastCalledWith('second', expect.any(Function))
  })

  it('takes back a read overtaken by a newer one', async () => {
    render(<Reader tag="one" />)
    await settle()
    const alive = reads.mock.lastCall?.[1] as () => boolean // `as`: the mock keeps no types.
    expect(alive()).toBe(true)

    await write('a.txt')

    expect(alive()).toBe(false)
  })

  it('stops reading once it is gone', async () => {
    const { unmount } = render(<Reader tag="one" />)
    await settle()

    unmount()
    await write('a.txt')
    await settle()

    expect(reads).toHaveBeenCalledTimes(1)
  })

  // A caller whose answer changed is still drawn: the read's own state does it.
  it('draws what its read answers', async () => {
    function Listing() {
      const [files, setFiles] = useState(0)
      useFilesSettled(async (from, alive) => {
        const found = (await from.list('')).length
        if (alive()) setFiles(found)
      }, [])
      return <p>{files} files</p>
    }
    render(<Listing />)
    await settle()
    expect(screen.getByText('0 files')).toBeTruthy()

    await write('a.txt')
    await settle()

    expect(screen.getByText('1 files')).toBeTruthy()
  })
})
