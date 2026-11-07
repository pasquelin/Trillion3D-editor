// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import type { IDockviewPanelProps } from 'dockview-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentParams } from '@/features/shell/documents'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { ImageDocument } from './ImageDocument'

// The worker that serves project files has no jsdom: a file answers at a URL of its own here.
vi.mock('./useProjectFileUrl', () => ({
  useProjectFileUrl: (path: string | null) => (path ? `https://project.test/${path}` : null),
}))

/** What wakes a picture's tab: its own file, not every write of the project. */

const PATH = 'Images/a.png'
const FILM = 'Video/a.mp4'
let fs: FileSystem
let stats = vi.fn()

const panelFor = (path: string) =>
  // `as`: the document reads its params alone of what the dock hands a panel.
  ({ params: { path } }) as IDockviewPanelProps<DocumentParams>

const settled = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 60)))

beforeEach(() => {
  const raw = memoryFileSystem({ [PATH]: 'x', [FILM]: 'y', 'Scenes/Main.scene.json': '{}' })
  stats = vi.fn(raw.stat)
  fs = watchedFileSystem({ ...raw, stat: stats })
  useProjectStore.setState({ fs })
})

afterEach(() => useProjectStore.setState({ fs: null }))

describe('a picture’s tab', () => {
  it('reads nothing when another file is written', async () => {
    render(<ImageDocument {...panelFor(PATH)} />)
    await settled()
    stats.mockClear()

    await act(() => fs.write('Scenes/Main.scene.json', '{"a":1}'))
    await settled()

    expect(stats).not.toHaveBeenCalled()
  })

  it('reads its own file again when it is written', async () => {
    render(<ImageDocument {...panelFor(PATH)} />)
    await settled()
    stats.mockClear()

    await act(() => fs.write(PATH, 'yy'))
    await settled()

    expect(stats).toHaveBeenCalledWith(PATH)
  })

  it('says so when a folder is taken away with the file in it', async () => {
    render(<ImageDocument {...panelFor(PATH)} />)
    await settled()

    await act(() => fs.remove('Images'))
    await settled()

    await waitFor(() => expect(screen.queryByText(/plus ouvert/)).toBeTruthy())
  })
})

describe('a film’s tab', () => {
  it('is the browser’s player, with no picture and no zoom', async () => {
    const { container } = render(<ImageDocument {...panelFor(FILM)} />)

    await waitFor(() => expect(container.querySelector('video')).not.toBeNull())

    expect(container.querySelector('video')?.controls).toBe(true)
    expect(container.querySelector('img')).toBeNull()
  })

  it('says so when the browser cannot play it', async () => {
    const { container } = render(<ImageDocument {...panelFor(FILM)} />)
    await waitFor(() => expect(container.querySelector('video')).not.toBeNull())

    fireEvent.error(container.querySelector('video') as Element)

    expect(await screen.findByText(/Cette vidéo ne peut pas être lue/)).toBeInTheDocument()
  })
})

describe('a picture the browser cannot draw', () => {
  it('says so rather than leaving a blank surface', async () => {
    const { container } = render(<ImageDocument {...panelFor(PATH)} />)
    await waitFor(() => expect(container.querySelector('img')).not.toBeNull())

    fireEvent.error(container.querySelector('img') as Element)

    expect(await screen.findByText(/Cette image ne peut pas être affichée/)).toBeInTheDocument()
  })
})
