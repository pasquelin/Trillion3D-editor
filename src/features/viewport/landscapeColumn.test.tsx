// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { onAction, registerActions } from '@/core/actions/registry'
import { TERRAIN_ACTIONS } from '@/features/landscape/actions'
import { litTool, useLandscapeStore } from '@/features/landscape/landscapeStore'
import { useEditorStore } from '@/stores/editor'
import { runViewportTool } from './runViewportTool'
import { ViewportLandscapeMenus } from './ViewportLandscapeMenus'

/** What `act` started has settled: it runs the action without waiting for it. */
const settled = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))

beforeAll(() => {
  registerActions(TERRAIN_ACTIONS)
})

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
