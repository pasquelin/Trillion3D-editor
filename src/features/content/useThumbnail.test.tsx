// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@/testing/library-fixtures'
import { useEntryPreview } from './entryPresentation'
import type { ListedEntry } from './fileOps'
import { useThumbnails } from './thumbnails'
import { useThumbnail } from './useThumbnail'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'

vi.mock('./useProjectFileUrl', () => ({ useProjectUrlsReady: () => true }))

/** How many times a surface showing `path` is drawn while `change` happens. */
function drawsOf(path: string, change: () => void): number {
  let draws = 0
  renderHook(() => {
    draws += 1
    return useThumbnail(path)
  })
  act(change)
  return draws - 1
}

describe('a surface showing one file’s picture', () => {
  // Its URL names the open project: with none, a file has none.
  beforeEach(() => {
    useProjectStore.setState({
      record: { id: 'p1', name: 'P1', storage: 'opfs', created: 0, opened: 0 },
    })
    useThumbnails.setState({ drawn: {}, moved: {} })
  })

  // A burst of writes to materials and images drew every image of every slot again.
  it('is drawn again for what a material is drawn with only when it shows a material', () => {
    // Already answered: what each ask lands changes nothing here.
    useThumbnails.setState({ drawn: { 'Materials/Rust.mtlx': null } })
    const bump = () => useThumbnails.setState(state => ({ looks: state.looks + 1 }))

    expect(drawsOf('Images/Brick.png', bump)).toBe(0)
    expect(drawsOf('Materials/Rust.mtlx', bump)).toBe(1)
  })

  // A picked folder changes behind the editor's back: an image in a slot kept the old one.
  it('is drawn again on coming back to a picked folder, an image as a drawn file', () => {
    useThumbnails.setState({ drawn: { 'Audio/Wind.ogg': null } })
    const back = () => useThumbnails.setState(state => ({ returns: state.returns + 1 }))

    expect(drawsOf('Images/Brick.png', back)).toBe(1)
    expect(drawsOf('Audio/Wind.ogg', back)).toBe(1)
  })

  // A tile and a slot showed one image under two URLs: fetched and decoded twice, refreshed apart.
  it('is shown at the URL a tile of the browser shows it at, moved on disk or not', () => {
    const brick: ListedEntry = {
      path: 'Images/Brick.png',
      name: 'Brick.png',
      kind: 'file',
      size: 3,
      modified: 42,
      asset: 'texture',
    }
    const { result } = renderHook(() => ({
      slot: useThumbnail(brick.path),
      tile: useEntryPreview()(brick),
    }))
    const first = result.current

    act(() => useThumbnails.setState(state => ({ moved: { ...state.moved, [brick.path]: 43 } })))

    expect(first.slot).toBeDefined()
    expect(first.tile).toBe(first.slot)
    expect(result.current.slot).not.toBe(first.slot)
    expect(result.current.tile).toBe(result.current.slot)
  })

  // Kept by its path alone, a slot showed the project left behind's file of that path.
  it('shows another project’s file of the same path once that project is opened', () => {
    const { result } = renderHook(() => useThumbnail('Images/Brick.png'))
    expect(result.current).toContain('/@project/p1/Images/Brick.png')

    act(() =>
      useProjectStore.setState({
        record: { id: 'p2', name: 'P2', storage: 'opfs', created: 0, opened: 0 },
      }),
    )

    expect(result.current).toContain('/@project/p2/Images/Brick.png')
  })

  // A surface that shows nothing has nothing to fetch again.
  it('is not drawn again on coming back while it shows no file', () => {
    const back = () => useThumbnails.setState(state => ({ returns: state.returns + 1 }))

    expect(drawsOf('', back)).toBe(0)
  })

  // A menu of two hundred rows registered a thousand listeners, each run on every change.
  it('follows the pictures once, and nothing while it shows no file', () => {
    const follow = vi.spyOn(useThumbnails, 'subscribe')
    const files = vi.spyOn(useProjectStore, 'subscribe')

    renderHook(() => useThumbnail(''))
    expect(follow).not.toHaveBeenCalled()
    renderHook(() => useThumbnail('Images/Brick.png'))
    expect(follow).toHaveBeenCalledOnce()
    expect(files).not.toHaveBeenCalled()
    follow.mockRestore()
    files.mockRestore()
  })

  it('is drawn again when its own file is written, not when another one is', async () => {
    const fs = watchedFileSystem(memoryFileSystem())
    useThumbnails.setState({ drawn: { 'Audio/Wind.ogg': null, 'Audio/Rain.ogg': null } })
    let draws = 0
    renderHook(() => {
      draws += 1
      return useThumbnail('Audio/Wind.ogg')
    })

    await act(() => fs.write('Audio/Rain.ogg', 'rain'))
    expect(draws).toBe(1)
    await act(() => fs.write('Audio/Wind.ogg', 'wind'))
    expect(draws).toBe(2)
  })
})
