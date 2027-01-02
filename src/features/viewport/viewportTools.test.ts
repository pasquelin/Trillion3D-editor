import { describe, expect, it } from 'vitest'
import { shownTools } from '@/components/Toolbar/tools'
import type { EditorMode } from '@/stores/editor'
import { armedTool, deriveViewportTools, type ViewportToolFacts } from './viewportToolFacts'

const facts = (patch: Partial<ViewportToolFacts> = {}): ViewportToolFacts => ({
  bindings: {},
  label: signature => signature ?? '',
  nothingSelected: true,
  picked: false,
  bandPicked: false,
  inSequence: false,
  editor: { gizmoSpace: 'world', snapping: false, displayMode: 'shaded', quad: false, flat: false },
  isolated: false,
  mode: 'select',
  placedIn: 'scene',
  modules: undefined,
  landscape: { terrains: 0, scatters: 0, freeEdit: false, otherMask: false },
  foliage: { types: 0, active: 0, terrains: 0, selected: 0 },
  ...patch,
})

const drawn = (patch: Partial<ViewportToolFacts> = {}) =>
  shownTools(deriveViewportTools(facts(patch))).map(tool => tool.id)

describe('the walk mode in a flat view', () => {
  const walk = (patch: Partial<ViewportToolFacts> = {}) =>
    deriveViewportTools(facts(patch)).find(tool => tool.id === 'navigate')
  const flat: ViewportToolFacts['editor'] = {
    gizmoSpace: 'world',
    snapping: false,
    displayMode: 'shaded',
    quad: false,
    flat: true,
  }

  // `navigation.ts`: nothing starts once the world draws through the flat eye.
  it('is greyed, saying what to do', () => {
    const tool = walk({ editor: flat })
    expect(tool?.disabled).toBe(true)
    expect(tool?.descriptionKey).toBe('snapBar.needs.perspective')
  })

  it.each<EditorMode>(['landscape', 'foliage'])('is greyed in the %s column too', mode => {
    expect(walk({ mode, editor: flat })?.disabled).toBe(true)
  })

  it('is left alone in perspective', () => {
    expect(walk()?.disabled).toBeFalsy()
    expect(walk()?.descriptionKey).toBe('sceneTools.navigateHint')
  })
})

