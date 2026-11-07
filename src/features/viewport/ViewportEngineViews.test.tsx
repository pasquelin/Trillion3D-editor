// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EngineViewsMenu, type ViewGroup } from './ViewportEngineViews'

const view = (mode: string, group: string) => ({ mode, group, available: true, reason: '' })

const GROUPS: ViewGroup[] = [
  { group: 'render', views: [view('beauty', 'render')] },
  { group: 'geometry', views: [view('xray', 'geometry'), view('triangles', 'geometry')] },
  { group: 'lighting', views: [view('shadows', 'lighting'), view('lighting', 'lighting')] },
]

const show = () =>
  render(
    <div role="menu">
      <EngineViewsMenu groups={GROUPS} current="beauty" setting={() => undefined} close={vi.fn()} />
    </div>,
  )

/** Past the delay a family waits before its rows open. */
const rest = () => act(() => vi.advanceTimersByTime(150))

const submenus = () =>
  screen.queryAllByRole('menu').filter(menu => menu.parentElement === document.body)

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
})

describe('the engine views menu', () => {
  /** Each family once held its own hover flyout, whose grace kept every one crossed open. */
  it('keeps one submenu open: the family the pointer rests on', () => {
    show()

    fireEvent.pointerEnter(screen.getByRole('menuitem', { name: /^Géométrie/ }))
    rest()
    fireEvent.pointerEnter(screen.getByRole('menuitem', { name: /^Éclairage/ }))
    rest()

    expect(submenus()).toHaveLength(1)
    expect(screen.queryAllByRole('menuitemradio', { name: /^Ombres/ })).toHaveLength(1)
    expect(screen.queryAllByRole('menuitemradio', { name: /^Rayons X/ })).toHaveLength(0)
  })

  it('opens nothing while the pointer only sweeps past', () => {
    show()

    fireEvent.pointerEnter(screen.getByRole('menuitem', { name: /^Géométrie/ }))
    fireEvent.pointerEnter(screen.getByRole('menuitem', { name: /^Éclairage/ }))

    expect(submenus()).toHaveLength(0)
  })

  it('closes the open family when the pointer rests on a view of the main menu', () => {
    show()

    fireEvent.pointerEnter(screen.getByRole('menuitem', { name: /^Géométrie/ }))
    rest()
    fireEvent.pointerEnter(screen.getByRole('menuitemradio', { name: /^Éclairé/ }))
    rest()

    expect(submenus()).toHaveLength(0)
  })

  it('opens a family with ArrowRight and goes back to it with ArrowLeft', () => {
    show()
    const family = screen.getByRole('menuitem', { name: /^Géométrie/ })
    const press = (target: Element, key: string) => fireEvent.keyDown(target, { key })

    act(() => family.focus())
    press(family, 'ArrowRight')
    const [submenu] = submenus()
    expect(submenu?.contains(document.activeElement)).toBe(true)

    press(document.activeElement ?? family, 'ArrowLeft')
    expect(submenus()).toHaveLength(0)
    expect(document.activeElement).toBe(family)
  })
})

describe('a view that waits on a setting', () => {
  const hair = { mode: 'hair-light-bounds', group: 'hair', available: true }

  it('is greyed, its tooltip saying what to turn on', () => {
    render(
      <div role="menu">
        <EngineViewsMenu
          groups={[{ group: 'hair', views: [hair] }]}
          current="beauty"
          setting={() => false}
          close={vi.fn()}
        />
      </div>,
    )
    const row = screen.getByRole('menuitemradio')
    expect(row).toHaveAttribute('aria-disabled', 'true')
    expect(row).toHaveAttribute(
      'data-tooltip-content',
      'Activez d’abord les mèches (Paramètres › Rendu › Effets).',
    )
  })
})
