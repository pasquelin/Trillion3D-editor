// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { openDocument, setDocumentsApi } from '@/features/shell/documents'
import { useGlobalShortcuts } from '@/features/shell/useGlobalShortcuts'
import { VIEWPORT_ACTIONS } from '@/features/viewport/actions'
import { runViewportTool } from '@/features/viewport/runViewportTool'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import { emptySequence, type SequenceBinding } from '@/model/sequence'
import { closeLevelDocuments, openLevel, selectActors } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView } from '@/stores/sequenceEditor'
import { documentsCentre, SCENE } from '@/testing/documentsCentre-fixtures'
import { act, cleanup, render, renderHook, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { sequenceDocuments } from '../sequenceDocuments'
import { SequenceEditorPanel, SequenceEditorPanelActions } from './SequenceEditorPanel'

// What the Sequence editor's keys run, heard: each action's own test says what it does.
const ran = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  act: ran,
}))

// The band paints into a canvas: what is looked at here is the header column and the tools.
vi.mock('./Sequence/SequenceCanvas', () => ({ SequenceCanvas: () => null }))
vi.mock('./Sequence/SequenceCurves', () => ({ SequenceCurves: () => null }))

const PATH = 'Sequences/Intro.seq.json'
const lens: Actor = { ...createActor('camera', { name: 'Lens' }), id: 'lens' }
const ghost: Actor = { ...createActor('camera', { name: 'Ghost' }), id: 'ghost' }
const main = { ...emptyLevel('Main'), actors: [lens] }
const carryingGhost: SequenceBinding[] = [
  { id: 'b', actorId: ghost.id, name: ghost.name, tracks: [], spawn: ghost },
]

const button = (name: string) => screen.getByRole('button', { name })
const greyed = (name: string) => button(name).getAttribute('aria-disabled') === 'true'
const tipOf = (name: string) => button(name).getAttribute('data-tooltip-content') ?? ''

/**
 * The Sequence editor of a sequence of `levelId` carrying a camera — or bound as `bindings` say —, its
 * tab in front, the scene's own camera selected.
 */
function sequenceEditor(levelId: string | null, scene: Level = main, bindings = carryingGhost) {
  openLevel(SCENE, scene)
  selectActors([lens.id])
  sequenceDocuments.hold(PATH, { ...emptySequence('custom', levelId), bindings })
  documentsCentre([['level', SCENE]])
  openDocument('levelSequence', PATH)
  render(
    <>
      <SequenceEditorPanelActions />
      <SequenceEditorPanel />
    </>,
  )
}

afterEach(() => {
  cleanup()
  ran.mockReset()
  sequenceDocuments.forget(PATH)
  patchSequenceEditorView(PATH, { spawnPicked: null, selected: [] })
  setDocumentsApi(null)
  closeLevelDocuments()
  useProjectStore.setState({ fs: null })
})

describe('the Sequence editor of a sequence whose tab shows its own stage', () => {
  it('greys what takes the scene’s actors, saying how to show the scene', () => {
    sequenceEditor(null)

    for (const name of ['Ajouter les acteurs sélectionnés', 'Convertir en possédé']) {
      expect(greyed(name)).toBe(true)
      expect(tipOf(name)).toContain('Scène de travail')
    }
    // Its « + » makes a camera of its own: the scene's selected one is not on its stage.
    expect(screen.queryByRole('button', { name: 'Mettre cette caméra à l’antenne' })).toBeNull()
    expect(button('Mettre une nouvelle caméra à l’antenne')).not.toBeNull()
  })

  // Picking one of its own is the one way to pick on its stage: S keys it, « + » cuts to it.
  it('keys and cuts to the actor of its own picked, saying what to pick before', () => {
    sequenceEditor(null)
    const KEY = 'Poser une clé (S)'

    expect(greyed(KEY)).toBe(true)
    expect(tipOf(KEY)).toContain('propre à la séquence')
    // No actor of the scene is on its stage to select.
    expect(tipOf(KEY)).not.toContain('de la scène')
    act(() => patchSequenceEditorView(PATH, { spawnPicked: ghost.id }))

    expect(greyed(KEY)).toBe(false)
    expect(button('Mettre cette caméra à l’antenne')).not.toBeNull()
  })

  // Its tool greyed, S does nothing either: no error said for a key with nothing to key.
  it('keys with S only once there is something to key', () => {
    sequenceEditor(null)
    const s = () =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { code: 'KeyS', key: 's', bubbles: true, cancelable: true }),
      )

    s()
    expect(ran).not.toHaveBeenCalled()
    act(() => patchSequenceEditorView(PATH, { spawnPicked: ghost.id }))
    s()

    expect(ran).toHaveBeenCalledWith('levelSequence.addKey', { path: PATH }, 'shortcut')
  })

  it('frees them once its tab shows the scene', () => {
    sequenceEditor(main.id)

    expect(greyed('Ajouter les acteurs sélectionnés')).toBe(false)
    expect(greyed('Convertir en possédé')).toBe(false)
    expect(button('Mettre cette caméra à l’antenne')).not.toBeNull()
  })
})

