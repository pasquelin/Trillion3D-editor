import '@/testing/engine-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { ENGINE_ACTIONS } from '@/features/engine/actions'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { SEQUENCE_ACTIONS } from '@/features/sequencer/actions'
import { sequenceDocuments } from '@/features/sequencer/sequenceDocuments'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { ensureTrack, setKeys, trackById } from '@/model/sequenceEdits'
import { createFileDocuments } from '@/stores/fileDocuments'
import { editLevel, openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schema from '../../public/engine/schema.json'
import { act, actionNamed, registerActions, runAction } from './actions/registry'
import { beginEditGesture, endEditGesture, heldEditGesture, inEditGesture } from './gesture'

// `as`: the documents below hold only the values these tests write themselves.
const parse = (value: unknown) => value as { n: number }

/** A write the hand makes straight, as a form does with each value of its field. */
const byHand = (edit: () => unknown) => () => inEditGesture(heldEditGesture(), edit)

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
  const PATH = 'Video/Intro.otio'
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

  it('stays its own step in the level, even on the field being scrubbed', async () => {
    beginEditGesture()
    rename('A')
    await runAction('level.updateActor', { id: 'crate', patch: { name: 'Agent' } }, 'mcp')
    rename('AB')
    endEditGesture()
    undoLevel()
    expect(nameOf()).toBe('Agent')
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
    const made = ensureTrack(emptySequence('custom', null), crate, 'lightIntensity', () => {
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
    await runAction('levelSequence.settings', { path: PATH, loop: true }, 'mcp')
    value(7)
    endEditGesture()
    beginEditGesture()
    value(8)
    endEditGesture()
    await settled()
    sequenceDocuments.undo(PATH)
    expect(keyValue()).toBe(7)
    sequenceDocuments.undo(PATH)
    expect([keyValue(), held().loop]).toEqual([6, true])
    sequenceDocuments.undo(PATH)
    expect([keyValue(), held().loop]).toEqual([6, false])
  })
})
