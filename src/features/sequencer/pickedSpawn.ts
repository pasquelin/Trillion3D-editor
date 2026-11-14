import { act } from '@/core/actions/registry'
import type { Actor } from '@/model/level'
import type { Sequence, SequenceBinding } from '@/model/sequence'
import { sequencerViewOf, useSequencer, useSequencerView } from '@/stores/sequencer'
import { heldSequence, sequenceDocuments } from './sequenceDocuments'

/** The binding of `sequence` that carries the actor `id` (a spawnable); null for any other. */
export const bindingCarrying = (sequence: Sequence | null, id: string): SequenceBinding | null =>
  sequence?.bindings.find(binding => binding.spawn?.id === id) ?? null

/** The actor `id` `sequence` carries itself (a spawnable), its template; null for any other. */
export const carriedIn = (sequence: Sequence | null, id: string): Actor | null =>
  bindingCarrying(sequence, id)?.spawn ?? null

/** `carriedIn` the sequence `path`, as the editor holds it now. */
export const carriedBy = (path: string, id: string): Actor | null =>
  carriedIn(heldSequence(path), id)

/**
 * The actor of its own the sequence `path` has picked (`levelSequence.selectSpawn`), its template
 * as the sequence holds it now — what Details edits —; null for none, or one it carries no more.
 */
export function usePickedSpawn(path: string | null): Actor | null {
  const picked = useSequencerView(path ?? '', view => view.spawnPicked)
  return sequenceDocuments.useEntries(state =>
    path && picked ? carriedIn(state.entries[path]?.value ?? null, picked) : null,
  )
}

/** `usePickedSpawn`, read once: what an action takes unless told. */
export function pickedSpawnOf(path: string): Actor | null {
  const picked = sequencerViewOf(path).spawnPicked
  return picked ? carriedBy(path, picked) : null
}

/**
 * A click on a stand-in in the view of a sequence's tab (`ViewportEvents.onPickSpawn`): the actor
 * the sequence previewed there carries, picked; false for another's — a sub-sequence's, its own
 * sequence's to edit —, which is empty space.
 */
export function pickSpawnAt(id: string): boolean {
  const path = useSequencer.getState().previewing
  if (!path || !carriedBy(path, id)) return false
  act('levelSequence.selectSpawn', { path, actorId: id }, 'ui')
  return true
}
