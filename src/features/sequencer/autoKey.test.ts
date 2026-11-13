import { afterEach, describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { addActors, setTransforms } from '@/model/edits'
import { createActor, emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { bindActors } from '@/model/sequenceEdits'
import { editLevel, openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { patchSequencerView, useSequencer } from '@/stores/sequencer'
import { holdAutoKey } from './autoKey'
import { sequenceDocuments } from './sequenceDocuments'

const PATH = 'Sequences/Intro.seq.json'
const box = createActor('mesh', { name: 'Box' })

/** A scene with the box, a sequence binding it, previewed with Auto Key on, the head at 1 s. */
function previewed(autoKey: boolean) {
  const level = addActors(emptyLevel('Main'), [box])
  openLevel('Scenes/Main.scene.json', level)
  let serial = 0
  const bound = bindActors(emptySequence('cinematic', level.id), [box], () => `id${++serial}`)
  sequenceDocuments.hold(PATH, bound)
  useSequencer.setState({ previewing: PATH })
  patchSequencerView(PATH, { autoKey, playhead: SECOND })
  return holdAutoKey()
}

const moveTo = (x: number, gesture: string) => {
  const [, y, z] = box.transform.position
  editLevel(gesture, level =>
    setTransforms(level, new Map([[box.id, { ...box.transform, position: [x, y, z] }]])),
  )
}

const keysOf = () =>
  sequenceDocuments
    .held(PATH)
    .value.bindings[0]?.tracks[0]?.channels.map(channel => channel.keys.map(key => key.value))

let release = () => {}
afterEach(() => release())

describe("the Sequencer's Auto Key", () => {
  it('keys the channel a move changed at the head, the scene keeping the actor at rest', () => {
    release = previewed(true)
    moveTo(3, 'move:box:1')
    expect(keysOf()?.slice(0, 3)).toEqual([[3], [], []])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === box.id)
    expect(held?.transform).toEqual(box.transform)
    expect(undoLevel()).toBe(false)
  })

  it('makes one drag one undo step of the sequence', () => {
    release = previewed(true)
    moveTo(3, 'move:box:2')
    moveTo(4, 'move:box:2')
    expect(keysOf()?.[0]).toEqual([4])
    sequenceDocuments.undo(PATH)
    expect(keysOf()?.[0]).toEqual([])
  })

  it('leaves the scene its edits while it is off', () => {
    release = previewed(false)
    moveTo(3, 'move:box:3')
    expect(keysOf()?.[0]).toEqual([])
    const held = useLevelStore.getState().level?.actors.find(actor => actor.id === box.id)
    expect(held?.transform.position[0]).toBe(3)
  })
})
