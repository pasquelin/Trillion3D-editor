import { arrangedRegistry, shownIn, ZONES } from '@pasquelin/panels'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { useEditorStore } from '@/stores/editor'
import { COMMANDS } from './commands'
import { useFrontDocument } from './documents'
import {
  DEFAULT_OPEN,
  followDocuments,
  followModes,
  panelsOffered,
  panelStateOf,
  panelsStore,
  revealPanel,
  type PanelId,
  type PanelState,
} from './panels'

/** What the shell's render does: declare the panels the mode and the tab offer, and only those. */
function declareMode(): void {
  const specs = panelsOffered(useEditorStore.getState().mode, panelStateOf())
  panelsStore.getState().declare(specs.map(({ id, zone, slot }) => ({ id, zone, slot, title: id })))
}

const offered = (state: PanelState) => panelsOffered('select', state).map(spec => spec.id)
const placeOf = (state: PanelState, id: string) =>
  panelsOffered('select', state).find(spec => spec.id === id)?.zone

const railOffers = () => arrangedRegistry(panelsStore.getState()).map(spec => spec.id)
const leftShows = () => shownIn(panelsStore.getState(), 'left').primary
const mode = () => useEditorStore.getState().mode
const isShown = (id: PanelId) =>
  ZONES.some(zone => Object.values(shownIn(panelsStore.getState(), zone)).includes(id))

let stops: (() => void)[] = []

beforeAll(() => registerActions(EDITOR_ACTIONS))

beforeEach(() => {
  useEditorStore.setState({ mode: 'select' })
  useFrontDocument.setState({ id: 'level' })
  panelsStore.setState({ views: {}, view: 'default' })
  panelsStore.getState().reset()
  declareMode()
  panelsStore.getState().settle(DEFAULT_OPEN)
  stops = [
    useEditorStore.subscribe((state, previous) => {
      if (state.mode !== previous.mode) declareMode()
    }),
    followModes(),
    followDocuments(),
    useFrontDocument.subscribe(declareMode),
  ]
})

afterEach(() => {
  for (const stop of stops) stop()
})

describe('mode panels', () => {
  it('offers Landscape on the rail in Landscape mode only', async () => {
    expect(railOffers()).not.toContain('landscape')

    await runAction('editor.setMode', { mode: 'landscape' })
    expect(railOffers()).toContain('landscape')

    await runAction('editor.setMode', { mode: 'select' })
    expect(railOffers()).not.toContain('landscape')
  })

  it('swaps the left half with the mode: Landscape in, then Place Actors back', async () => {
    expect(leftShows()).toBe('place')

    await runAction('editor.setMode', { mode: 'landscape' })
    expect(leftShows()).toBe('landscape')

    await runAction('editor.setMode', { mode: 'select' })
    expect(leftShows()).toBe('place')
  })

  it('goes back to Select mode when another panel takes the mode panel’s half', async () => {
    await runAction('editor.setMode', { mode: 'landscape' })

    panelsStore.getState().show('place')

    await vi.waitFor(() => expect(mode()).toBe('select'))
    expect(railOffers()).not.toContain('landscape')
  })

  it('goes back to Select mode when the mode panel is closed', async () => {
    await runAction('editor.setMode', { mode: 'landscape' })

    panelsStore.getState().toggle('landscape')

    await vi.waitFor(() => expect(mode()).toBe('select'))
  })

  it('enters the mode when its panel is asked for from elsewhere', async () => {
    revealPanel('landscape')

    await vi.waitFor(() => expect(mode()).toBe('landscape'))
    expect(leftShows()).toBe('landscape')
  })
})

describe('the right column', () => {
  /** At the chassis' own 260, a folded vector of Details left each axis under 30 px. */
  it('opens at the width ADS gives a column whose leader needs room', () => {
    const leader = panelsOffered('select', panelStateOf()).find(
      spec => spec.zone === 'right' && spec.slot === 'primary',
    )
    expect(leader?.opens).toBe(460)
  })
})

