// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WheelState } from '@game'
import { useEditorStore } from '@/stores/editor'
import { PlayDebug } from './PlayDebug'

/**
 * Ported from AI Desktop Studio's `GameWindowDebug.test.tsx`, on the editor's running game: the
 * figures come from the engine's frames rather than a runtime report. Expected texts are French.
 */

type Frame = { frame: number; metrics: Record<string, number | null> }

const engine = vi.hoisted(() => {
  const held: { hook: ((frame: Frame) => void) | null; wheels: WheelState[] } = {
    hook: null,
    wheels: [],
  }
  return held
})

vi.mock('./play', () => ({
  runningGame: () => ({
    wheels: () => engine.wheels,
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

/** The header's own reading of the game's world over the last second (`readWorld`). */
const reading = vi.hoisted(() => ({ gpuMs: 1.3 as number | null }))
vi.mock('@/engine/frameReadout', () => ({
  readWorld: () => ({ fps: 60, ms: 16.7, worstMs: 18, cpuMs: 2.5, gpuMs: reading.gpuMs }),
}))

const METRICS = {
  cpuFrameMs: 2.5,
  gpuFrameMs: 1.25,
  drawCalls: 4,
  totalSubmittedTriangles: 120,
}

/** Two frames a second apart: the drawer reads them, and the header's reading of the second. */
function playOneSecond(): void {
  const now = vi.spyOn(performance, 'now')
  now.mockReturnValue(1000)
  act(() => engine.hook?.({ frame: 12, metrics: METRICS }))
  now.mockReturnValue(2000)
  act(() => engine.hook?.({ frame: 72, metrics: METRICS }))
}

const debug = () => screen.getByRole('button', { name: 'Débogage' })

/** A wheel of the driven vehicle, on the ground unless `onGround` says otherwise. */
const wheel = (own: Partial<WheelState>): WheelState => ({
  onGround: true,
  compression: 0.4,
  longitudinalSlip: 0,
  lateralSlip: 0,
  angularVelocity: 0,
  contactPoint: [0, 0, 0],
  contactNormal: [0, 1, 0],
  load: 3600,
  slideAlong: 0,
  slideAcross: 0,
  groundMaterial: -1,
  ...own,
})

beforeEach(() => {
  engine.wheels = []
  reading.gpuMs = 1.3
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
    expect(container.textContent).toMatch(/CPU 2,5 ms · rendu 1,3 ms/)
    expect(container.textContent).toMatch(/4 appels de dessin · 120 triangles/)
  })

  it('says a frame the engine did not count as uncounted, never as zero', () => {
    const { container } = render(<PlayDebug />)
    fireEvent.click(debug())
    reading.gpuMs = null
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

  it('reads each wheel of the driven vehicle: its load, its slides, its normal, its ground', () => {
    engine.wheels = [
      wheel({ load: 3812.4, slideAlong: 1.5, slideAcross: -0.25, groundMaterial: 2 }),
      wheel({ groundMaterial: -1 }),
      wheel({ onGround: false, load: 0 }),
      wheel({ groundMaterial: 0 }),
    ]
    const { container } = render(<PlayDebug />)
    fireEvent.click(debug())
    playOneSecond()

    const text = container.textContent ?? ''
    expect(text).toMatch(/Roue 1 : 3\u202f812 N, glisse 1,5 m\/s en long et -0,25 m\/s en travers/)
    expect(text).toMatch(/normale 0 1 0, calque 2 du terrain/)
    expect(text).toMatch(/Roue 2 : .*hors d’un terrain/)
    expect(text).toMatch(/Roue 3 : en l’air/)
    expect(text).toMatch(/Roue 4 : .*terrain sans calque dominant/)
  })

  it('says there is nothing wrong when there is nothing wrong', () => {
    const { container } = render(<PlayDebug />)

    fireEvent.click(debug())

    expect(container.textContent).toMatch(/Aucune faute/)
  })
})
