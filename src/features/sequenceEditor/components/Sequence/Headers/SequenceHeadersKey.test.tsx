// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { onAction, registerActions, type ActionEvent } from '@/core/actions/registry'
import { sequenceRows, type BindingRow } from '@/engines/timeline/sequenceBandRows'
import { CAMERA_FOV, emptySequence } from '@/model/sequence'
import { ensureTrack, setKeys } from '@/model/sequenceEdits'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView } from '@/stores/sequenceEditor'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from '../../../actions'
import { sequenceDocuments } from '../../../sequenceDocuments'
import { SequenceHeadersKey } from './SequenceHeadersKey'

const PATH = 'Sequences/Film.seq.json'
const lens = { id: 'lens', name: 'Lens' }

beforeAll(() => registerActions(SEQUENCE_ACTIONS))

afterEach(() => {
  sequenceDocuments.forget(PATH)
  patchSequenceEditorView(PATH, { playhead: 0 })
})

describe('the diamond of a binding’s line', () => {
  // It sent every track at the head: one with no key there was refused, or a key of it a few
  // milliseconds off — which the band did not show at the head — was taken too.
  it('takes off the keys standing at the head alone, a key beside it on another track kept', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    let serial = 0
    const ids = () => `t${++serial}`
    const moved = ensureTrack(emptySequence('custom', null), lens, { property: 'transform' }, ids)
    const lensed = ensureTrack(moved.sequence, lens, CAMERA_FOV, ids)
    const atHead = setKeys(lensed.sequence, moved.trackId, SECOND, [1])
    const film = setKeys(atHead, lensed.trackId, SECOND + 10_000, [40])
    sequenceDocuments.hold(PATH, film)
    patchSequenceEditorView(PATH, { playhead: SECOND })
    const row = sequenceRows(film, () => 'Lens', new Set()).find(
      (one): one is BindingRow => one.kind === 'binding',
    )
    if (!row) throw new Error('No line for the binding')
    render(<SequenceHeadersKey path={PATH} row={row} name="Lens" />)

    fireEvent.click(screen.getByRole('button', { name: 'Retirer la clé de Lens' }))

    await vi.waitFor(() => {
      const [transform, fov] = sequenceDocuments.held(PATH).value.bindings[0]?.tracks ?? []
      expect(transform?.channels[0]?.keys).toEqual([])
      expect(fov?.channels[0]?.keys.map(key => key.time)).toEqual([SECOND + 10_000])
    })
  })

  // A line drawn while a key stood at the head, the key since moved: the click sent no key, and
  // was refused « No key given ».
  it('sends nothing from a line whose key at the head is gone', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    let serial = 0
    const moved = ensureTrack(
      emptySequence('custom', null),
      lens,
      { property: 'transform' },
      () => `t${++serial}`,
    )
    const film = setKeys(moved.sequence, moved.trackId, 2 * SECOND, [1])
    sequenceDocuments.hold(PATH, film)
    patchSequenceEditorView(PATH, { playhead: SECOND })
    const row = sequenceRows(film, () => 'Lens', new Set()).find(
      (one): one is BindingRow => one.kind === 'binding',
    )
    if (!row) throw new Error('No line for the binding')
    const seen: ActionEvent[] = []
    const stop = onAction(event => seen.push(event))
    const { rerender } = render(
      <SequenceHeadersKey path={PATH} row={{ ...row, keys: [SECOND] }} name="Lens" />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Retirer la clé de Lens' }))
    // A key truly at the head taken off after it: what the stale click sent has answered by then.
    patchSequenceEditorView(PATH, { playhead: 2 * SECOND })
    rerender(<SequenceHeadersKey path={PATH} row={row} name="Lens" />)
    fireEvent.click(screen.getByRole('button', { name: 'Retirer la clé de Lens' }))

    await vi.waitFor(() => expect(seen.some(event => event.result.ok)).toBe(true))
    stop()
    expect(seen.map(event => [event.name, event.result.ok])).toEqual([
      ['levelSequence.removeKeys', true],
    ])
  })
})
