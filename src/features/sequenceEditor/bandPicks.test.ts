// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { keyRef } from '@/engines/timeline/sequenceBandRows'
import { CAMERA_FOV, emptySequence } from '@/model/sequence'
import { ensureTrack, removeTracks, setKeys } from '@/model/sequenceEdits'
import { patchSequenceEditorView } from '@/stores/sequenceEditor'
import { act, renderHook } from '@/testing/library-fixtures'
import { useCurveTrack } from './bandPicks'

const PATH = 'Sequences/Film.seq.json'
const lens = { id: 'lens', name: 'Lens' }

afterEach(() => patchSequenceEditorView(PATH, { selected: [] }))

describe('the track the Curve Editor shows', () => {
  // The first pick named a track gone: the editor stood empty while a key of a track still there
  // was picked.
  it('is that of the first key picked whose track still stands', () => {
    let serial = 0
    const ids = () => `t${++serial}`
    const moved = ensureTrack(emptySequence('custom', null), lens, { property: 'transform' }, ids)
    const lensed = ensureTrack(moved.sequence, lens, CAMERA_FOV, ids)
    const keyed = setKeys(lensed.sequence, lensed.trackId, SECOND, [40])
    patchSequenceEditorView(PATH, {
      selected: [keyRef(moved.trackId, SECOND), keyRef(lensed.trackId, SECOND)],
    })

    const { result } = renderHook(() => useCurveTrack(PATH, removeTracks(keyed, [moved.trackId])))

    expect(result.current?.id).toBe(lensed.trackId)
  })

  // It followed the whole pick: a key more picked on the same track drew the Curve Editor again.
  it('is followed by its id alone, a pick on the same track drawing nothing again', () => {
    const moved = ensureTrack(
      emptySequence('custom', null),
      lens,
      { property: 'transform' },
      () => 't',
    )
    const keyed = setKeys(setKeys(moved.sequence, 't', SECOND, [1]), 't', 2 * SECOND, [2])
    patchSequenceEditorView(PATH, { selected: [keyRef('t', SECOND)] })
    let drawn = 0
    renderHook(() => {
      drawn += 1
      return useCurveTrack(PATH, keyed)
    })
    const before = drawn

    act(() =>
      patchSequenceEditorView(PATH, { selected: [keyRef('t', SECOND), keyRef('t', 2 * SECOND)] }),
    )

    expect(drawn).toBe(before)
  })
})
