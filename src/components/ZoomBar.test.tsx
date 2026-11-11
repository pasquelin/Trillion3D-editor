// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@/testing/library-fixtures'
import { CANVAS_MAX_SCALE, CANVAS_MIN_SCALE } from '@/engines/canvas/viewport'
import { i18n } from '@/i18n/i18n'
import { CanvasReadout } from './CanvasReadout'
import { ZoomBar } from './ZoomBar'

/** The shared corners of a canvas: the zoom bar and the readout across from it. French texts. */

const t = (key: string) => i18n.t(key)
const tipOf = (element: HTMLElement) => element.getAttribute('data-tooltip-content') ?? ''

function bar(scale: number) {
  const onZoom = vi.fn()
  render(<ZoomBar scale={scale} onZoom={onZoom} />)
  return { onZoom, toolbar: screen.getByRole('toolbar', { name: t('imageView.zoomBar') }) }
}

describe('the zoom bar', () => {
  it('is the shared toolbar, laid horizontally: out, the reading, in, fit', () => {
    const { toolbar } = bar(1)

    expect(toolbar.getAttribute('aria-orientation')).toBe('horizontal')
    const names = within(toolbar)
      .getAllByRole('button')
      .map(button => button.getAttribute('aria-label') ?? '')
    expect(names[0]).toMatch(t('imageView.zoomOut'))
    expect(names[1]).toMatch(/^100/)
    expect(names[2]).toMatch(t('imageView.zoomIn'))
    expect(names[3]).toMatch(t('imageView.fit'))
  })

  it('explains every button beyond its name', () => {
    const { toolbar } = bar(1)
    const hints = ['zoomOutHint', 'actualHint', 'zoomInHint', 'fitHint']

    within(toolbar)
      .getAllByRole('button')
      .forEach((button, at) => expect(tipOf(button)).toContain(t(`imageView.${hints[at]}`)))
  })

  // An interface's editor shows a page, not a picture's pixels.
  it('says what fitting and actual size mean for what the canvas shows, when told', () => {
    const hints = { fit: 'Cadre la page', actual: 'Un pixel de la page' }
    render(<ZoomBar scale={1} onZoom={vi.fn()} hints={hints} />)
    const tips = within(screen.getByRole('toolbar', { name: t('imageView.zoomBar') }))
      .getAllByRole('button')
      .map(tipOf)

    expect(tips[1]).toContain(hints.actual)
    expect(tips[3]).toContain(hints.fit)
  })

  it('takes each of the four steps', () => {
    const { onZoom, toolbar } = bar(1)

    for (const button of within(toolbar).getAllByRole('button')) fireEvent.click(button)

    expect(onZoom.mock.calls.map(([step]) => step)).toEqual(['out', 'actual', 'in', 'fit'])
  })

  it('reads one decimal under 100 %, and its reading opens its name', () => {
    bar(0.037)

    expect(screen.getByRole('button', { name: /^3,7/ }).textContent).toMatch(/^3,7/)
  })

  it('greys out at the smallest scale, and in at the largest, saying nothing more', () => {
    const { onZoom } = bar(CANVAS_MIN_SCALE)
    const out = screen.getByRole('button', { name: new RegExp(t('imageView.zoomOut')) })
    expect(out.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(out)
    expect(onZoom).not.toHaveBeenCalled()

    document.body.replaceChildren()
    bar(CANVAS_MAX_SCALE)
    const zoomIn = screen.getByRole('button', { name: new RegExp(t('imageView.zoomIn')) })
    expect(zoomIn.getAttribute('aria-disabled')).toBe('true')
  })
})

describe('the readout across from it', () => {
  it('joins what it is given, leaving out what is not there', () => {
    render(<CanvasReadout facts={['64 × 64 px', false, null, '12 Ko']} />)

    // Each fact isolated, so a number and its unit keep their order in Arabic.
    expect(document.body.textContent).toBe('\u206864 × 64 px\u2069 · \u206812 Ko\u2069')
  })

  it('draws nothing with nothing to say', () => {
    const { container } = render(<CanvasReadout facts={[false, undefined]} />)

    expect(container.childElementCount).toBe(0)
  })

  it('sits in the start corner, deaf to the pointer, whatever the language', () => {
    render(<CanvasReadout facts={['64 × 64 px']} />)
    const box = document.body.firstElementChild?.firstElementChild

    expect(box?.className).toMatch(/\bstart-2\b/)
    expect(box?.className).toMatch(/\bpointer-events-none\b/)
    expect(box?.className).not.toMatch(/\b(left|right)-\d/)
    // Wider at its ends than the bar's box, which holds buttons rather than words.
    expect(box?.className).toMatch(/\bpx-2\b/)
  })
})
