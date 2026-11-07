// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { useEditorStore, type EditorMode } from '@/stores/editor'
import { snapBarWaits, type SnapBarFacts } from './snapBarWaits'
import { ViewportSnapBar } from './ViewportSnapBar'

const facts = (patch: Partial<SnapBarFacts> = {}): SnapBarFacts => ({
  playing: false,
  mode: 'select',
  gizmoMode: 'translate',
  flat: false,
  ...patch,
})

describe('what the snap bar’s controls wait on', () => {
  it('nothing, with Move in hand in perspective', () => {
    expect(snapBarWaits(facts())).toEqual({ bar: null, speed: null, surface: null, step: null })
  })

  it('a game running: everything but the transport waits on its end', () => {
    const stop = 'snapBar.needs.stopGame'
    expect(snapBarWaits(facts({ playing: true }))).toEqual({
      bar: stop,
      speed: stop,
      surface: stop,
      step: stop,
    })
  })

  // `engine/viewport.ts`: `surfaceSnap.on && gizmoMode === 'translate'`.
  it('the surface snap is Move’s alone', () => {
    for (const gizmoMode of ['select', 'rotate', 'scale'])
      expect(snapBarWaits(facts({ gizmoMode })).surface).toBe('snapBar.needs.moveTool')
  })

  // `gizmoTarget.ts`: no handle in Select; the steps are read by nothing else.
  it('the steps wait on a tool with handles', () => {
    expect(snapBarWaits(facts({ gizmoMode: 'select' })).step).toBe('snapBar.needs.handleTool')
    expect(snapBarWaits(facts({ gizmoMode: 'rotate' })).step).toBeNull()
  })

  // `brushHandles.ts`: a paste or a foliage selection stands on Move's handles even in Select.
  it.each<EditorMode>(['landscape', 'foliage'])(
    'keeps the steps in %s mode, whose own handles read them',
    mode => {
      expect(snapBarWaits(facts({ mode, gizmoMode: 'select' })).step).toBeNull()
    },
  )

  // `navigation.ts`: nothing flies once the world draws through the flat eye.
  it('the camera speed waits on a perspective view', () => {
    expect(snapBarWaits(facts({ flat: true })).speed).toBe('snapBar.needs.perspective')
  })
})

describe('the bar, drawn', () => {
  beforeAll(registerAllActions)
  beforeEach(() =>
    useEditorStore.setState({
      play: 'editing',
      mode: 'select',
      gizmoMode: 'translate',
      projection: 'perspective',
      quad: false,
      snapping: false,
    }),
  )

  const toggle = (kind: string) => {
    const found = document.querySelector(`[data-sc$="snapBar.${kind}.toggle"]`)
    if (!found) throw new Error(`No toggle ${kind}`)
    return found
  }
  const why = (control: Element) =>
    control.closest('[aria-disabled="true"]')?.getAttribute('data-tooltip-content')

  it('greys the snaps during a game, says why, and takes no press', () => {
    useEditorStore.setState({ play: 'playing' })
    render(<ViewportSnapBar overGame />)
    const grid = toggle('translate')
    expect(why(grid)).toBe('Arrêtez d’abord le jeu.')
    expect(grid.closest('[inert]')).not.toBeNull()
    expect(useEditorStore.getState().snapping).toBe(false)
  })

  it('keeps Stop alive during a game', () => {
    useEditorStore.setState({ play: 'playing' })
    render(<ViewportSnapBar overGame />)
    const stop = document.querySelector('button[aria-label^="Arrêter"]')
    expect(stop).not.toBeNull()
    expect(stop?.closest('[inert]')).toBeNull()
    expect(stop).not.toHaveAttribute('aria-disabled')
  })

  it('still arms a snap once its tool is in hand', async () => {
    render(<ViewportSnapBar />)
    fireEvent.click(toggle('translate'))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(useEditorStore.getState().snapping).toBe(true)
  })

  it('says Move first for the surface snap under Rotate', () => {
    useEditorStore.setState({ gizmoMode: 'rotate' })
    render(<ViewportSnapBar />)
    expect(why(toggle('surface'))).toBe('Choisissez d’abord l’outil Déplacer.')
    expect(toggle('translate').closest('[inert]')).toBeNull()
  })
})