// Rule 9: what only a scene holds is never a sequence's own, greyed with why.
describe('Convert to Spawnable', () => {
  it('is greyed on what only a scene holds, saying why', () => {
    const start: Actor = { ...createActor('playerStart', { name: 'Start' }), id: 'start' }
    sequenceEditor(main.id, { ...main, actors: [lens, start] }, [
      { id: 'b1', actorId: start.id, name: start.name, tracks: [] },
      { id: 'b2', actorId: lens.id, name: lens.name, tracks: [] },
    ])

    const [onStart, onLens] = screen.getAllByRole('button', { name: 'Convertir en spawnable' })
    expect(onStart?.getAttribute('aria-disabled')).toBe('true')
    expect(onStart?.getAttribute('data-tooltip-content')).toContain('n’appartient qu’à la scène')
    expect(onLens?.getAttribute('aria-disabled')).not.toBe('true')
  })

  // A family goes whole: an actor takes what hangs under it along; one hung under an actor that
  // stays behind waits for that one, saying so.
  it('is greyed on an actor hung under another that stays behind, saying what to convert', () => {
    const rig: Actor = { ...createActor('group', { name: 'Rig' }), id: 'rig' }
    const held = { ...lens, parentId: rig.id }
    const crane: Actor = { ...createActor('camera', { name: 'Crane' }), id: 'crane' }
    const boom: Actor = { ...createActor('mesh', { name: 'Boom' }), id: 'boom', parentId: crane.id }
    const rail: Actor = { ...createActor('cameraRail'), id: 'rail' }
    const eye: Actor = { ...createActor('camera', { name: 'Eye' }), id: 'eye', parentId: rail.id }
    sequenceEditor(main.id, { ...main, actors: [rig, held, crane, boom] }, [
      { id: 'b1', actorId: held.id, name: held.name, tracks: [] },
      { id: 'b2', actorId: crane.id, name: crane.name, tracks: [] },
      { id: 'b3', actorId: rail.id, name: rail.name, tracks: [], spawn: rail },
      { id: 'b4', actorId: eye.id, name: eye.name, tracks: [], spawn: eye },
    ])

    const [onHeld, onCrane] = screen.getAllByRole('button', { name: 'Convertir en spawnable' })
    expect(onHeld?.getAttribute('aria-disabled')).toBe('true')
    expect(onHeld?.getAttribute('data-tooltip-content')).toContain('Détachez')
    expect(onCrane?.getAttribute('aria-disabled')).not.toBe('true')
    const [onRail, onEye] = screen.getAllByRole('button', { name: 'Convertir en possédé' })
    expect(onRail?.getAttribute('aria-disabled')).not.toBe('true')
    expect(onEye?.getAttribute('aria-disabled')).toBe('true')
    expect(onEye?.getAttribute('data-tooltip-content')).toContain('Convertissez d’abord')
  })
})

