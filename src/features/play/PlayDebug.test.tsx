// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditorStore } from '@/stores/editor'
import { PlayDebug } from './PlayDebug'

/**
 * Ported from AI Desktop Studio's `GameWindowDebug.test.tsx`, on the editor's running game: the
 * figures come from the engine's frames rather than a runtime report. Expected texts are French.
 */

type Frame = { frame: number; metrics: Record<string, number | null> }

const engine = vi.hoisted(() => {
  const held: { hook: ((frame: Frame) => void) | null } = { hook: null }
  return held
})

vi.mock('./play', () => ({
  runningGame: () => ({
    world: {
      onFrame: (hook: (frame: Frame) => void) => {
        engine.hook = hook
        return () => {
          engine.hook = null
        }
      },
    },
  }),
}))

const METRICS = {
  cpuFrameMs: 2.5,
  gpuFrameMs: 1.25,
  drawCalls: 4,
  totalSubmittedTriangles: 120,
}

/** Two frames a second apart, sixty drawn between them: what the drawer reads as 60 i/s. */
function playOneSecond(): void {
  const now = vi.spyOn(performance, 'now')
  now.mockReturnValue(1000)
  act(() => engine.hook?.({ frame: 12, metrics: METRICS }))
  now.mockReturnValue(2000)
  act(() => engine.hook?.({ frame: 72, metrics: METRICS }))
}

const debug = () => screen.getByRole('button', { name: 'Débogage' })

beforeEach(() => {
  useEditorStore.setState({ faults: [] })
  vi.spyOn(performance, 'now').mockReturnValue(0)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('what a running game says about itself', () => {
  /** 🛑 The figures sit where a game draws its own interface: nothing is shown until asked for. */
  it('shows nothing, and reads no frame, until the drawer is opened', () => {
    const { container } = render(<PlayDebug />)

    expect(container.textContent).not.toMatch(/i\/s/)
    expect(engine.hook).toBeNull()

    fireEvent.click(debug())
    playOneSecond()

    expect(container.textContent).toMatch(/60 i\/s · pas 72/)
    expect(container.textContent).toMatch(/CPU 2,5 ms · rendu 1,25 ms/)
    expect(container.textContent).toMatch(/4 appels de dessin · 120 triangles/)
  })

  it('says a frame the engine did not count as uncounted, never as zero', () => {
    const { container } = render(<PlayDebug />)
    fireEvent.click(debug())
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    act(() => engine.hook?.({ frame: 1, metrics: { cpuFrameMs: 2, drawCalls: null } }))

    expect(container.textContent).toMatch(/rendu — ms/)
    expect(container.textContent).not.toMatch(/appels de dessin/)
  })

  it('names the last fault in full, and says so on the closed button', () => {
    useEditorStore.setState({ faults: ['Coin.ts:3 — first', 'Coin.ts:9 — broken'] })
    const { container } = render(<PlayDebug />)

    // Warned on the closed drawer too, or a fault would wait for somebody to think of looking.
    expect(debug().className).toMatch(/text-warning/)

    fireEvent.click(debug())

    expect(container.textContent).toMatch(/2 erreurs/)
    expect(container.textContent).toMatch(/Coin\.ts:9 — broken/)
  })

  it('says there is nothing wrong when there is nothing wrong', () => {
    const { container } = render(<PlayDebug />)

    fireEvent.click(debug())

    expect(container.textContent).toMatch(/Aucune faute/)
  })
})
