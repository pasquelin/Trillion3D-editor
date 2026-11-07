import type { Sequence } from '@/model/sequence'
import { untilFilesChange } from '@/project/untilFilesChange'
import { composeSequence, unreadSubs, type ComposedSequence } from '@/runtime/sequenceCompose'
import { useProjectStore } from '@/stores/project'
import { heldSequence, sequenceDocuments } from './sequenceDocuments'

/**
 * The files that could not be read, until a file changes. A tab asks again on every edit of any
 * open sequence, and a broken sub-sequence would be read and parsed each time.
 */
const refusedSubs = untilFilesChange(async () => new Set<string>())

/** Reads every sub-sequence `sequence` names, at any depth; one that cannot be read is left out. */
export async function readSubs(sequence: Sequence): Promise<void> {
  const { fs } = useProjectStore.getState()
  if (!fs) return
  const refused = await refusedSubs(fs)
  const tried = new Set<string>()
  for (;;) {
    const unread = unreadSubs(sequence, heldSequence).filter(
      path => !tried.has(path) && !refused.has(path),
    )
    if (unread.length === 0) return
    for (const path of unread) tried.add(path)
    await Promise.all(
      unread.map(path => sequenceDocuments.ensure(path).catch(() => refused.add(path))),
    )
  }
}

/** The sequence at `path` with its sub-sequences, read first: what an agent's evaluate reads. */
export async function composedAt(path: string, sequence: Sequence): Promise<ComposedSequence> {
  await readSubs(sequence)
  return composeSequence(sequence, heldSequence, [path])
}