// The schema refuses a Player binding that hangs under an actor the sequence carries, or holds
// one: the game builds none of it. Its toggle says so, greyed, rather than fail on a click.
describe('Played by the player', () => {
  it('is greyed on a carried rig and on the camera it holds, saying why', () => {
    const rail: Actor = { ...createActor('cameraRail', { name: 'Rail' }), id: 'rail' }
    const eye: Actor = { ...createActor('camera', { name: 'Eye' }), id: 'eye', parentId: rail.id }
    sequenceEditor(main.id, main, [
      { id: 'b1', actorId: rail.id, name: rail.name, tracks: [], spawn: rail },
      { id: 'b2', actorId: eye.id, name: eye.name, tracks: [], spawn: eye },
      { id: 'b3', actorId: ghost.id, name: ghost.name, tracks: [], spawn: ghost },
    ])

    const [onRail, onEye, onGhost] = screen.getAllByRole('button', { name: 'Jouée par le joueur' })
    expect(onRail?.getAttribute('aria-disabled')).toBe('true')
    expect(onRail?.getAttribute('data-tooltip-content')).toContain('pend à celui-ci')
    expect(onEye?.getAttribute('aria-disabled')).toBe('true')
    expect(onEye?.getAttribute('data-tooltip-content')).toContain('pend à un autre')
    expect(onGhost?.getAttribute('aria-disabled')).not.toBe('true')
  })
})

describe('the Sequence editor’s keys beside the scene’s', () => {
  // The rows the page-wide listener runs for the scene's own keys: Scale, Delete.
  beforeAll(() => registerActions([...LEVEL_ACTIONS, ...VIEWPORT_ACTIONS]))

  /** A key pressed in the page, both listeners hearing it: the tab's and the page's. */
  const press = (code: string, key: string) => {
    const event = new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true })
    document.body.dispatchEvent(event)
    return event
  }

  // S is the Sequence editor's while its tab is in front: with nothing to key, never the scene's Scale.
  it('keep S, doing nothing, while there is nothing to key', () => {
    const page = renderHook(() => useGlobalShortcuts())
    sequenceEditor(null)

    const s = press('KeyS', 's')

    expect(s.defaultPrevented).toBe(true)
    expect(ran).not.toHaveBeenCalled()
    page.unmount()
  })

  // As on the scene's own tab: nothing of the sequence's picked, Delete takes the scene's selected
  // actors; something of it picked, the Sequence editor's Delete takes that.
  it('leave Delete to the scene’s selected actors while nothing of the sequence’s is picked', () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    const page = renderHook(() => useGlobalShortcuts())
    sequenceEditor(main.id)

    press('Delete', 'Delete')
    expect(ran).toHaveBeenLastCalledWith('level.removeActors', {}, 'menu')
    act(() => patchSequenceEditorView(PATH, { spawnPicked: ghost.id }))
    press('Delete', 'Delete')

    expect(ran).toHaveBeenLastCalledWith('levelSequence.deletePicked', { path: PATH }, 'shortcut')
    page.unmount()
  })

  // The tool column's Delete ran the scene's row whatever the tab: refused on the stage, and the
  // scene's selection taken where its tab shows the scene, the actor picked left as it was.
  it.each([
    ['its own stage', null],
    ['the scene', main.id],
  ])('run the tool column’s Delete as the Delete key on %s', (_, levelId) => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    sequenceEditor(levelId)
    act(() => patchSequenceEditorView(PATH, { spawnPicked: ghost.id }))

    runViewportTool('delete')

    expect(ran).toHaveBeenLastCalledWith('levelSequence.deletePicked', { path: PATH }, 'menu')
  })

  // A pick an undo left naming nothing took Delete from the scene's selected actors, doing nothing.
  it('leave Delete to the scene’s selected actors while what is picked names nothing', () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    const page = renderHook(() => useGlobalShortcuts())
    sequenceEditor(main.id)
    act(() => patchSequenceEditorView(PATH, { selected: ['cut:gone'] }))

    press('Delete', 'Delete')

    expect(ran).toHaveBeenLastCalledWith('level.removeActors', {}, 'menu')
    page.unmount()
  })

  // On its own stage, which shows no scene, Delete is the Sequence editor's alone, refused with nothing.
  it('keep Delete on the sequence’s own stage, doing nothing with nothing picked', () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    const page = renderHook(() => useGlobalShortcuts())
    sequenceEditor(null)

    press('Delete', 'Delete')

    expect(ran).not.toHaveBeenCalled()
    page.unmount()
  })
})
