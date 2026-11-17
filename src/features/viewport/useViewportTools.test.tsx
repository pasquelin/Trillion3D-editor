// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import { shownTools } from '@/components/Toolbar/tools'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { createActor, emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { addCut, carryActors } from '@/model/sequenceEdits'
import { closeLevelDocuments, openLevel, selectActors } from '@/stores/level'
import { patchSequenceEditorView } from '@/stores/sequenceEditor'
import { act, renderHook } from '@/testing/library-fixtures'
import { useViewportTools } from './useViewportTools'

const FILM = 'Sequences/Film.seq.json'
const crate = createActor('mesh', { name: 'Crate' })
const own = createActor('camera', { name: 'Own' })

afterEach(() => {
  patchSequenceEditorView(FILM, { spawnPicked: null, selected: [] })
  sequenceDocuments.forget(FILM)
  useFrontDocument.setState({ id: null })
  closeLevelDocuments()
})

describe('the tool column on a Level Sequence’s own stage', () => {
  // The scene's selection, hidden there, brought its verbs in; the actor picked, which F frames,
  // brought none.
  it('acts on the actor of the sequence’s own picked, the scene’s selection left out', () => {
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate] })
    selectActors([crate.id])
    let serial = 0
    const film = carryActors(emptySequence('custom', null), [own], () => `b${++serial}`)
    sequenceDocuments.hold(FILM, film)
    useFrontDocument.setState({ id: documentId('levelSequence', FILM) })
    const { result } = renderHook(() => shownTools(useViewportTools()).map(tool => tool.id))

    expect(result.current).not.toContain('delete')
    expect(result.current).not.toContain('frame')
    act(() => patchSequenceEditorView(FILM, { spawnPicked: own.id }))
    expect(result.current).toContain('delete')
    expect(result.current).toContain('frame')
  })

  // It followed the whole sequence for one fact: every edit of the sequence drew the column again.
  it('is drawn again for an edit of the sequence only when what Delete takes changes', () => {
    let serial = 0
    const film = carryActors(emptySequence('custom', null), [own], () => `b${++serial}`)
    sequenceDocuments.hold(FILM, film)
    useFrontDocument.setState({ id: documentId('levelSequence', FILM) })
    let drawn = 0
    renderHook(() => {
      drawn += 1
      return useViewportTools()
    })
    const before = drawn

    act(() => sequenceDocuments.hold(FILM, { ...film, end: film.end + 1 }))

    expect(drawn).toBe(before)
  })

  // Its band's picks are what its Delete takes first: offered for them, never for a pick naming
  // nothing.
  it('offers Delete for what the band picked that the sequence still holds', () => {
    let serial = 0
    const film = carryActors(emptySequence('custom', null), [own], () => `b${++serial}`)
    sequenceDocuments.hold(FILM, addCut(film, { id: 'cut', cameraId: own.id, start: 0 }))
    useFrontDocument.setState({ id: documentId('levelSequence', FILM) })
    const { result } = renderHook(() => shownTools(useViewportTools()).map(tool => tool.id))

    act(() => patchSequenceEditorView(FILM, { selected: ['cut:gone'] }))
    expect(result.current).not.toContain('delete')
    act(() => patchSequenceEditorView(FILM, { selected: ['cut:cut'] }))
    expect(result.current).toContain('delete')
  })
})