describe('the level viewport’s tool column', () => {
  /** AI Desktop Studio's column at rest: what needs a selection has left it, not greyed. */
  it('opens, with nothing selected, on the studio’s column at rest', () => {
    expect(drawn()).toEqual([
      'add:meshes',
      'add:lights',
      'add:objects',
      'select',
      'navigate',
      'translate',
      'rotate',
      'scale',
      'snap',
      'space',
      'display',
      'quad',
    ])
  })

  it('brings in the verbs of a selection once there is one, as the studio does', () => {
    expect(drawn({ nothingSelected: false })).toEqual([
      'add:meshes',
      'add:lights',
      'add:objects',
      'select',
      'navigate',
      'translate',
      'rotate',
      'scale',
      'snap',
      'space',
      'duplicate',
      'group',
      'delete',
      'display',
      'quad',
      'frame',
      'isolate',
      'hide',
    ])
  })

  it('brings Show all in only once the view hides something, and lights Isolate then', () => {
    const tools = deriveViewportTools(facts({ isolated: true }))
    const isolate = tools.find(tool => tool.id === 'isolate')

    expect(drawn({ isolated: true })).toContain('showAll')
    expect(isolate?.pressed).toBe(true)
    // Pressed, the button leaves the isolation, and says so, as the studio's does.
    expect(isolate?.labelKey).toBe('sceneTools.leaveIsolation')
    expect(drawn()).not.toContain('showAll')
  })

  /** The author's rule: a button that does nothing is not shown, not even greyed. */
  /** A model holds parts and groups: no light, and its one object is a button, not a menu. */
  it("offers a model's tab only what the model holds, a menu of one row as its button", () => {
    const tools = deriveViewportTools(facts({ placedIn: 'model' }))
    const adds = tools.filter(tool => tool.id.startsWith('add:'))
    expect(adds.map(tool => [tool.id, tool.modes?.length])).toEqual([
      ['add:meshes', 7],
      ['add:objects', undefined],
    ])
    expect(adds[1]?.labelKey).toBe('details.kinds.group')
  })

  // What only a scene holds would be refused on a Level Sequence's own stage: never offered there.
  // The camera rigs are the sequence's to carry, their camera with them.
  it("offers a sequence's own stage nothing only a scene holds", () => {
    const tools = deriveViewportTools(facts({ placedIn: 'stage' }))
    const objects = tools.find(tool => tool.id === 'add:objects')
    expect(objects?.modes?.map(mode => mode.id)).toEqual([
      'camera',
      'armCamera',
      'bodyCapsule',
      'particleEffect',
      'ambientSound',
      'fogSphere',
      'cubeCapture',
      'cameraRail',
      'cameraCrane',
    ])
  })

  // The stage hides the scene's selection: its verbs looked ready, then were refused there; and the
  // actor of the sequence's own picked, which Delete and F take, left them out.
  it("greys on a sequence's own stage the verbs it refuses, saying why, and takes its pick", () => {
    const tools = shownTools(
      deriveViewportTools(facts({ placedIn: 'stage', nothingSelected: false, picked: true })),
    )
    const held = tools.filter(tool => tool.disabled === true)

    expect(held.map(tool => [tool.id, tool.descriptionKey])).toEqual(
      ['duplicate', 'group', 'isolate', 'hide'].map(id => [id, 'sequenceEditor.needs.sceneTab']),
    )
    expect(tools.map(tool => tool.id)).toEqual(expect.arrayContaining(['delete', 'frame']))
    expect(drawn({ picked: true })).toEqual(expect.arrayContaining(['delete', 'frame']))
  })

  // The key took what the band picked; the column offered nothing to take.
  it("offers Delete in a sequence's tab while its band holds picks", () => {
    expect(drawn({ inSequence: true, bandPicked: true })).toContain('delete')
    expect(drawn({ inSequence: true })).not.toContain('delete')
  })

  // It said it took the selection out of the scene, where it takes what the band picked first.
  it("says what Delete takes out in a sequence's tab", () => {
    const deleteOf = (patch: Partial<ViewportToolFacts>) =>
      deriveViewportTools(facts({ nothingSelected: false, ...patch })).find(
        tool => tool.id === 'delete',
      )

    expect(deleteOf({ inSequence: true })?.descriptionKey).toBe('sceneTools.deleteSequenceHint')
    expect(deleteOf({})?.descriptionKey).toBe('sceneTools.deleteHint')
  })

  it('leaves out what the editor cannot run yet', () => {
    const ids = deriveViewportTools(facts({ nothingSelected: false })).map(tool => tool.id)

    for (const stub of ['add:figures', 'negate', 'carve', 'weld', 'intersect'])
      expect(ids).not.toContain(stub)
    expect(ids).toContain('group')
  })

  it('reads every shortcut off the keymap, so a remap moves the tooltip too', () => {
    const tools = deriveViewportTools(facts({ bindings: { 'scene.translate': 'KeyW' } }))

    expect(tools.find(tool => tool.id === 'translate')?.shortcut).toBe('KeyW')
    expect(tools.find(tool => tool.id === 'select')?.shortcut).toBe('KeyV')
  })

  it('lights the toggles from the editor’s state, apart from the armed tool', () => {
    const tools = deriveViewportTools(
      facts({ editor: { ...facts().editor, snapping: true, gizmoSpace: 'local', quad: true } }),
    )

    expect(tools.find(tool => tool.id === 'snap')?.pressed).toBe(true)
    expect(tools.find(tool => tool.id === 'space')?.pressed).toBe(true)
    expect(tools.find(tool => tool.id === 'quad')?.pressed).toBe(true)
  })
})

describe('the column in Landscape mode', () => {
  /** The author's choice: the landscape tools in the column, in place of the transform ones. */
  it('swaps the transform tools for the landscape ones', () => {
    const ids = drawn({
      mode: 'landscape',
      landscape: { terrains: 1, scatters: 0, freeEdit: true, otherMask: false },
    })

    expect(ids).toEqual([
      'select',
      'navigate',
      'create',
      'import',
      'generate',
      'resize',
      'spline',
      'raise',
      'erase',
      'smooth',
      'flatten',
      'ramp',
      'erosion',
      'hydro',
      'noise',
      'mirror',
      'region',
      'copy',
      'paint',
      'paintGround',
      'scatter',
      'display',
      'quad',
    ])
  })

  it('greys what the level gives nothing to work on, rather than hiding it', () => {
    const tools = deriveViewportTools(facts({ mode: 'landscape' }))
    const greyed = tools.filter(tool => tool.disabled).map(tool => tool.id)

    expect(greyed).toEqual(
      expect.arrayContaining(['raise', 'erase', 'ramp', 'erosion', 'hydro', 'noise', 'mirror']),
    )
    expect(greyed).toEqual(expect.arrayContaining(['paint', 'generate', 'scatter']))
    expect(greyed).not.toContain('create')
    expect(greyed).not.toContain('import')
  })

  it('lights the tool in hand, and Select when none is', () => {
    const at: { navigating: boolean; gizmoMode: string; mode: EditorMode } = {
      navigating: false,
      gizmoMode: 'translate',
      mode: 'landscape',
    }

    expect(armedTool({ ...at, lit: 'smooth' })).toBe('smooth')
    expect(armedTool({ ...at, lit: null })).toBe('select')
    expect(armedTool({ ...at, mode: 'select', lit: 'smooth' })).toBe('translate')
  })
})
