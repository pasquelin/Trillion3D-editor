// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { TaskWatch } from '@shared/domain/taskProgress'
import type { Viewport } from '@/engine/viewport'
import { setViewportStatus } from '@/engine/viewportRegistry'
import { TASK_ACTIONS } from '@/features/shell/taskActions'
import { emptyLevel } from '@/model/factory'
import { closeLevel, openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { act, fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { REFERENCE_ACTIONS } from './referenceActions'
import { ViewportReference } from './ViewportReference'

/** The button, its action and its task, the engine's own drawing stood for. */

const takeReference = vi.hoisted(() => vi.fn())
vi.mock('@/engine/referenceShot', () => ({ takeReference }))

/** A drawing under way: the test lands it. */
function drawing() {
  let land = (_picture: { arrayBuffer: () => Promise<ArrayBuffer> }): void => {}
  let watch: TaskWatch = {}
  takeReference.mockImplementation((_shot, _assets, _events, given: TaskWatch) => {
    watch = given
    return new Promise(resolve => (land = resolve))
  })
  return {
    watch: () => watch,
    land: () => land({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }),
  }
}

let fs = memoryFileSystem()
/** The view's size, as each test sets it. */
let shape = { width: 1000, height: 500 }
/** The pictures written, the folder's own role marker left out. */
const pictures = async () =>
  (await fs.list('Images').catch(() => []))
    .map(entry => entry.path)
    .filter(path => path.endsWith('.png'))

beforeAll(() => {
  registerActions([...REFERENCE_ACTIONS, ...TASK_ACTIONS])
})

beforeEach(() => {
  shape = { width: 1000, height: 500 }
  fs = memoryFileSystem()
  openInStore(fs)
  useProjectStore.setState({ roles: { image: 'Images' } })
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
  const view = {
    onRenderSize: () => () => undefined,
    size: () => shape,
    cameraPose: () => ({ position: [0, 1, 5], target: [0, 0, 0] }),
    lens: () => ({ fov: 50, near: 0.1 }),
  }
  // `as`: the members of the view the action reads.
  setViewportStatus('ready', view as unknown as Viewport)
})

afterEach(() => {
  setViewportStatus('closed')
  closeLevel()
  takeReference.mockReset()
})

describe('the reference image', () => {
  it('starts from the button, says how far it is, and is saved in the project', async () => {
    const shot = drawing()
    render(<ViewportReference />)
    fireEvent.click(screen.getByRole('button'))
    const bar = await screen.findByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('0')
    await waitFor(() => expect(takeReference).toHaveBeenCalled())
    expect(takeReference.mock.calls[0]?.[0]).toMatchObject({ width: 1000, height: 500, factor: 8 })
    act(() => shot.watch().onStep?.(1, 2))
    await waitFor(() => expect(bar.getAttribute('aria-valuenow')).toBe('50'))
    shot.land()
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull())
    expect(await pictures()).toHaveLength(1)
  })

  it('stops from the same button, and writes nothing', async () => {
    const shot = drawing()
    render(<ViewportReference />)
    fireEvent.click(screen.getByRole('button'))
    await screen.findByRole('progressbar')
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull())
    expect(shot.watch().signal?.aborted).toBe(true)
    shot.land()
    // A turn for the writes a landed picture would start.
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(await pictures()).toEqual([])
  })

  it('draws one at a time, at the view’s shape when one side is asked', async () => {
    const shot = drawing()
    const first = runAction('viewport.referenceImage', { width: 600, samples: 2 }, 'mcp')
    await waitFor(() => expect(takeReference).toHaveBeenCalled())
    expect(await runAction('viewport.referenceImage', {}, 'mcp')).toMatchObject({
      ok: false,
      error: expect.stringContaining('already being drawn'),
    })
    shot.land()
    expect(await first).toMatchObject({
      ok: true,
      data: {
        width: 600,
        height: 300,
        samples: 2,
        samplesPerPixel: 4,
        path: expect.stringMatching(/^Images\/.*\.png$/),
      },
    })
  })

  it('keeps the view’s shape when a side reaches a bound', async () => {
    shape = { width: 9000, height: 1000 }
    takeReference.mockRejectedValue(new Error('not drawn'))
    const sizeOf = async (asked: object) => {
      await runAction('viewport.referenceImage', asked, 'mcp')
      const { width, height } = takeReference.mock.lastCall?.[0] ?? {}
      return [width, height]
    }
    expect(await sizeOf({})).toEqual([4096, 455])
    expect(await sizeOf({ height: 1000 })).toEqual([4096, 455])
    shape = { width: 200, height: 40 }
    expect(await sizeOf({})).toEqual([320, 64])
  })

  it('stops when another project opens', async () => {
    const shot = drawing()
    const answer = runAction('viewport.referenceImage', {}, 'mcp')
    await waitFor(() => expect(takeReference).toHaveBeenCalled())
    openInStore(memoryFileSystem(), 'other')
    expect(shot.watch().signal?.aborted).toBe(true)
    expect(await answer).toMatchObject({ ok: true, data: { cancelled: true } })
  })

  // Its opening lets go of the materials every world wears: the picture would miss them.
  it('stops when the same project is opened again', async () => {
    const shot = drawing()
    const answer = runAction('viewport.referenceImage', {}, 'mcp')
    await waitFor(() => expect(takeReference).toHaveBeenCalled())
    openInStore(memoryFileSystem())
    expect(shot.watch().signal?.aborted).toBe(true)
    expect(await answer).toMatchObject({ ok: true, data: { cancelled: true } })
  })

  it('gives an agent the engine’s own refusal', async () => {
    takeReference.mockRejectedValue(new Error('The view did not hold its image'))
    expect(await runAction('viewport.referenceImage', {}, 'mcp')).toMatchObject({
      ok: false,
      error: expect.stringContaining('did not hold'),
    })
  })
})
