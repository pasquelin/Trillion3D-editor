import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { useFilesSettled } from '@/hooks/useFilesSettled'
import { SEQUENCE_EXTENSION, type Sequence } from '@/model/sequence'
import { projectFiles } from '@/project/untilFilesChange'

const isSequence = (path: string) => path.toLowerCase().endsWith(SEQUENCE_EXTENSION)

/** The actors a sequence carries, each id followed by its name. */
const carriedIn = (sequence: Sequence): string[] =>
  sequence.bindings.flatMap(({ spawn }) => (spawn ? [spawn.id, spawn.name] : []))

const byId = (flat: readonly string[]): Map<string, string> =>
  new Map(flat.flatMap((id, at) => (at % 2 ? [] : [[id, flat[at + 1] ?? '']])))

/**
 * The names of those of `ids` a sequence of the project carries, no scene holding them: read in the
 * sequences the editor holds, else in the files, looked through only while one is still not found.
 */
export function useCarriedNames(ids: readonly string[]): ReadonlyMap<string, string> {
  const held = byId(
    sequenceDocuments.useEntries(
      useShallow(state =>
        ids.length === 0
          ? []
          : Object.values(state.entries).flatMap(entry => carriedIn(entry.value)),
      ),
    ),
  )
  const [read, setRead] = useState<ReadonlyMap<string, string>>(new Map())
  const missing = ids.filter(id => !held.has(id)).join()
  useFilesSettled(
    async (fs, alive) => {
      if (!missing) return
      const paths = (await projectFiles(fs)).map(file => file.path).filter(isSequence)
      const found = await Promise.all(
        // One that cannot be read names nobody.
        paths.map(path => sequenceDocuments.peek(path).then(carriedIn, () => [])),
      )
      if (alive()) setRead(byId(found.flat()))
    },
    [missing],
    // A folder of sequences moved or taken away is told by its own path alone.
    change => isSequence(change.path) || change.kind !== 'write',
  )
  return new Map([...read, ...held])
}
