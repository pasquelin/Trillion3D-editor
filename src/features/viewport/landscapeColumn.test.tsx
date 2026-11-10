// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { onAction, registerActions, runAction } from '@/core/actions/registry'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { useFrontDocument } from '@/features/shell/documents'
import { TERRAIN_ACTIONS } from '@/features/landscape/actions'
import { litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { useEditorStore } from '@/stores/editor'
import { sectionShown, useToolSections } from '@/stores/toolSections'
import { runViewportTool } from './runViewportTool'
import { ViewportModeControl } from './snap/ViewportModeControl'
import { ViewportLandscapeMenus } from './ViewportLandscapeMenus'
import { ViewportToolbar } from './ViewportToolbar'

/** What `act` started has settled: it runs the action without waiting for it. */
const settled = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

beforeAll(() => {
  registerActions([...TERRAIN_ACTIONS, ...EDITOR_ACTIONS])
})

// A scene's tab in front: the one that offers Landscape.
beforeEach(() => useFrontDocument.setState({ id: 'level' }))

afterEach(() => {
  useEditorStore.setState({ mode: 'select' })
  useLandscapeStore.setState({ sculptMode: false, panelTool: null })
})

describe('a landscape tool of the column', () => {
  it('arms its brush through terrain.setBrush, and Select puts it down', async () => {
    useEditorStore.setState({ mode: 'landscape' })

    runViewportTool('smooth')
    await settled()
    expect(litTool(useLandscapeStore.getState())).toBe('smooth')

    runViewportTool('select')
    await settled()
    expect(litTool(useLandscapeStore.getState())).toBeNull()
  })
})

describe('the Add and Remove menus of the column', () => {
  it('opens the Add rows on a click, and a row runs its action', async () => {
    const ran: string[] = []
    const stop = onAction(event => ran.push(event.name))
    render(<ViewportLandscapeMenus />)

    fireEvent.click(screen.getByRole('button', { name: /^Ajouter/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Terrain/ }))
    await settled()
    stop()

    expect(ran).toContain('terrain.create')
    expect(screen.queryAllByRole('menu')).toHaveLength(0)
  })

  it('opens the Remove rows on a click', () => {
    render(<ViewportLandscapeMenus />)

    fireEvent.click(screen.getByRole('button', { name: /^Supprimer/ }))

    expect(screen.queryAllByRole('menuitem').length).toBeGreaterThan(0)
  })
})

describe('the Landscape column in sections', () => {
  beforeEach(() => {
    useEditorStore.setState({ mode: 'landscape' })
    useToolSections.setState({ shown: {} })
  })

  const shows = (name: RegExp) => screen.queryAllByRole('button', { name }).length > 0

  it('shows only the tools of the section shown, Manage at first', () => {
    render(<ViewportToolbar />)

    expect(shows(/^Nouveau paysage/)).toBe(true)
    expect(shows(/^Lisser/)).toBe(false)
    expect(shows(/^Peindre le sol/)).toBe(false)
    // What every section keeps: Select, and the view.
    expect(shows(/^Sélectionner/)).toBe(true)
  })

  it('brings Sculpt forward when an agent arms Smooth', async () => {
    render(<ViewportToolbar />)

    await act(() => runAction('terrain.setBrush', { tool: 'smooth', active: true }, 'mcp'))

    expect(shows(/^Lisser/)).toBe(true)
    expect(shows(/^Nouveau paysage/)).toBe(false)
    expect(useToolSections.getState().shown.landscape).toBe('sculpt')
  })

  // The section follows the tool where it is armed: an agent reads it right with no column drawn.
  it('shows Sculpt once an agent arms a sculpt tool, the column not on screen', async () => {
    await runAction('terrain.setBrush', { tool: 'erosion', active: true }, 'mcp')

    expect(sectionShown('landscape')(useToolSections.getState())).toBe('sculpt')
  })

  it('keeps the section chosen in the menu while the brush is sized', async () => {
    await runAction('terrain.setBrush', { tool: 'smooth', active: true }, 'mcp')
    render(<ViewportToolbar />)

    await act(() => runAction('editor.setMode', { mode: 'landscape', section: 'paint' }, 'ui'))
    await act(() => runAction('terrain.setBrush', { radius: 4 }, 'ui'))

    expect(shows(/^Peindre le sol/)).toBe(true)
    expect(shows(/^Lisser/)).toBe(false)
  })

  // Sculpt › Raise in hand, Select, then Landscape › Paint from the menu: the next drag paints,
  // never sculpts with a tool the column hides.
  it('arms the first tool of a section chosen that hides the tool in hand', async () => {
    await runAction('terrain.setBrush', { tool: 'raise', active: true }, 'mcp')
    await runAction('editor.setMode', { mode: 'select' }, 'ui')
    render(<ViewportToolbar />)

    await act(() => runAction('editor.setMode', { mode: 'landscape', section: 'paint' }, 'ui'))

    expect(litTool(useLandscapeStore.getState())).toBe('paint')
    expect(sectionShown('landscape')(useToolSections.getState())).toBe('paint')
    expect(screen.getByRole('button', { name: /^Peindre le masque/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('leaves in hand a tool the section holds, and Select in every section', async () => {
    await runAction('terrain.setBrush', { tool: 'smooth', active: true }, 'mcp')
    await runAction('editor.setMode', { mode: 'landscape', section: 'sculpt' }, 'ui')
    expect(litTool(useLandscapeStore.getState())).toBe('smooth')

    await runAction('terrain.setBrush', { active: false }, 'ui')
    await runAction('editor.setMode', { mode: 'landscape', section: 'manage' }, 'ui')
    expect(litTool(useLandscapeStore.getState())).toBeNull()
  })

  it('keeps the section across a remount of the column', () => {
    const { unmount } = render(<ViewportToolbar />)
    act(() => useToolSections.setState({ shown: { landscape: 'paint' } }))
    unmount()

    render(<ViewportToolbar />)

    expect(shows(/^Peindre le sol/)).toBe(true)
    expect(shows(/^Nouveau paysage/)).toBe(false)
  })
})

describe('the mode menu, one level', () => {
  beforeEach(() => {
    useEditorStore.setState({ mode: 'select' })
    useToolSections.setState({ shown: {} })
  })

  const open = () => {
    render(<ViewportModeControl />)
    fireEvent.click(screen.getByRole('button', { name: /Mode de l’éditeur/ }))
  }
  const row = (name: string) => screen.getByRole('menuitemradio', { name: new RegExp(`^${name}`) })

  it('names Landscape once, as a heading over its three sections, each explained', () => {
    open()

    const menu = screen.getByRole('menu')
    expect(screen.getAllByText('Paysage')).toHaveLength(1)
    expect(screen.queryByRole('menuitemradio', { name: /^Paysage/ })).toBeNull()
    expect(
      [...menu.querySelectorAll('[role="menuitemradio"]')].map(one => one.textContent),
    ).toEqual(['Mode sélection', 'Gérer', 'Sculpter', 'Peindre', 'Feuillage'])
    expect(row('Sculpter').getAttribute('data-tooltip-content')).toMatch(/relief/)
  })

  it('ticks the mode, and no section outside Landscape', () => {
    open()

    expect(row('Mode sélection')).toHaveAttribute('aria-checked', 'true')
    for (const name of ['Gérer', 'Sculpter', 'Peindre'])
      expect(row(name)).toHaveAttribute('aria-checked', 'false')
  })

  it('enters Landscape on the section chosen', async () => {
    open()

    fireEvent.click(row('Peindre'))
    await settled()

    expect(useEditorStore.getState().mode).toBe('landscape')
    expect(useToolSections.getState().shown.landscape).toBe('paint')
  })

  it('in Landscape, ticks the section shown and names mode and section as the value', () => {
    useEditorStore.setState({ mode: 'landscape' })
    useToolSections.setState({ shown: { landscape: 'sculpt' } })
    open()

    expect(row('Sculpter')).toHaveAttribute('aria-checked', 'true')
    expect(row('Mode sélection')).toHaveAttribute('aria-checked', 'false')
    // The value names the mode and the section (heard through the button's name).
    expect(screen.getByRole('button', { name: /Mode de l’éditeur/ })).toHaveAccessibleName(
      /Paysage · Sculpter/,
    )
  })
})
