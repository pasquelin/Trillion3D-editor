import { arrangedRegistry, memoryStorage, readLayout, shownIn, ZONES } from '@pasquelin/panels'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { EDITOR_MODES, useEditorStore } from '@/stores/editor'
import type { Project } from '@/model/project'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { COMMANDS } from './commands'
import { DOCUMENT_KINDS, documentId, useFrontDocument } from './documents'
import { useEditorStart } from './editorStart'
import {
  DEFAULT_OPEN,
  followDocuments,
  followModes,
  followSequenceEditor,
  panelHeldHintKey,
  panelRefusal,
  panelsOffered,
  panelStateOf,
  panelsStore,
  revealPanel,
  withCurrentViews,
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
  // A project settled with nothing on its way: a tab-less centre is the start screen.
  // `as`: only whether a project is open is read here, not what it holds.
  useProjectStore.setState({ known: true, opening: false, project: { name: 'Test' } as Project })
  useEditorStart.setState({ waiting: null })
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

// A material's column was 380 px on its preview and shrank to the chassis' own on Génération.
describe('the width a zone opens at', () => {
  /** The view the shell brings forward for a tab of this kind, or for none. */
  const viewOf = (kind: PanelState['documentKind']): string => {
    useFrontDocument.setState({ id: kind ? documentId(kind, 'Files/a') : null })
    return panelsStore.getState().view
  }
  const materialTypes: PanelState['materialType'][] = [null, 'material', 'instance', 'function']

  it('is one per zone in each view, whatever panel leads it', () => {
    const widths = new Map<string, Set<number | undefined>>()
    for (const documentKind of [null, ...DOCUMENT_KINDS]) {
      const view = viewOf(documentKind)
      for (const materialType of materialTypes)
        for (const mode of EDITOR_MODES)
          for (const spec of panelsOffered(mode, { documentKind, materialType })) {
            if (spec.slot !== 'primary') continue
            const key = `${view} ${spec.zone}`
            widths.set(key, (widths.get(key) ?? new Set()).add(spec.opens))
          }
    }
    // The zone named beside its count, so a failure says which one.
    for (const [zone, opens] of widths) expect([zone, [...opens]]).toEqual([zone, [[...opens][0]]])
  })
})

// The start screen's centre is the template library: the band's own beside it is the same twice.
describe('the start screen', () => {
  it('offers no Library in the band, which a tab in front brings back', () => {
    expect(offered({ documentKind: null, materialType: null })).not.toContain('library')
    // Nor any panel of a document: there is none, and each would only say so.
    expect(offered({ documentKind: null, materialType: null })).toEqual([
      'generator',
      'content',
      'log',
      'problems',
      'history',
    ])
    expect(offered({ documentKind: 'level', materialType: null })).toContain('library')
    expect(offered({ documentKind: 'code', materialType: null })).toContain('library')
  })

  it('stands in a view of its own without the band’s Library, the level’s kept as it was', () => {
    panelsStore.getState().show('library')

    useFrontDocument.setState({ id: null })
    expect(panelsStore.getState().view).toBe('startScreen')
    expect(isShown('library')).toBe(false)
    expect(shownIn(panelsStore.getState(), 'bottomLeft').primary).toBe('content')
    // The columns round it would only say there is no scene: the library has their width.
    expect(isShown('place') || isShown('outliner') || isShown('details')).toBe(false)
    // What a reload during the start screen reads back for the level.
    expect(panelsStore.getState().views.default?.bottomLeft?.primary).toBe('library')

    useFrontDocument.setState({ id: 'level' })
    expect(panelsStore.getState().view).toBe('default')
    expect(isShown('library')).toBe(true)
    expect(isShown('outliner')).toBe(true)
  })

  it('is entered once the closed scene is let go, its tab gone first', () => {
    useLevelStore.setState({ path: 'Scenes/Main.scene.json' })
    useFrontDocument.setState({ id: null })
    expect(panelsStore.getState().view).toBe('default')

    useLevelStore.setState({ path: null })
    expect(panelsStore.getState().view).toBe('startScreen')
  })

  it('is not entered while a scene is on its way, as during a reload', () => {
    panelsStore.getState().show('library')
    useProjectStore.setState({ opening: true })
    useFrontDocument.setState({ id: null })
    expect(panelsStore.getState().view).toBe('default')
    expect(isShown('library')).toBe(true)

    // The opening settles with no scene to show: then the centre is the start screen.
    useProjectStore.setState({ opening: false })
    expect(panelsStore.getState().view).toBe('startScreen')
  })
})

// Loading, or loaded with no project: nothing to show in any panel, the centre the start page.
describe('the editor held', () => {
  it('closes every panel while it loads, and gives the project its own back as they were', () => {
    panelsStore.getState().show('library')
    useEditorStart.setState({
      waiting: { on: 'project', step: null, completed: null, total: null },
    })
    expect(panelsStore.getState().view).toBe('held')
    for (const zone of ZONES)
      expect(Object.values(shownIn(panelsStore.getState(), zone)).filter(Boolean)).toEqual([])
    // The project's arrangement, untouched under it.
    expect(panelsStore.getState().views.default?.bottomLeft?.primary).toBe('library')

    useEditorStart.setState({ waiting: null })
    expect(panelsStore.getState().view).toBe('default')
    expect(isShown('library')).toBe(true)
    expect(isShown('outliner')).toBe(true)
  })

  it('keeps every panel closed with no project, the rail as while it loads', () => {
    useEditorStart.setState({
      waiting: { on: 'engine', step: null, completed: null, total: null },
    })
    const loading = offered(panelStateOf())
    useProjectStore.setState({ project: null })
    useEditorStart.setState({ waiting: null })
    expect(panelsStore.getState().view).toBe('noProject')
    expect(offered(panelStateOf())).toEqual(loading)
    for (const zone of ZONES)
      expect(Object.values(shownIn(panelsStore.getState(), zone)).filter(Boolean)).toEqual([])
  })

  it('refuses every panel with no project but what the editor says, saying what to do first', async () => {
    useProjectStore.setState({ project: null })
    expect(panelRefusal('content')).toMatch(/project\.create or project\.open/)
    expect(() => revealPanel('content')).toThrow(/no project is open/)
    expect(isShown('content')).toBe(false)
    // Why the last project did not reopen is said in the Output Log: it stays within reach.
    expect(panelRefusal('log')).toBeNull()
    expect(panelRefusal('problems')).toBeNull()
    declareMode()
    await revealPanel('log')
    expect(isShown('log')).toBe(true)
    expect(panelHeldHintKey('log', 'noProject')).toBeNull()
    expect(panelHeldHintKey('content', 'noProject')).toBe('editorStart.heldNoProject')
  })

  it('refuses every panel while it loads, and shows none it opened with no project', () => {
    useProjectStore.setState({ project: null })
    declareMode()
    panelsStore.getState().show('log')
    useEditorStart.setState({
      waiting: { on: 'engine', step: null, completed: null, total: null },
    })
    expect(panelRefusal('log')).toMatch(/loading/)
    expect(panelHeldHintKey('log', 'starting')).toBe('editorStart.heldStarting')
    expect(isShown('log')).toBe(false)
  })

  // An agent's step that also shows a panel (`history.jump`) is done: the loading is no failure.
  it('shows no panel asked for while it loads, a project open, and says no failure', async () => {
    useEditorStart.setState({
      waiting: { on: 'scene', step: null, completed: null, total: null },
    })
    await expect(revealPanel('history')).resolves.toBeUndefined()
    expect(isShown('history')).toBe(false)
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

  it('offers the game mode with the scene, in the right column, never with a model or a script', () => {
    expect(offered(level)).toContain('gameMode')
    expect(placeOf(level, 'gameMode')).toBe('right')
    const sequence: PanelState = { documentKind: 'levelSequence', materialType: null }
    expect(offered(sequence)).toContain('gameMode')
    const model: PanelState = { documentKind: 'model', materialType: null }
    expect(offered(model)).not.toContain('gameMode')
    expect(offered(script)).not.toContain('gameMode')
    // An avatar is worked as a model is: the scene editor's Outliner and Details, no game mode.
    const avatar: PanelState = { documentKind: 'avatar', materialType: null }
    expect(offered(avatar)).toEqual(expect.arrayContaining(['outliner', 'details', 'place']))
    expect(offered(avatar)).not.toContain('gameMode')
    useFrontDocument.setState({ id: 'code:Scripts/Game.ts' })
    expect(() => revealPanel('gameMode')).toThrow(/the level/)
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
    { documentKind: 'levelSequence', materialType: null },
    { documentKind: 'gui', materialType: null },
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
    expect(refused).toThrow(/model open as a scene/)
    expect(refused).toThrow(/particle system/)
    expect(refused).toThrow(/material instance/)
  })

  it.each<[string, string]>([
    ['code', 'code:Scripts/Game.ts'],
    ['film', 'image:Videos/a.mp4'],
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

  it('gives a picture its stack over Details on the right, the left closed', () => {
    useFrontDocument.setState({ id: 'image:Images/a.png' })

    const state = panelsStore.getState()
    expect(shownIn(state, 'left')).toEqual({})
    expect(shownIn(state, 'right')).toEqual({ primary: 'layers', secondary: 'details' })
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

  it('keeps an interface’s tree and properties, the left closed', () => {
    useFrontDocument.setState({ id: 'gui:GUI/HUD.ui.json' })
    expect(shownIn(panelsStore.getState(), 'right')).toEqual({
      primary: 'outliner',
      secondary: 'details',
    })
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

  // A sequence's tab is a view of the scene: it stays in the level's arrangement.
  it('keeps a sequence in the level’s arrangement', () => {
    useFrontDocument.setState({ id: 'levelSequence:Sequences/Intro.seq.json' })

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

describe('the Sequence editor', () => {
  const level: PanelState = { documentKind: 'level', materialType: null }
  const seen: PanelState = { ...level, sequence: true }
  const bandShows = () => shownIn(panelsStore.getState(), 'bottomLeft').primary
  /** The shell's render with a sequence's tab on screen or not, beside the level's in front. */
  const declareSeen = (sequence: boolean) => {
    const specs = panelsOffered('select', { ...panelStateOf(), sequence })
    panelsStore
      .getState()
      .declare(specs.map(({ id, zone, slot }) => ({ id, zone, slot, title: id })))
  }

  beforeEach(() => {
    stops.push(followSequenceEditor())
  })

  it('is offered in the band beside the files while a sequence’s tab is on screen alone', () => {
    expect(placeOf(seen, 'sequenceEditor')).toBe('bottomLeft')
    expect(offered(level)).not.toContain('sequenceEditor')
    // On screen beside a tab of another kind in front, as split beside a material.
    expect(
      offered({ documentKind: 'material', materialType: 'material', sequence: true }),
    ).toContain('sequenceEditor')
  })

  it('comes up as a sequence’s tab comes on screen, the files back once it goes', () => {
    expect(bandShows()).toBe('content')

    declareSeen(true)
    expect(bandShows()).toBe('sequenceEditor')

    declareSeen(false)
    expect(bandShows()).toBe('content')

    declareSeen(true)
    expect(bandShows()).toBe('sequenceEditor')
  })

  it('refuses an agent while no sequence’s tab is on screen, saying how one comes', () => {
    expect(() => revealPanel('sequenceEditor')).toThrow(/Level Sequence's tab on screen/)
  })
})

describe('a panel of a module the project switched off', () => {
  const ragdollAsset: PanelState = { documentKind: 'ragdollAsset', materialType: null }

  it('is not offered, and comes back with the module', () => {
    expect(offered(ragdollAsset)).toContain('details')
    expect(offered({ ...ragdollAsset, modules: { physics: false } })).not.toContain('details')
    expect(offered({ ...ragdollAsset, modules: { sky: false } })).toContain('details')
  })

  it('is refused an agent, saying the module is off and where it comes back', () => {
    const off = { ...ragdollAsset, modules: { physics: false } }

    expect(panelRefusal('details', off)).toMatch(/physics module is switched off.*Edit › Modules/)
    expect(panelRefusal('details', ragdollAsset)).toBeNull()
  })
})

describe('the panel of a sky’s tab, while the project switches the sky off', () => {
  const skybox: PanelState = { documentKind: 'skybox', materialType: null }

  it('is not offered, and comes back with the sky', () => {
    expect(offered(skybox)).toContain('details')
    expect(offered({ ...skybox, modules: { sky: false } })).not.toContain('details')
    expect(panelRefusal('details', { ...skybox, modules: { sky: false } })).toMatch(
      /sky module is switched off/,
    )
  })
})

describe('the panel of a particle system’s tab, while the particles are switched off', () => {
  const system: PanelState = { documentKind: 'particleSystem', materialType: null }

  it('is not offered, and comes back with the particles', () => {
    expect(offered(system)).toContain('details')
    expect(offered({ ...system, modules: { particles: false } })).not.toContain('details')
  })
})

describe('the Landscape panel, while the project switches the terrain off', () => {
  const scene: PanelState = { documentKind: 'level', materialType: null }
  const inLandscape = (state: PanelState) => panelsOffered('landscape', state).map(spec => spec.id)

  it('is not offered, and comes back with the terrain', () => {
    expect(inLandscape(scene)).toContain('landscape')
    expect(inLandscape({ ...scene, modules: { terrain: false } })).not.toContain('landscape')
    expect(panelRefusal('landscape', { ...scene, modules: { terrain: false } })).toMatch(
      /terrain module is switched off/,
    )
  })
})

describe('the Sequence editor and the Motions panel, while the animation is switched off', () => {
  const sequence: PanelState = { documentKind: 'levelSequence', materialType: null, sequence: true }
  const model: PanelState = { documentKind: 'model', materialType: null }
  const still = { animation: false }
  const inAnimation = (state: PanelState) => panelsOffered('animation', state).map(spec => spec.id)

  it('offers neither, and both come back with the animation', () => {
    expect(offered(sequence)).toContain('sequenceEditor')
    expect(offered({ ...sequence, modules: still })).not.toContain('sequenceEditor')
    expect(inAnimation(model)).toContain('motions')
    expect(inAnimation({ ...model, modules: still })).not.toContain('motions')
    expect(panelRefusal('sequenceEditor', { ...sequence, modules: still })).toMatch(
      /animation module is switched off/,
    )
  })
})

describe('a layout saved before the ragdoll asset took its name', () => {
  const lengths = { sizes: {}, splits: {} }
  const saved = (views: Record<string, unknown>, placements?: Record<string, unknown>) => {
    const storage = memoryStorage()
    storage.write('layout', JSON.stringify({ version: 2, views, lengths, placements }))
    return withCurrentViews(storage)
  }
  const kept = { right: { primary: 'outliner' } }

  it("finds that tab's arrangement under its name now, the old entry gone", () => {
    const views = readLayout(saved({ physicsAsset: kept }), 'layout')?.views
    expect(views).toEqual({ ragdollAsset: kept })
  })

  it('keeps the arrangement saved under the new name where both were', () => {
    const both = saved({ physicsAsset: { right: {} }, ragdollAsset: kept, material: kept })
    expect(readLayout(both, 'layout')?.views).toEqual({ ragdollAsset: kept, material: kept })
  })

  it('finds where that tab moved its panels under its name now', () => {
    const moved = { byId: {}, order: ['outliner'] }
    const layout = readLayout(saved({}, { physicsAsset: moved }), 'layout')
    expect(layout?.placements).toEqual({ ragdollAsset: moved })
  })
})
