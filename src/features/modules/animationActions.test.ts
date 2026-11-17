// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerAllActions } from '@/core/actions/catalog'
import { runAction } from '@/core/actions/registry'
import { openDocument, setDocumentsApi, tabsHolding } from '@/features/shell/documents'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { documentsCentre } from '@/testing/documentsCentre-fixtures'
import { droppedOnScene } from '@/testing/drop-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { parsedProject } from '@/testing/project-fixtures'

/**
 * The editor's actions as an agent finds them, against the whole catalog: every one that makes,
 * edits or plays an animation — a sequence, a graph, a motion, what a model plays, a camera's
 * lens, a Sequence Player, the start sequence, the Animation mode — is refused while the project
 * switches the animation off, and none of the rest is: a camera, a rig, its post-process.
 */

const INTRO = 'Sequences/Intro.seq.json'
const GRAPH = 'Animations/Hero.anim.json'
const HERO = 'Models/Hero/Hero.glb'
const MENU = 'GUI/Menu.ui.json'
const PLAY_INTRO = { kind: 'playSequence', sequence: 'Intro' }
const hero: Actor = { ...createActor('model'), id: 'hero' }
const cam: Actor = { ...createActor('camera'), id: 'cam' }
const player: Actor = { ...createActor('sequencePlayer'), id: 'player' }

/** A project whose word on the modules is `modules`, a sequence, a graph, a model on its disk. */
function project(modules?: Record<string, boolean>): void {
  const files = { [INTRO]: '{}', [GRAPH]: '{}', [HERO]: '' }
  useProjectStore.setState({ project: parsedProject(modules), fs: memoryFileSystem(files) })
}

/** The refusal of an action of a module switched off (`moduleOffSaid`). */
const OFF = /The animation module is switched off/

/** What `name` answers an agent asking `input`: its refusal, or nothing when it ran. */
async function said(name: string, input: unknown): Promise<string> {
  const result = await runAction(name, input, 'mcp')
  return result.ok ? '' : result.error
}

beforeAll(() => registerAllActions())

beforeEach(() => {
  project({ animation: false })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [hero, cam, player] })
})

afterEach(() => useProjectStore.setState({ project: null, fs: null }))

describe('an agent making or playing an animation while the animation is switched off', () => {
  it.each([
    // The Sequence editor, whole: a sequence is the animation's.
    ['levelSequence.list', {}],
    ['levelSequence.create', { template: 'custom', open: false, scene: null }],
    ['levelSequence.addTrack', { path: INTRO, actorId: 'cam', property: 'visible' }],
    ['levelSequence.play', { path: INTRO }],
    // The animation graphs.
    ['animationGraph.list', {}],
    ['animationGraph.create', {}],
    // A model's motions, its mapping, its notifies, what it plays, the viewport's Realtime.
    ['character.mapping', { model: HERO }],
    ['character.listNotifies', { model: HERO }],
    ['model.setAnimation', { id: 'hero', clip: 'Walk' }],
    ['model.listClips', { id: 'hero' }],
    ['animation.library', {}],
    ['viewport.setRealtime', { on: true }],
    // A Sequence Player, what a model plays and a camera's lens, by their kind and their fields.
    ['level.addActor', { kind: 'sequencePlayer' }],
    ['level.updateActor', { id: 'player', patch: { loop: true } }],
    ['level.updateActor', { id: 'hero', patch: { animation: { mode: 'asset', clip: 'Walk' } } }],
    ['level.updateActor', { id: 'cam', patch: { cine: { focalLength: 50 } } }],
    ['level.updateActor', { id: 'cam', patch: { focusPlane: true } }],
    ['level.duplicate', { ids: ['player'] }],
    // The Animation mode, asked or opened on.
    ['editor.setMode', { mode: 'animation' }],
    ['model.open', { model: HERO, mode: 'animation' }],
    // The game's start sequence.
    ['project.update', { game: { startSequence: { sequence: INTRO } } }],
    // Its documents and their Library kinds.
    ['files.open', { path: INTRO }],
    ['files.open', { path: GRAPH }],
    ['library.list', { kind: 'levelSequence' }],
    // A button of an interface that would play a sequence.
    ['gui.updateElement', { path: MENU, id: 'play', patch: { onClick: { kind: 'playSequence' } } }],
    ['gui.addElement', { path: MENU, type: 'button', props: { onClick: PLAY_INTRO } }],
  ])('is refused %s %j, told where it comes back', async (name, input) => {
    expect(await said(name, input)).toMatch(OFF)
  })

  // A camera draws and a rig holds it without the module; a model's source is its own.
  it.each([
    ['level.addActor', { kind: 'camera' }],
    ['level.addActor', { kind: 'cameraRail' }],
    ['level.addActor', { kind: 'cameraCrane' }],
    ['level.updateActor', { id: 'cam', patch: { fov: 70 } }],
    ['level.updateActor', { id: 'player', patch: { name: 'Intro', visible: false } }],
    ['camera.setPostProcess', { id: 'cam', values: {} }],
    ['project.update', { game: { controls: 'Input/Player.input.json' } }],
    ['gui.updateElement', { path: MENU, id: 'door', patch: { onClick: { kind: 'openScene' } } }],
    ['library.list', {}],
  ])('is not refused %s %j, of no module', async (name, input) => {
    expect(await said(name, input)).not.toMatch(OFF)
  })

  it('is answered again once the animation is back on', async () => {
    project(undefined)

    expect(await said('levelSequence.list', {})).toBe('')
    expect(await said('level.addActor', { kind: 'sequencePlayer' })).toBe('')
    const lens = { id: 'cam', patch: { cine: { aperture: 4 } } }
    expect(await said('level.updateActor', lens)).toBe('')
  })

  // The Active track keys a particle effect in a sequence: both modules must be on.
  it('refuses the Active track while either of its two modules is off', async () => {
    const active = { path: INTRO, actorId: 'cam', property: 'active' }

    expect(await said('levelSequence.addTrack', active)).toMatch(OFF)
    project({ particles: false })
    expect(await said('levelSequence.addTrack', active)).toMatch(
      /The particles module is switched off/,
    )
    const visible = { ...active, property: 'visible' }
    expect(await said('levelSequence.addTrack', visible)).not.toMatch(/module is switched off/)
  })
})

