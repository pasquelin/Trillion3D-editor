// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { PaneRect } from '@/engine/panes'
import { useEditorStore } from '@/stores/editor'
import { DEG, fromAxisAngle, type Quat, type V3 } from '@shared/vec3'
import { DEFAULT_SHOW_FLAGS } from './showFlags'
import { VIEW_ACTIONS } from './viewActions'
import { ViewportAxes } from './ViewportAxes'

type Eye = { at: V3; turn: Quat }

const AHEAD: Quat = { x: 0, y: 0, z: 0, w: 1 }

/** A viewport as the readout reads it: its views, and a frame drawn on demand. */
function fakeViewport(eyes: Eye[], rects: readonly (PaneRect | null)[] = [null]) {
  const hooks = new Set<() => void>()
  return {
    eyes,
    hooks,
    frame: () => act(() => hooks.forEach(hook => hook())),
    world: {
      onFrame(hook: () => void) {
        hooks.add(hook)
        return () => hooks.delete(hook)
      },
    },
    panes: () =>
      eyes.map((eye, index) => ({
        index,
        rect: rects[index] ?? null,
        camera: () => ({ getWorldPosition: () => eye.at, getWorldQuaternion: () => eye.turn }),
      })),
  }
}

/** The text a reader sees, without the marks that isolate each number. */
const plain = (element: Element | null | undefined) =>
  (element?.textContent ?? '').replace(/[⁨⁩]/g, '')

const readouts = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>('[data-pane]'))
const shownReadouts = (container: HTMLElement) =>
  readouts(container).filter(readout => !readout.hidden)

beforeAll(() => registerActions(VIEW_ACTIONS))

beforeEach(() => {
  useEditorStore.setState({ play: 'editing', showFlags: DEFAULT_SHOW_FLAGS })
})

describe('the view axes', () => {
  it('reads where the view’s camera stands and looks, in the editor’s language', () => {
    const viewport = fakeViewport([{ at: { x: 1.234, y: 2, z: -3 }, turn: AHEAD }])
    const { container } = render(<ViewportAxes viewport={viewport} />)

    const [readout] = shownReadouts(container)
    expect(plain(readout?.querySelector('[data-reading="position"]'))).toBe(
      'X 1,23 · Y 2,00 · Z -3,00 m',
    )
    expect(plain(readout?.querySelector('[data-reading="heading"]'))).toBe('Lacet 0° · Tangage 0°')
    // Its tooltip says what it shows rather than repeating it, on its line: the one part that
    // takes the pointer, the canvas behind the tripod still picked, orbited and swept.
    const hinted = readout?.querySelectorAll('[data-tooltip-content]')
    expect(hinted).toHaveLength(1)
    expect(hinted?.[0]?.getAttribute('data-tooltip-content')).toMatch(/^Les axes du monde/)
    expect(hinted?.[0]?.querySelector('[data-reading="position"]')).not.toBeNull()
    expect(readout?.querySelectorAll('.pointer-events-auto')).toHaveLength(1)
    expect(hinted?.[0]?.classList.contains('pointer-events-auto')).toBe(true)
  })

  it('follows the camera at each frame the view draws', () => {
    const viewport = fakeViewport([{ at: { x: 0, y: 0, z: 0 }, turn: AHEAD }])
    const { container } = render(<ViewportAxes viewport={viewport} />)

    const eye = viewport.eyes[0]
    if (!eye) throw new Error('no eye')
    eye.at = { x: 5, y: 1.5, z: 0 }
    eye.turn = fromAxisAngle({ x: 0, y: 1, z: 0 }, 90 * DEG)
    viewport.frame()

    const readout = shownReadouts(container)[0]
    expect(plain(readout?.querySelector('[data-reading="position"]'))).toBe(
      'X 5,00 · Y 1,50 · Z 0,00 m',
    )
    expect(plain(readout?.querySelector('[data-reading="heading"]'))).toBe('Lacet 90° · Tangage 0°')
    // Looking towards −X, the X arm comes at the eye, drawn last, over the two others.
    const arms = Array.from(readout?.querySelectorAll('[data-axis]') ?? [])
    expect(arms.at(-1)?.getAttribute('data-axis')).toBe('x')
  })

  it('draws X to the right and Y up for a camera looking down −Z', () => {
    const viewport = fakeViewport([{ at: { x: 0, y: 0, z: 0 }, turn: AHEAD }])
    const { container } = render(<ViewportAxes viewport={viewport} />)

    const arm = (axis: string) => container.querySelector(`[data-axis="${axis}"] line`)
    expect(arm('x')?.getAttribute('x2')).toBe('16.00')
    expect(arm('y')?.getAttribute('y2')).toBe('-16.00')
    // The negative end of X, across: a ball on the left.
    expect(container.querySelector('[data-back="x"]')?.getAttribute('cx')).toBe('-16.00')
  })

  it('puts one readout over each pane of the four views, and one only for a single view', () => {
    const rects = [
      { x: 0, y: 0, width: 400, height: 300 },
      { x: 400, y: 0, width: 400, height: 300 },
      { x: 0, y: 300, width: 400, height: 300 },
      { x: 400, y: 300, width: 400, height: 300 },
    ]
    const eyes = rects.map((_, index) => ({ at: { x: index, y: 0, z: 0 }, turn: AHEAD }))
    const viewport = fakeViewport(eyes, rects)
    const { container } = render(<ViewportAxes viewport={viewport} />)

    const four = shownReadouts(container)
    expect(four).toHaveLength(4)
    expect(four[3]?.style).toMatchObject({ left: '400px', top: '300px', width: '400px' })
    expect(plain(four[3]?.querySelector('[data-reading="position"]'))).toMatch(/^X 3,00/)

    // Back to one view: the next frame hides the three others.
    viewport.eyes.splice(1)
    viewport.frame()
    expect(shownReadouts(container)).toHaveLength(1)
  })

  it('is hidden while a game plays, and stops listening to the frames', () => {
    const viewport = fakeViewport([{ at: { x: 0, y: 0, z: 0 }, turn: AHEAD }])
    const { container } = render(<ViewportAxes viewport={viewport} />)
    expect(viewport.hooks.size).toBe(1)

    act(() => useEditorStore.setState({ play: 'playing' }))

    expect(readouts(container)).toHaveLength(0)
    expect(viewport.hooks.size).toBe(0)
  })

  it('is hidden by its show flag, which an agent sets as the View menu does', async () => {
    const viewport = fakeViewport([{ at: { x: 0, y: 0, z: 0 }, turn: AHEAD }])
    const { container } = render(<ViewportAxes viewport={viewport} />)
    expect(DEFAULT_SHOW_FLAGS.axes).toBe(true)

    await act(async () => {
      await runAction('viewport.setShowFlags', { axes: false })
    })
    expect(readouts(container)).toHaveLength(0)

    await act(async () => {
      await runAction('viewport.setShowFlags', { axes: true })
    })
    expect(shownReadouts(container)).toHaveLength(1)
  })
})
