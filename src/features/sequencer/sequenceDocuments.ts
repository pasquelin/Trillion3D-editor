import type { Sequence } from '@/model/sequence'
import { sequenceOf } from '@/model/sequenceFile'
import type { SequenceLookup } from '@/runtime/sequenceCompose'
import { createFileDocuments } from '@/stores/fileDocuments'

/**
 * The Level Sequences the editor holds, by path: what the Sequencer shows — the trail it went down
 * kept with its unsaved work — and what `levelSequence.*` edits. Held as their `.seq.json` says,
 * and written so.
 */
export const sequenceDocuments = createFileDocuments<Sequence>({ parse: sequenceOf })

/**
 * A sequence as the editor holds it — unsaved edits included, as play mode takes them
 * (`projectDocuments.ts`) — or as its file says once read; null before it is read.
 */
export const heldSequence: SequenceLookup = path => sequenceDocuments.entryOf(path)?.value ?? null
