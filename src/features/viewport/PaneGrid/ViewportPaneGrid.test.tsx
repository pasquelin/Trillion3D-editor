// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_PANE_VIEWS } from '@/engine/paneView'
import { ViewportPaneGrid } from './ViewportPaneGrid'

/** One camera of the scene, so a pane has something to be locked onto. */
const CAMERAS = [{ id: 'cam-a', name: 'Camera A' }]

describe('the four views and their seams', () => {
  /**
   * The accessible name carries the word that is ON SCREEN, and the rank only tells the four
   * apart: a name that read "View 1" over a button reading "Top" is one a voice user cannot
   * reach by saying what they see (WCAG SC 2.5.3).
   */
  it('names each view by the word it shows, then by its rank', () => {
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Perspective — vue 1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'De dessus — vue 2' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'De face — vue 3' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'De gauche — vue 4' })).toBeInTheDocument()
  })

  it('lets a view be changed to any of the seven, and says which one it is', async () => {
    const onView = vi.fn()
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={onView} />)

    await userEvent.click(screen.getByRole('button', { name: /vue 2/ }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /De droite/ }))

    expect(onView).toHaveBeenCalledWith(1, 'right')
  })

  /** Two perspectives and two sides is a layout the user is entitled to ask for. */
  it('offers the free view to a quarter that already holds a side', async () => {
    const onView = vi.fn()
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={onView} />)

    await userEvent.click(screen.getByRole('button', { name: /vue 3/ }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Perspective/ }))

    expect(onView).toHaveBeenCalledWith(2, 'free')
  })

  it('ticks the view a quarter is on', async () => {
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: /vue 2/ }))

    expect(await screen.findByRole('menuitemradio', { name: /De dessus/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  /** A drag has to reach the canvas underneath; only the labels take the pointer. */
  it('lets the pointer through everywhere but its own buttons', () => {
    const { container } = render(
      <ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={vi.fn()} />,
    )

    expect(container.firstElementChild).toHaveClass('pointer-events-none')
    expect(screen.getByRole('button', { name: /vue 1/ })).toHaveClass('pointer-events-auto')
  })

  /** A bare word reads as a caption: the chevron is what says the label opens something. */
  it('shows that the label opens a menu', () => {
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={vi.fn()} />)

    expect(screen.getByRole('button', { name: /vue 1/ }).querySelector('svg')).not.toBeNull()
  })

  /**
   * A flex child stretches by default, and the label came out as a black column with one letter
   * per line — which is what a viewport four rectangles wide showed on screen.
   */
  it('keeps its label on one line rather than stretching it down the pane', () => {
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={vi.fn()} />)

    const button = screen.getByRole('button', { name: /vue 1/ })
    expect(button).toHaveClass('whitespace-nowrap')
    expect(button.parentElement).toHaveClass('items-start')
  })

  /** The space keeps its tool rail down the left edge: a label in that corner sits behind it. */
  it('keeps its labels out of the corner the toolbar occupies', () => {
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={vi.fn()} />)

    const cell = screen.getByRole('button', { name: /vue 1/ }).parentElement
    expect(cell).toHaveClass('justify-end')
  })

  /** The snap bar stands over the top two views: their names start under it, never over it. */
  it('starts the top two labels under the snap bar', () => {
    render(
      <ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={vi.fn()} under={30} />,
    )

    const cell = (pane: number) =>
      screen.getByRole('button', { name: new RegExp(`vue ${pane}`) }).parentElement
    expect(cell(1)?.style.paddingTop).toContain('30px')
    expect(cell(2)?.style.paddingTop).toContain('30px')
    expect(cell(3)?.style.paddingTop).toBe('')
    expect(cell(4)?.style.paddingTop).toBe('')
  })

  it('lets a quarter look through a camera of the scene', async () => {
    const onView = vi.fn()
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={onView} />)

    await userEvent.click(screen.getByRole('button', { name: /vue 2/ }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Camera A/ }))

    expect(onView).toHaveBeenCalledWith(1, { kind: 'camera', nodeId: 'cam-a' })
  })

  /** The first pane draws with the viewport's own camera: it can be lent none, so it offers none. */
  it('offers no camera to the first quarter', async () => {
    render(<ViewportPaneGrid views={DEFAULT_PANE_VIEWS} cameras={CAMERAS} onView={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: /vue 1/ }))

    expect(screen.queryByRole('menuitemradio', { name: /Camera A/ })).not.toBeInTheDocument()
  })

  it('falls back to the free view for a quarter nothing has set', () => {
    render(<ViewportPaneGrid views={[]} cameras={CAMERAS} onView={vi.fn()} />)

    expect(screen.getByRole('button', { name: /vue 1/ })).toHaveTextContent('Perspective')
  })
})
