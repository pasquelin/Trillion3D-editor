import { orElse } from '@shared/promises'
import { i18n } from '@/i18n/i18n'
import { SEQUENCE_EXTENSION, type Sequence } from '@/model/sequence'
import { legacyPlaybackOf, sequenceOf } from '@/model/sequenceFile'
import {
  scenesHoldingBack,
  settleSequenceFile,
  upgradingSequence,
} from '@/project/sequenceMigration'
import type { SequenceLookup } from '@/runtime/sequenceCompose'
import { createFileDocuments } from '@/stores/fileDocuments'
import { onFileChange, onProjectChange, useProjectStore } from '@/stores/project'
import { readDocument } from '@/model/documentNames'

/**
 * A sequence file of version 1 met in the open project — written there by an import or an agent,
 * read from a folder changed outside the editor —, its playback put on a player of its scene as the
 * project's opening does (`sequenceMigration.ts`): read as this version, saving it lost it.
 */
function settle(path: string): Promise<void> {
  const { fs, project, record } = useProjectStore.getState()
  return fs
    ? settleSequenceFile(fs, path, { id: record?.id ?? '', name: project?.name ?? '' })
    : Promise.resolve()
}

/** The open project's files last read as of version 1: a save of one waits for its settlement. */
const legacy = new Set<string>()
// Another project's files at the same paths say nothing of these.
onProjectChange(() => legacy.clear())

/**
 * A file read as of version 1 is held as this version: saved before its playback went onto a
 * player, it would lose it. The save waits for its settlement, and is refused while the file is
 * still of version 1 — its scene could not take the player —, naming the scenes that held it back.
 */
async function stillLegacy(path: string): Promise<string | null> {
  if (!legacy.has(path)) return null
  await settle(path)
  const { fs } = useProjectStore.getState()
  if (fs && legacyPlaybackOf(await orElse(readDocument(fs, path), null))) {
    const scenes = scenesHoldingBack(fs, path)
    return scenes.length > 0
      ? i18n.t('sequenceEditor.legacyUnsavedScenes', { scenes: scenes.join(', ') })
      : i18n.t('sequenceEditor.legacyUnsaved')
  }
  legacy.delete(path)
  return null
}

/**
 * The Level Sequences the editor holds, by path: what the Sequence editor shows — the trail it went down
 * kept with its unsaved work — and what `levelSequence.*` edits. Held as their `.seq.json` says,
 * and written so.
 */
export const sequenceDocuments = createFileDocuments<Sequence>({
  parse: sequenceOf,
  beforeSave: stillLegacy,
  seen: (path, raw) => {
    if (!legacyPlaybackOf(raw)) return void legacy.delete(path)
    legacy.add(path)
    void settle(path)
  },
})

// A write of the family's own, or a settlement's, is of this version: there is nothing to settle
// in it. Another tab's, or one whose text says nothing of its version here (an agent's
// `files.write`, landing while a settlement writes too), is read under the settlement's lock to
// know.
onFileChange(({ kind, path }) => {
  if (kind !== 'write' || !path.toLowerCase().endsWith(SEQUENCE_EXTENSION)) return
  if (!sequenceDocuments.writing(path) && !upgradingSequence(path)) void settle(path)
})

/**
 * A sequence as the editor holds it — unsaved edits included, as play mode takes them
 * (`projectDocuments.ts`) — or as its file says once read; null before it is read.
 */
export const heldSequence: SequenceLookup = path => sequenceDocuments.entryOf(path)?.value ?? null
