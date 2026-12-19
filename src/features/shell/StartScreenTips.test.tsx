// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n, i18nReady } from '@/i18n/i18n'
import { servedTip, StartScreenTips } from './StartScreenTips'
import { START_TIPS, TIP_MS } from './startTips'

beforeAll(async () => {
  await i18nReady
})

/** What the row was asked to slide to, as jsdom lays nothing out. */
const slid = vi.fn()

/** The reader's motion preference, as the browser answers it. */
let lessMotion = false

beforeEach(() => {
  vi.useFakeTimers()
  slid.mockClear()
  lessMotion = false
  Element.prototype.scrollTo = slid
  window.matchMedia = vi.fn((query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && lessMotion,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
})

afterEach(() => {
  vi.useRealTimers()
})

/** The dots, one per tip, in the order the tips turn in. */
const dots = () => screen.getAllByRole('button')
/** The index of the tip in view: its dot is the current one. */
const shown = () => dots().findIndex(dot => dot.getAttribute('aria-current') === 'true')
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))
const card = (container: HTMLElement) => container.querySelector('section') ?? container

describe('the start screen’s tips', () => {
  it('holds every tip, a picture, a title and two sentences, the first in view', () => {
    const { container } = render(<StartScreenTips />)
    const slides = container.querySelectorAll('[data-tip]')
    expect(slides).toHaveLength(START_TIPS.length)
    expect(dots()).toHaveLength(START_TIPS.length)
    const first = slides[0]?.getAttribute('data-tip') ?? ''
    expect(container.querySelectorAll('h2')[0]).toHaveTextContent(
      i18n.t(`editorStart.tips.${first}.title`),
    )
    expect(container.querySelector('img')).toHaveAttribute('src', `/tips/${first}.webp`)
    expect(shown()).toBe(0)
    // Only the tip in view is within reach; the others wait their turn, out of the focus' way.
    expect([...slides].map(slide => slide.hasAttribute('inert'))).toEqual(
      START_TIPS.map((_, index) => index !== 0),
    )
  })

  it('turns to the next tip every few seconds, by itself', () => {
    render(<StartScreenTips />)
    wait(TIP_MS - 100)
    expect(shown()).toBe(0)
    wait(100)
    expect(shown()).toBe(1)
    wait(TIP_MS)
    expect(shown()).toBe(2)
  })

  it('holds the tip while the pointer is on it, and turns again once it has left', () => {
    const { container } = render(<StartScreenTips />)
    fireEvent.pointerEnter(card(container))
    wait(TIP_MS * 3)
    expect(shown()).toBe(0)
    fireEvent.pointerLeave(card(container))
    wait(TIP_MS)
    expect(shown()).toBe(1)
  })

  it('holds the tip while the focus is in it', () => {
    render(<StartScreenTips />)
    act(() => dots()[0]?.focus())
    wait(TIP_MS * 3)
    expect(shown()).toBe(0)
    act(() => dots()[0]?.blur())
    wait(TIP_MS)
    expect(shown()).toBe(1)
  })

  it('slides the next tip in, and puts it at once for a reader who asked for less motion', () => {
    render(<StartScreenTips />)
    wait(TIP_MS)
    expect(slid).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'smooth' }))
    lessMotion = true
    wait(TIP_MS)
    expect(slid).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'instant' }))
  })

  it('goes to any tip by its dot, which names it, and on from there', () => {
    const { container } = render(<StartScreenTips />)
    const fifth = dots()[4]
    const tip = container.querySelectorAll('[data-tip]')[4]?.getAttribute('data-tip') ?? ''
    expect(fifth).toHaveAccessibleName(i18n.t(`editorStart.tips.${tip}.title`))
    act(() => fifth?.click())
    expect(shown()).toBe(4)
    // A jump far along the row, rather than a slide past every tip between.
    expect(slid).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'instant' }))
    act(() => dots()[4]?.blur())
    wait(TIP_MS)
    expect(shown()).toBe(5)
  })

  it('steps from tip to tip with the arrow keys, its dots one stop of the keyboard', () => {
    render(<StartScreenTips />)
    expect(dots().filter(dot => dot.tabIndex === 0)).toHaveLength(1)
    fireEvent.keyDown(dots()[0] ?? document.body, { key: 'ArrowRight' })
    expect(shown()).toBe(1)
    expect(dots()[1]).toHaveFocus()
    fireEvent.keyDown(dots()[1] ?? document.body, { key: 'ArrowLeft' })
    fireEvent.keyDown(dots()[0] ?? document.body, { key: 'ArrowLeft' })
    expect(shown()).toBe(START_TIPS.length - 1)
  })

  it('comes back to the first tip after the last', () => {
    render(<StartScreenTips />)
    for (let tip = 1; tip <= START_TIPS.length; tip++) wait(TIP_MS)
    expect(shown()).toBe(0)
  })
})

describe('the tip the page served', () => {
  it('is the first of its row, the one the editor’s screen begins with', () => {
    const page = document.createElement('div')
    page.innerHTML =
      '<div data-tips><article data-tip="quadView"></article><article data-tip="sculptTerrain"></article></div>'
    expect(servedTip(page)).toBe('quadView')
    expect(servedTip(document.createElement('div'))).toBeNull()
  })
})
