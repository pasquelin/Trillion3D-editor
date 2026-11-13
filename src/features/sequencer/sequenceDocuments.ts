import { sequenceName, type Sequence } from '@/model/sequence'
import { sequenceOf, sequenceToOtio } from '@/model/sequenceOtio'
import type { SequenceLookup } from '@/runtime/sequenceCompose'
import { createFileDocuments } from '@/stores/fileDocuments'
import { useLevelStore } from '@/stores/level'

/** A camera's name for the clip another application lists: its binding's, the scene's, its id. */
function cameraNameIn(sequence: Sequence) {
  return (actorId: string): string =>
    sequence.bindings.find(binding => binding.actorId === actorId)?.name ??
    useLevelStore.getState().level?.actors.find(actor => actor.id === actorId)?.name ??
    actorId
}

/**
 * The Level Sequences the editor holds, by path: what the Sequencer shows — the trail it went down
 * kept with its unsaved work — and what `levelSequence.*` edits. Held as the editor reads them,
 * written as OpenTimelineIO.
 */
export const sequenceDocuments = createFileDocuments<Sequence>({
  parse: sequenceOf,
  write: (path, sequence) =>
    sequenceToOtio(sequence, { name: sequenceName(path), cameraName: cameraNameIn(sequence) }),
})

/**
 * A sequence as the editor holds it — unsaved edits included, as play mode takes them
 * (`projectDocuments.ts`) — or as its file says once read; null before it is read.
 */
export const heldSequence: SequenceLookup = path => sequenceDocuments.entryOf(path)?.value ?? null
