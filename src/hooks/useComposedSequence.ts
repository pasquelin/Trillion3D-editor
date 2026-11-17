import { useEffect, useMemo } from 'react'
import { readSubs } from '@/features/sequenceEditor/subSequences'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import type { Sequence } from '@/model/sequence'
import { composeSequence, type ComposedSequence } from '@/runtime/sequenceCompose'

/**
 * A sequence with its sub-sequences, as their tabs hold them or their files say: composed again
 * whenever the sequence or one of its subs changes, so a shot edited in its own tab plays at
 * once in the master's preview.
 */
export function useComposedSequence(
  path: string,
  sequence: Sequence | null,
): ComposedSequence | null {
  const entries = sequenceDocuments.useEntries(state => state.entries)
  useEffect(() => {
    if (sequence) void readSubs(sequence)
  }, [sequence, entries])
  return useMemo(
    () => (sequence ? composeSequence(sequence, sub => entries[sub]?.value ?? null, [path]) : null),
    [sequence, entries, path],
  )
}
