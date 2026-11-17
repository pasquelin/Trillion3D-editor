// @vitest-environment jsdom
import '@/testing/engine-fixtures'
import { GestureCancelled } from './historySteps'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { ENGINE_ACTIONS } from '@/features/engine/actions'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { SEQUENCE_ACTIONS } from '@/features/sequenceEditor/actions'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence, LIGHT_INTENSITY } from '@/model/sequence'
import { ensureTrack, setKeys, trackById } from '@/model/sequenceEdits'
import { createFileDocuments } from '@/stores/fileDocuments'
import { editLevel, openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schema from '../../public/engine/schema.json'
import { act, actionNamed, registerActions, runAction } from './actions/registry'
import {
  beginEditGesture,
  endEditGesture,
  heldEditGesture,
  holdsAgents,
  inEditGesture,
} from './gesture'

// `as`: the documents below hold only the values these tests write themselves.
const parse = (value: unknown) => value as { n: number }

/** A write the hand makes straight, as a form does with each value of its field. */
/** An edit a field's hand makes, as the registry and `useFileDocument` make it: the rest of a drag
 *  a ⌘Z took back is refused where it is written, and lands nowhere. */
const byHand = (edit: () => unknown) => () => {
  try {
    inEditGesture(heldEditGesture(), edit)
  } catch (error) {
    if (!(error instanceof GestureCancelled)) throw error
  }
}

const renamed = (name: string) => byHand(() => editLevel('rename', level => ({ ...level, name })))

describe('a field gesture is one undo step, ADS’s rule', () => {
  it('merges a scrub of a file document into one step, two scrubs into two', () => {
    const documents = createFileDocuments({ parse })
    documents.hold('a.json', { n: 0 })
    const change = (n: number) => byHand(() => documents.change('a.json', { n }))()
    beginEditGesture()
    for (const n of [1, 2, 3]) change(n)
    endEditGesture()
    beginEditGesture()
    change(4)
    endEditGesture()
    documents.undo('a.json')
    expect(documents.held('a.json').value).toEqual({ n: 3 })
    documents.undo('a.json')
    expect(documents.held('a.json').value).toEqual({ n: 0 })
  })

  it('keeps every change made outside a gesture its own step', () => {
    const documents = createFileDocuments({ parse })
    documents.hold('a.json', { n: 0 })
    documents.change('a.json', { n: 1 })
    documents.change('a.json', { n: 2 })
    documents.undo('a.json')
    expect(documents.held('a.json').value).toEqual({ n: 1 })
  })

  it('never merges two gestures on the same field of the level', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Start'))
    beginEditGesture()
    renamed('A')()
    renamed('AB')()
    endEditGesture()
    beginEditGesture()
    renamed('ABC')()
    endEditGesture()
    undoLevel()
    expect(useLevelStore.getState().level?.name).toBe('AB')
    undoLevel()
    expect(useLevelStore.getState().level?.name).toBe('Start')
  })
})