describe('a button copied while the animation is off', () => {
  /** What `name` answers asking `input`, which must run. */
  async function ran(name: string, input: unknown): Promise<unknown> {
    const result = await runAction(name, input, 'mcp')
    if (!result.ok) throw new Error(result.error)
    return result.data
  }

  // `gui.addElement` and `gui.updateElement` refused the click; a copy of a button holding one
  // wrote it all the same.
  it('refuses the copy of a button playing a sequence, the one opening a scene copied', async () => {
    project(undefined)
    // `as`: `gui.create` answers the path it wrote.
    const { path } = (await ran('gui.create', { name: 'Menu', open: false })) as { path: string }
    await ran('gui.addElement', { path, type: 'panel', name: 'box' })
    const play = { type: 'button', name: 'play', parentId: 'box', props: { onClick: PLAY_INTRO } }
    await ran('gui.addElement', { path, ...play })
    const door = { onClick: { kind: 'openScene' } }
    await ran('gui.addElement', { path, type: 'button', name: 'door', props: door })
    useProjectStore.setState({ project: parsedProject({ animation: false }) })

    expect(await said('gui.duplicateElements', { path, ids: ['play'] })).toMatch(OFF)
    // What holds it, copied with it.
    expect(await said('gui.duplicateElements', { path, ids: ['box'] })).toMatch(OFF)
    expect(await said('gui.duplicateElements', { path, ids: ['door'] })).toBe('')
  })
})

describe('a model opened in its Animation mode while the animation is off', () => {
  // Refused before anything opens: the model's tab, closed, stays closed.
  it('opens no tab of the model, which a tab of it would show', async () => {
    documentsCentre()
    try {
      expect(await said('model.open', { model: HERO, mode: 'animation' })).toMatch(OFF)
      expect(tabsHolding(HERO)).toEqual([])

      // What the action would have opened first, had it run: seen there.
      openDocument('model', HERO)
      expect(tabsHolding(HERO)).not.toEqual([])
    } finally {
      setDocumentsApi(null)
    }
  })
})

describe('a Level Sequence dropped on the scene while the animation is off', () => {
  /** What `level.addActor` answered the drop of the sequence's file. */
  const dropped = () => droppedOnScene({ id: INTRO, type: 'levelSequence', name: 'Intro' })

  it('places no Sequence Player, saying so, and places one once it is back', async () => {
    const off = await dropped()
    expect(off.ok ? '' : off.error).toMatch(OFF)
    expect(useLevelStore.getState().level?.actors).toEqual([hero, cam, player])

    project(undefined)
    expect((await dropped()).ok).toBe(true)
    expect(useLevelStore.getState().level?.actors).toHaveLength(4)
  })

  // A drop the view refuses before any actor is asked for: the test waited for its time-out, the
  // listener left behind.
  it('says at once that a drop asked for no actor', async () => {
    const picture = droppedOnScene({ id: 'Images/Wall.png', type: 'texture', name: 'Wall' })
    await expect(picture).rejects.toThrow(/asked for no actor/)
  })
})
