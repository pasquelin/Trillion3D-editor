import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { DEFAULT_PANE_VIEWS } from '@/engine/paneView'
import { createActor, emptyLevel } from '@/model/factory'
import { useEditorStore } from '@/stores/editor'
import { openLevel } from '@/stores/level'
import { VIEWPORT_ACTIONS } from './actions'
import { useEditedTab } from './frontDocument'

const camera = { ...createActor('camera'), id: 'cam' }

beforeAll(() => registerActions(VIEWPORT_ACTIONS))

beforeEach(() => {
  useEditorStore.setState({ quad: false, panes: DEFAULT_PANE_VIEWS, play: 'editing' })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [camera] })
})

describe('the quad layout, as an agent drives it', () => {
  it('splits the viewport and says what each view shows, in reading order', async () => {
    const result = await runAction('viewport.setLayout', { layout: 'quad' })

    expect(result).toEqual({
      ok: true,
      data: { layout: 'quad', panes: ['free', 'top', 'front', 'left'], drawn: 'quad' },
    })
  })

  // A game is played in one view; the layout comes back once it stops.
  it('reports one view drawn while a game runs, the layout kept', async () => {
    useEditorStore.setState({ play: 'playing' })

    const result = await runAction('viewport.setLayout', { layout: 'quad' })

    expect(result.ok && result.data).toMatchObject({ layout: 'quad', drawn: 'single' })
  })

  it('lets a quarter look through a camera of the level', async () => {
    await runAction('viewport.setPaneView', { pane: 1, view: { kind: 'camera', nodeId: 'cam' } })

    expect(useEditorStore.getState().panes).toEqual([
      'free',
      { kind: 'camera', nodeId: 'cam' },
      'front',
      'left',
    ])
  })

  // The four views split the scene's own canvas: a sequence's view, in a canvas of its own, is one.
  it('refuses four views while a sequence’s tab is the one edited, saying where they are', async () => {
    useEditedTab.setState({ id: 'levelSequence:Sequences/Intro.seq.json' })

    const result = await runAction('viewport.setLayout', { layout: 'quad' })

    expect(!result.ok && result.error).toMatch(/scene's tab forward/)
    expect(useEditorStore.getState().quad).toBe(false)
    useEditedTab.setState({ id: null })
  })

  /** ADS's rule: the first pane draws with the editor's own camera, and can be lent none. */
  it('refuses a camera to the first quarter, saying which ones can take it', async () => {
    const result = await runAction('viewport.setPaneView', {
      pane: 0,
      view: { kind: 'camera', nodeId: 'cam' },
    })

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toMatch(/pane 1, 2 or 3/)
    expect(useEditorStore.getState().panes).toEqual(DEFAULT_PANE_VIEWS)
  })

  it('refuses a camera the level does not hold', async () => {
    const result = await runAction('viewport.setPaneView', {
      pane: 2,
      view: { kind: 'camera', nodeId: 'nobody' },
    })

    expect(!result.ok && result.error).toMatch(/No camera actor/)
  })
})
