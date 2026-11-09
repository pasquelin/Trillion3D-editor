// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiBrush, mdiEraser, mdiShape } from '@mdi/js'
import { describe, expect, it } from 'vitest'
import { MenuButton } from '@/components/MenuButton'
import { MenuRow } from '@/components/MenuRow'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { HINT_RIGHT, TIP_BOTTOM } from '@/helpers/tooltip'

/**
 * One hover menu at a time in a bar: a tool column slid down by the pointer showed a menu for every
 * button it crossed, each waiting out its grace period. Through `MenuButton`, as the columns mount
 * it.
 */

/** Two rows, so the button opens a menu rather than acting: the first named `first`. */
const rowsOf = (first: string) => () => (
  <>
    <MenuRow label={first} tip={HINT_RIGHT(`${first}, the first row`)} onSelect={() => {}} />
    <MenuRow
      label={`${first} too`}
      tip={HINT_RIGHT(`${first}, the second row`)}
      onSelect={() => {}}
    />
  </>
)

/** A button whose menu opens on hover, named `label`, its rows `rows`. */
const menu = (label: string, icon: string, rows: () => React.ReactNode = rowsOf(label)) => (
  <MenuButton
    icon={icon}
    label={label}
    description={`Opens the ${label} menu`}
    tooltip={TIP_BOTTOM}
    rowCount={2}
    rows={rows}
    opensOnClick
  />
)

const button = (name: string): HTMLElement => screen.getByRole('button', { name })

const rowShown = (name: string): boolean => screen.queryByText(name) !== null

/** A bar of the window, named `label`, holding `children`. */
const bar = (label: string, children: React.ReactNode) => (
  <div role="toolbar" aria-label={label}>
    {children}
  </div>
)

/** The chord that opens a menu from the keyboard. */
const keyOpen = (name: string) =>
  fireEvent.keyDown(button(name), { key: 'ArrowDown', altKey: true })

describe('a hover menu', () => {
  it('puts away the one open before it in its bar at once, without waiting out its grace', async () => {
    render(
      bar(
        'Tools',
        <>
          {menu('Brush', mdiBrush)}
          {menu('Eraser', mdiEraser)}
        </>,
      ),
    )
    const user = userEvent.setup()

    await user.hover(button('Brush'))
    await user.hover(button('Eraser'))

    expect(rowShown('Brush too')).toBe(false)
    expect(rowShown('Eraser too')).toBe(true)
  })

  // Exclusive across the whole window, a menu opening in one panel put away one open in another.
  it('leaves the menus of another bar alone', () => {
    render(
      <>
        {bar(
          'Tools',
          <>
            {menu('Brush', mdiBrush)}
            {menu('Eraser', mdiEraser)}
          </>,
        )}
        {bar('Layers', menu('Shapes', mdiShape))}
      </>,
    )

    keyOpen('Brush')
    keyOpen('Shapes')
    const apart = { brush: rowShown('Brush too'), shapes: rowShown('Shapes too') }
    keyOpen('Eraser')

    expect(apart).toEqual({ brush: true, shapes: true })
    expect(rowShown('Brush too')).toBe(false)
    expect(rowShown('Shapes too')).toBe(true)
  })

  // Outside any bar, a menu opening in one panel put away one open in another of the window.
  it('lets menus outside any bar stay up together', () => {
    render(
      <>
        {menu('Brush', mdiBrush)}
        {menu('Eraser', mdiEraser)}
      </>,
    )

    keyOpen('Brush')
    keyOpen('Eraser')

    expect(rowShown('Brush too')).toBe(true)
    expect(rowShown('Eraser too')).toBe(true)
  })

  // On its way to the rows of a menu it opened, the pointer crosses the buttons beside it.
  it('keeps one opened by a click or the keyboard through a hover of another trigger', async () => {
    render(
      bar(
        'Tools',
        <>
          {menu('Brush', mdiBrush)}
          {menu('Eraser', mdiEraser)}
        </>,
      ),
    )
    const user = userEvent.setup()

    await user.click(button('Brush'))
    await user.hover(button('Eraser'))
    const clicked = { brush: rowShown('Brush too'), eraser: rowShown('Eraser too') }
    await user.unhover(button('Eraser'))
    keyOpen('Brush')
    await user.hover(button('Eraser'))
    const keyed = rowShown('Brush too')

    expect(clicked).toEqual({ brush: true, eraser: true })
    expect(keyed).toBe(true)
  })

  it('puts away one asked for when another is asked for in its bar, by a click or a key', async () => {
    render(
      bar(
        'Tools',
        <>
          {menu('Brush', mdiBrush)}
          {menu('Eraser', mdiEraser)}
          {menu('Shapes', mdiShape)}
        </>,
      ),
    )
    const user = userEvent.setup()

    await user.click(button('Brush'))
    keyOpen('Eraser')
    const keyed = { brush: rowShown('Brush too'), eraser: rowShown('Eraser too') }
    await user.click(button('Shapes'))

    expect(keyed).toEqual({ brush: false, eraser: true })
    expect(rowShown('Eraser too')).toBe(false)
    expect(rowShown('Shapes too')).toBe(true)
  })

  // A menu raised from a row of another sits inside it: opening it must not take its parent away.
  it('keeps up the menu it was opened from', async () => {
    render(
      bar(
        'Tools',
        <>
          {menu('Tools', mdiShape, () => menu('Brush', mdiBrush))}
          {menu('Eraser', mdiEraser)}
        </>,
      ),
    )
    const user = userEvent.setup()

    await user.hover(button('Tools'))
    await user.hover(button('Brush'))
    // The parent's menu is what holds the nested button: still there, it is still open.
    const nested = {
      parent: screen.queryByRole('button', { name: 'Brush' }),
      child: rowShown('Brush too'),
    }
    await user.hover(button('Eraser'))

    expect(nested.child).toBe(true)
    expect(nested.parent).not.toBeNull()
    // Another menu opening puts away both, the parent and the one raised from it.
    expect(screen.queryByRole('button', { name: 'Brush' })).toBeNull()
    expect(rowShown('Eraser too')).toBe(true)
  })
})
