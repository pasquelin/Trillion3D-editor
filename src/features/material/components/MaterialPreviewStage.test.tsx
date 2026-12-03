// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, cleanup, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PREVIEW, type MaterialDomain } from '@/model/materialAsset'
import { webGpu } from '@/testing/webGpu-fixtures'
import { MaterialPreviewStage } from './MaterialPreviewStage'

/** Each world opened, with what it was asked to show since. */
const worlds = vi.hoisted(() => [] as { shown: string[]; disposed: boolean }[])

// The engine's own test of WebGPU answers for the engine loaded.
vi.mock('@/engine/loadEngine', async () => {
  const { engineAskingWebGpu } = await import('@/testing/webGpu-fixtures')
  return { loadEngine: async () => engineAskingWebGpu }
})
vi.mock('@/engine/materialPreview', () => ({
  createMaterialPreview: (_engine: unknown, _canvas: unknown, path: string) => {
    const world = { shown: [path], disposed: false }
    worlds.push(world)
    return {
      // As the real one: the file already shown is no change.
      show: (next: string) => {
        if (world.shown.at(-1) !== next) world.shown.push(next)
      },
      setShape: () => undefined,
      setBackground: () => undefined,
      setSpin: () => undefined,
      frame: () => undefined,
      resize: () => undefined,
      dispose: () => {
        world.disposed = true
      },
    }
  },
}))

const flush = () => act(async () => undefined)

const stage = (path: string, kept: boolean, domain: MaterialDomain = 'surface') => (
  <MaterialPreviewStage path={path} preview={DEFAULT_PREVIEW} domain={domain} kept={kept} />
)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.stubGlobal('navigator', { gpu: webGpu() })
  // Laid out at once: a canvas with no size is one still being laid out.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly told: () => void) {}
      observe() {
        this.told()
      }
      disconnect() {}
    },
  )
})

afterEach(async () => {
  // Whatever world a case kept, even one that failed before unmounting, is let go before the next.
  cleanup()
  await act(async () => vi.advanceTimersByTime(20_000))
  worlds.length = 0
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the material preview', () => {
  it('shows another material in the world it has, never in a new one', async () => {
    const view = render(stage('A.mtlx', true))
    await flush()
    view.rerender(stage('B.mtlx', true, 'postProcess'))
    await flush()
    expect(worlds).toHaveLength(1)
    expect(worlds[0]?.shown).toEqual(['A.mtlx', 'B.mtlx'])
    view.unmount()
  })

  it('keeps the Aperçu’s world a while once its panel goes, and lets it go past that', async () => {
    const first = render(stage('A.mtlx', true))
    await flush()
    first.unmount()
    await act(async () => vi.advanceTimersByTime(5_000))
    const again = render(stage('A.mtlx', true))
    await flush()
    expect(worlds).toHaveLength(1)
    expect(worlds[0]?.disposed).toBe(false)

    again.unmount()
    await act(async () => vi.advanceTimersByTime(10_000))
    expect(worlds[0]?.disposed).toBe(true)
  })

  it('lets an instance’s own world go with its tab', async () => {
    const view = render(stage('I.mtlx', false))
    await flush()
    view.unmount()
    expect(worlds[0]?.disposed).toBe(true)
  })

  it('says why it draws nothing in a browser without WebGPU', async () => {
    // A page afresh: the engine's answer is kept once per page. Its words read the languages.
    vi.resetModules()
    vi.stubGlobal('navigator', { languages: ['fr'], language: 'fr' })
    const { MaterialPreviewStage: Fresh } = await import('./MaterialPreviewStage')
    const view = render(
      <Fresh path="A.mtlx" preview={DEFAULT_PREVIEW} domain="surface" kept={false} />,
    )
    await flush()
    expect(screen.getByRole('status').textContent).toMatch(/WebGPU/)
    view.unmount()
  })
})