describe('the panels a tab in front uses', () => {
  const level: PanelState = { documentKind: 'level', materialType: null }
  const script: PanelState = { documentKind: 'code', materialType: null }
  const material: PanelState = { documentKind: 'material', materialType: 'material' }
  const instance: PanelState = { documentKind: 'material', materialType: 'instance' }

  it('keeps the files on the left of the band and what the editor says on its right', () => {
    expect([placeOf(level, 'content'), placeOf(level, 'library')]).toEqual([
      'bottomLeft',
      'bottomLeft',
    ])
    expect([placeOf(level, 'log'), placeOf(level, 'problems'), placeOf(level, 'history')]).toEqual([
      'bottomRight',
      'bottomRight',
      'bottomRight',
    ])
  })

  it('keeps the level’s own panels for the level, and takes them off a script', () => {
    expect(offered(level)).toEqual(expect.arrayContaining(['place', 'outliner', 'quality']))
    expect(offered(script)).not.toContain('place')
    expect(offered(script)).not.toContain('outliner')
    expect(offered(script)).toEqual(expect.arrayContaining(['content', 'log']))
    // An interface's tree is the Outliner's: it stays, the level's tools go.
    const gui: PanelState = { documentKind: 'gui', materialType: null }
    expect(offered(gui)).toContain('outliner')
    expect(offered(gui)).not.toContain('place')
  })

  it('gives a material its preview over Details, its palette and its statistics', () => {
    expect(offered(material)).toEqual(expect.arrayContaining(['preview', 'palette', 'stats']))
    expect(offered(material)).not.toContain('place')
    expect(placeOf(material, 'details')).toBe('left')
    expect(placeOf(level, 'details')).toBe('right')
    // An instance's centre is its preview: no second one, and no graph to hold nodes.
    expect(offered(instance)).not.toContain('preview')
    expect(offered(instance)).not.toContain('palette')
    expect(placeOf(instance, 'details')).toBe('left')
  })

  it('opens the material editor’s halves the first time a material comes to the front', () => {
    useFrontDocument.setState({ id: 'material:Materials/Rock.mtlx' })
    const state = panelsStore.getState()
    expect(shownIn(state, 'left')).toEqual({ primary: 'preview', secondary: 'details' })
    expect(shownIn(state, 'right').primary).toBe('palette')
    expect(shownIn(state, 'bottomRight').primary).toBe('stats')

    useFrontDocument.setState({ id: 'level' })
    expect(leftShows()).toBe('place')
    expect(shownIn(panelsStore.getState(), 'right').primary).toBe('outliner')
  })

  // An agent's `files.open`, then `editor.showPanel`, before the shell has rendered the tab.
  it('shows a panel asked for before the tab that offers it is declared', async () => {
    useFrontDocument.setState({ id: 'code:Scripts/Game.ts' })
    const stopDeclaring = stops.pop()
    stopDeclaring?.()
    useFrontDocument.setState({ id: 'level' })

    const shown = revealPanel('quality')
    declareMode()
    await shown

    expect(isShown('quality')).toBe(true)
  })

  it('refuses an agent a panel the tab in front does not offer', () => {
    expect(() => revealPanel('palette')).toThrow(/material/)
  })

  // Details of a script would read out the scene's selected actor, which says nothing of it.
  it.each<PanelState['documentKind']>(['code', 'image', 'audio', 'inputMap', 'animationGraph'])(
    'offers no Details on a %s tab',
    documentKind => {
      expect(offered({ documentKind, materialType: null })).not.toContain('details')
    },
  )

  it.each<PanelState>([
    level,
    material,
    instance,
    { documentKind: null, materialType: null },
    { documentKind: 'levelSequence', materialType: null },
    { documentKind: 'gui', materialType: null },
    { documentKind: 'character', materialType: null },
    { documentKind: 'particleSystem', materialType: null },
    { documentKind: 'dataTable', materialType: null },
    { documentKind: 'skybox', materialType: null },
  ])('offers Details where it has something to show: $documentKind', state => {
    expect(offered(state)).toContain('details')
  })

  it('names every tab that brings Details, when an agent asks for it over a script', () => {
    useFrontDocument.setState({ id: 'code:Scripts/Game.ts' })

    const refused = (): unknown => revealPanel('details')

    expect(refused).toThrow(/interface/)
    expect(refused).toThrow(/character/)
    expect(refused).toThrow(/particle system/)
    expect(refused).toThrow(/material instance/)
  })

  it.each<[string, string]>([
    ['code', 'code:Scripts/Game.ts'],
    ['image', 'image:Images/a.png'],
    ['audio', 'audio:Audio/a.wav'],
    ['control map', 'inputMap:Controls/a.input.json'],
    ['animation graph', 'animationGraph:Animations/a.anim.json'],
  ])('gives a %s file the centre: both columns closed, Génération on the rail', (_kind, id) => {
    useFrontDocument.setState({ id })

    const state = panelsStore.getState()
    expect(shownIn(state, 'left')).toEqual({})
    expect(shownIn(state, 'right')).toEqual({})
    expect(shownIn(state, 'bottomLeft').primary).toBe('content')
    expect(railOffers()).toContain('generator')
    expect(isShown('generator')).toBe(false)
  })

  it('opens Génération on a click, and only on that tab’s arrangement', () => {
    useFrontDocument.setState({ id: 'code:Scripts/Game.ts' })

    panelsStore.getState().show('generator')
    expect(leftShows()).toBe('generator')

    useFrontDocument.setState({ id: 'image:Images/a.png' })
    expect(isShown('generator')).toBe(false)

    useFrontDocument.setState({ id: 'code:Scripts/Game.ts' })
    expect(leftShows()).toBe('generator')
  })

  it('keeps an interface’s tree and properties, and a character’s Details, the left closed', () => {
    useFrontDocument.setState({ id: 'gui:GUI/HUD.ui.json' })
    expect(shownIn(panelsStore.getState(), 'right')).toEqual({
      primary: 'outliner',
      secondary: 'details',
    })
    expect(shownIn(panelsStore.getState(), 'left')).toEqual({})

    useFrontDocument.setState({ id: 'character:Models/Hero/native/full/manifest.json' })
    expect(shownIn(panelsStore.getState(), 'right').primary).toBeUndefined()
    expect(shownIn(panelsStore.getState(), 'right').secondary).toBe('details')
    expect(shownIn(panelsStore.getState(), 'left')).toEqual({})
  })

  it('gives each arrangement back as it was left, the level’s unchanged', () => {
    useFrontDocument.setState({ id: 'gui:GUI/HUD.ui.json' })
    panelsStore.getState().toggle('outliner')
    expect(shownIn(panelsStore.getState(), 'right').primary).toBeUndefined()

    useFrontDocument.setState({ id: 'code:Scripts/Game.ts' })
    useFrontDocument.setState({ id: 'material:Materials/Rock.mtlx' })
    expect(leftShows()).toBe('preview')

    useFrontDocument.setState({ id: 'level' })
    expect(leftShows()).toBe('place')
    expect(shownIn(panelsStore.getState(), 'right')).toEqual({
      primary: 'outliner',
      secondary: 'details',
    })

    useFrontDocument.setState({ id: 'gui:GUI/HUD.ui.json' })
    expect(shownIn(panelsStore.getState(), 'right').primary).toBeUndefined()
    expect(shownIn(panelsStore.getState(), 'right').secondary).toBe('details')
  })

  // A sequence is worked under the level's viewport: it stays in the level's arrangement.
  it('keeps a sequence in the level’s arrangement', () => {
    useFrontDocument.setState({ id: 'levelSequence:Sequences/Intro.otio' })

    expect(panelsStore.getState().view).toBe('default')
    expect(leftShows()).toBe('place')
  })

  it('lays a file’s own arrangement again on a Reset Layout', () => {
    useFrontDocument.setState({ id: 'gui:GUI/HUD.ui.json' })
    panelsStore.getState().toggle('outliner')
    panelsStore.getState().show('generator')

    COMMANDS.resetLayout()

    const state = panelsStore.getState()
    expect(shownIn(state, 'left')).toEqual({})
    expect(shownIn(state, 'right')).toEqual({ primary: 'outliner', secondary: 'details' })
  })

  it('keeps the mode while a script is in front, and its panel when the level comes back', async () => {
    await runAction('editor.setMode', { mode: 'landscape' })
    useFrontDocument.setState({ id: 'code:Scripts/Game.ts' })
    expect(railOffers()).not.toContain('landscape')
    expect(mode()).toBe('landscape')

    useFrontDocument.setState({ id: 'level' })
    expect(leftShows()).toBe('landscape')
  })
})