describe('an edit that is not the hand’s, landing inside a gesture', () => {
  const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate' }
  const PATH = 'Sequences/Intro.seq.json'
  const nameOf = () => useLevelStore.getState().level?.actors[0]?.name
  const rename = (name: string) => act('level.updateActor', { id: 'crate', patch: { name } })
  /** Every write an action makes after its reads has landed. */
  const settled = () => new Promise(resolve => setTimeout(resolve, 0))

  beforeAll(() => {
    if (!actionNamed('level.updateActor')) registerActions(LEVEL_ACTIONS)
    if (!actionNamed('engine.setActorFields')) registerActions(ENGINE_ACTIONS)
    if (!actionNamed('levelSequence.editKeys')) registerActions(SEQUENCE_ACTIONS)
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(schema)))
  })

  beforeEach(() => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate] })
  })

  it('stays its own step in the level, after the scrub it waited for, which stays one step', async () => {
    beginEditGesture()
    rename('A')
    const agent = runAction('level.updateActor', { id: 'crate', patch: { name: 'Agent' } }, 'mcp')
    rename('AB')
    await settled()
    expect(nameOf()).toBe('AB')
    endEditGesture()
    await agent
    expect(nameOf()).toBe('Agent')
    undoLevel()
    expect(nameOf()).toBe('AB')
    undoLevel()
    expect(nameOf()).toBe('Crate')
  })

  it('does not make an agent that only reads wait for a scrub', async () => {
    beginEditGesture()
    const read = await runAction('level.find', {}, 'mcp')
    expect(read.ok).toBe(true)
    endEditGesture()
  })

  it('leaves a scrub one step when its action writes after the field let go', async () => {
    const damping = (linear: number) =>
      act('engine.setActorFields', {
        id: 'crate',
        target: 'physics',
        values: { damping: { linear } },
      })
    const dampingOf = () => useLevelStore.getState().level?.actors[0]?.engine?.physics?.damping
    beginEditGesture()
    damping(0.2)
    damping(0.3)
    endEditGesture()
    beginEditGesture()
    damping(0.4)
    endEditGesture()
    await settled()
    undoLevel()
    expect(dampingOf()).toEqual({ linear: 0.3 })
    undoLevel()
    expect(dampingOf()).toBeUndefined()
  })

  it('stays its own step in a file document, whose actions read before they write', async () => {
    let serial = 0
    const made = ensureTrack(emptySequence('custom', null), crate, LIGHT_INTENSITY, () => {
      serial += 1
      return `id${serial}`
    })
    sequenceDocuments.hold(PATH, setKeys(made.sequence, made.trackId, SECOND, [5]))
    const value = (to: number) =>
      act('levelSequence.editKeys', {
        path: PATH,
        keys: [{ trackId: made.trackId, time: 1 }],
        value: to,
      })
    const held = () => sequenceDocuments.held(PATH).value
    const keyValue = () => trackById(held(), made.trackId)?.track.channels[0]?.keys[0]?.value

    beginEditGesture()
    value(6)
    await settled()
    const agent = runAction('levelSequence.settings', { path: PATH, fps: 50 }, 'mcp')
    value(7)
    await settled()
    endEditGesture()
    await agent
    beginEditGesture()
    value(8)
    endEditGesture()
    await settled()
    sequenceDocuments.undo(PATH)
    expect([keyValue(), held().fps]).toEqual([7, 50])
    sequenceDocuments.undo(PATH)
    expect([keyValue(), held().fps]).toEqual([7, 25])
    sequenceDocuments.undo(PATH)
    expect(keyValue()).toBe(5)
  })
})

describe('a ⌘Z in the middle of a drag', () => {
  // A drag's hand: the pointer held down from its start to its end.
  beforeEach(() => window.dispatchEvent(new MouseEvent('pointerdown', { button: 0 })))
  afterEach(() => window.dispatchEvent(new MouseEvent('pointerup')))

  it('leaves the step under the one it took back unmerged by an edit made outside any gesture', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Start'))
    beginEditGesture()
    renamed('A')()
    endEditGesture()
    beginEditGesture()
    renamed('B')()
    endEditGesture()
    undoLevel()
    editLevel('rename', level => ({ ...level, name: 'C' }))

    expect(useLevelStore.getState().history.past).toHaveLength(2)
  })

  it('closes the drag as one step and takes it back whole, the pointer’s later values landing nowhere', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Start'))
    const nameOf = () => useLevelStore.getState().level?.name
    beginEditGesture()
    renamed('A')()
    renamed('AB')()
    undoLevel()
    expect(nameOf()).toBe('Start')
    renamed('ABC')()
    renamed('ABCD')()
    endEditGesture()
    expect(nameOf()).toBe('Start')
    expect(useLevelStore.getState().history.past).toHaveLength(0)
    expect(useLevelStore.getState().history.future).toHaveLength(1)
    // The next drag is a new gesture and lands.
    beginEditGesture()
    renamed('B')()
    endEditGesture()
    expect(nameOf()).toBe('B')
  })

  it('holds no agent: what the drag writes after lands nowhere', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Start'))
    beginEditGesture()
    renamed('A')()
    undoLevel()

    expect(holdsAgents()).toBe(false)
    endEditGesture()
  })

  it('does the same in a file document', () => {
    const documents = createFileDocuments({ parse })
    documents.hold('a.json', { n: 0 })
    const change = (n: number) => byHand(() => documents.change('a.json', { n }))()
    beginEditGesture()
    change(1)
    change(2)
    documents.undo('a.json')
    change(3)
    endEditGesture()
    expect(documents.held('a.json').value).toEqual({ n: 0 })
    expect(documents.held('a.json').history.past).toHaveLength(0)
  })
})
