// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { onAction, registerActions, runAction } from '@/core/actions/registry'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { useFrontDocument } from '@/features/shell/documents'
import { TERRAIN_ACTIONS } from '@/features/landscape/actions'
import { litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { emptyLevel } from '@/model/factory'
import type { TerrainEditLayer } from '@/model/world'
import { addWorldLayer } from '@/model/worldEdits'
import { reliefLayer, terrainEditLayer } from '@/shared/domain/world'
import { useEditorStore } from '@/stores/editor'
import { closeLevelDocuments, openLevel } from '@/stores/level'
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

/** A level of one terrain holding `edits`: what the Paint tools work on, or are greyed without. */
const terrainLevel = (edits: TerrainEditLayer[]) =>
  addWorldLayer(emptyLevel('Main'), reliefLayer({ assetId: 'h.exr' }, { id: 't1', edits }))

/** Every store a case changes, as the suite found it: no case leans on the one run before. */
const FOUND = {
  editor: useEditorStore.getState(),
  landscape: useLandscapeStore.getState(),
  sections: useToolSections.getState(),
  front: useFrontDocument.getState(),
}

// A scene's tab in front: the one that offers Landscape.
beforeEach(() => useFrontDocument.setState({ id: 'level' }))

afterEach(() => {
  useEditorStore.setState(FOUND.editor, true)
  useLandscapeStore.setState(FOUND.landscape, true)
  useToolSections.setState(FOUND.sections, true)
  useFrontDocument.setState(FOUND.front, true)
  // Closed, not put back: the store keeps the file's own copy aside, which a reset leaves behind.
  closeLevelDocuments()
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
    render(<ViewportToolbar quad />)

    expect(shows(/^Nouveau paysage/)).toBe(true)
    expect(shows(/^Lisser/)).toBe(false)
    expect(shows(/^Peindre le sol/)).toBe(false)
    // What every section keeps: Select, and the view.
    expect(shows(/^Sélectionner/)).toBe(true)
  })

  it('brings Sculpt forward when an agent arms Smooth', async () => {
    render(<ViewportToolbar quad />)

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
    render(<ViewportToolbar quad />)

    await act(() => runAction('editor.setMode', { mode: 'landscape', section: 'paint' }, 'ui'))
    await act(() => runAction('terrain.setBrush', { radius: 4 }, 'ui'))

    expect(shows(/^Peindre le sol/)).toBe(true)
    expect(shows(/^Lisser/)).toBe(false)
  })

  // Sculpt › Raise in hand, Select, then Landscape › Paint from the menu: the next drag paints,
  // never sculpts with a tool the column hides.
  it('arms the first tool of a section chosen that hides the tool in hand', async () => {
    openLevel('Scenes/Main.scene.json', terrainLevel([terrainEditLayer({ id: 'e1' })]))
    await runAction('terrain.setBrush', { tool: 'raise', active: true }, 'mcp')
    await runAction('editor.setMode', { mode: 'select' }, 'ui')
    render(<ViewportToolbar quad />)

    await act(() => runAction('editor.setMode', { mode: 'landscape', section: 'paint' }, 'ui'))

    expect(litTool(useLandscapeStore.getState())).toBe('paint')
    expect(sectionShown('landscape')(useToolSections.getState())).toBe('paint')
    const paint = screen.getByRole('button', { name: /^Peindre le masque/ })
    // Greyed through `aria-disabled` (`ToolButton`), so its tip still says why.
    expect(paint).not.toHaveAttribute('aria-disabled')
    expect(paint).toHaveAttribute('aria-pressed', 'true')
  })

  // No edit layer to write into: Paint mask is greyed, so Paint ground comes to hand.
  it('arms the first tool of the section the column does not grey', async () => {
    openLevel('Scenes/Main.scene.json', terrainLevel([]))
    await runAction('terrain.setBrush', { tool: 'raise', active: true }, 'mcp')
    render(<ViewportToolbar quad />)

    await act(() => runAction('editor.setMode', { mode: 'landscape', section: 'paint' }, 'ui'))

    expect(litTool(useLandscapeStore.getState())).toBe('paintGround')
    expect(screen.getByRole('button', { name: /^Peindre le masque/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.getByRole('button', { name: /^Peindre le sol/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  // No terrain: every Paint tool is greyed, and Raise does not stay in hand behind them.
  it('puts the tool in hand down when the column greys every tool of the section', async () => {
    await runAction('terrain.setBrush', { tool: 'raise', active: true }, 'mcp')
    render(<ViewportToolbar quad />)

    await act(() => runAction('editor.setMode', { mode: 'landscape', section: 'paint' }, 'ui'))

    expect(litTool(useLandscapeStore.getState())).toBeNull()
    expect(screen.getByRole('button', { name: /^Sélectionner/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  // A part of the agent's call: never a click of the person's in the Undo History or the log.
  it('arms the tool as asked by whoever chose the section', async () => {
    openLevel('Scenes/Main.scene.json', terrainLevel([terrainEditLayer({ id: 'e1' })]))
    await runAction('terrain.setBrush', { tool: 'raise', active: true }, 'mcp')
    const sources: string[] = []
    const stop = onAction(({ name, source }) => {
      if (name === 'terrain.setBrush') sources.push(source)
    })

    await runAction('editor.setMode', { mode: 'landscape', section: 'paint' }, 'mcp')
    await settled()
    stop()

    expect(litTool(useLandscapeStore.getState())).toBe('paint')
    expect(sources).toEqual(['mcp'])
  })

  // Raise in hand, its terrain's edit layer gone: Raise is greyed, Ramp writes into none.
  it('arms the section’s first tool the column lets work when it greys the one in hand', async () => {
    openLevel('Scenes/Main.scene.json', terrainLevel([]))
    await runAction('terrain.setBrush', { tool: 'raise', active: true }, 'mcp')

    await runAction('editor.setMode', { mode: 'landscape', section: 'sculpt' }, 'ui')
    await settled()

    expect(litTool(useLandscapeStore.getState())).toBe('ramp')
  })

  it('leaves in hand a tool the section holds, and Select in every section', async () => {
    openLevel('Scenes/Main.scene.json', terrainLevel([terrainEditLayer({ id: 'e1' })]))
    await runAction('terrain.setBrush', { tool: 'smooth', active: true }, 'mcp')
    await runAction('editor.setMode', { mode: 'landscape', section: 'sculpt' }, 'ui')
    expect(litTool(useLandscapeStore.getState())).toBe('smooth')

    await runAction('terrain.setBrush', { active: false }, 'ui')
    await runAction('editor.setMode', { mode: 'landscape', section: 'manage' }, 'ui')
    expect(litTool(useLandscapeStore.getState())).toBeNull()
  })

  it('keeps the section across a remount of the column', () => {
    const { unmount } = render(<ViewportToolbar quad />)
    act(() => useToolSections.setState({ shown: { landscape: 'paint' } }))
    unmount()

    render(<ViewportToolbar quad />)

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
