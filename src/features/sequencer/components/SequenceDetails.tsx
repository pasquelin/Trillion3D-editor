import { keyRefParts, pickedIds, type ClipKind } from '@/engines/timeline/sequenceBandRows'
import { useFrontPath } from '@/features/shell/documents'
import { sectionById } from '@/model/sequenceEdits'
import { useBandPicks } from '../bandPicks'
import { sequenceDocuments } from '../sequenceDocuments'
import { SequenceSettingsAim, useAimedBinding } from './Sequence/Settings/SequenceSettingsAim'
import { SequenceSettingsAnimation } from './Sequence/Settings/SequenceSettingsAnimation'
import { SequenceSettingsAudio } from './Sequence/Settings/SequenceSettingsAudio'
import { SequenceSettingsCut } from './Sequence/Settings/SequenceSettingsCut'
import { SequenceSettingsEvent } from './Sequence/Settings/SequenceSettingsEvent'
import { SequenceSettingsKey } from './Sequence/Settings/SequenceSettingsKey'
import { SequenceSettingsPlayback } from './Sequence/Settings/SequenceSettingsPlayback'
import { SequenceSettingsSub } from './Sequence/Settings/SequenceSettingsSub'

/** The sequence the Details panel answers for: the one in front, once it is read. */
export function useSequenceDetails(): string | null {
  const path = useFrontPath('levelSequence')
  const read = sequenceDocuments.useEntries(
    state => path !== null && state.entries[path] !== undefined,
  )
  return read ? path : null
}

/**
 * The Details panel on a Level Sequence: whatever is picked on the band — a key, a cut, an event, a
 * sound, a sub-sequence, an animation section — each in its own section, what the reader came for,
 * then the aim of the camera picked, then the playback; every change an action an agent could run
 * as well.
 */
export function SequenceDetails({ path }: { path: string }) {
  const sequence = sequenceDocuments.useEntries(state => state.entries[path]?.value)
  const selected = useBandPicks(path, sequence ?? null)
  const aimed = useAimedBinding(path, sequence ?? null)
  if (!sequence) return null

  const keys = selected.flatMap(id => keyRefParts(id) ?? [])
  /** The first of these the band has picked. */
  const pickedIn = <T extends { id: string }>(items: readonly T[], kind: ClipKind) => {
    const ids = new Set(pickedIds(selected, kind))
    return items.find(one => ids.has(one.id))
  }
  const cut = pickedIn(sequence.cuts, 'cut')
  const event = pickedIn(sequence.events, 'event')
  const sound = pickedIn(sequence.audio, 'audio')
  const sub = pickedIn(sequence.subs, 'sub')
  const picked = pickedIds(selected, 'anim')[0]
  const section = picked ? sectionById(sequence, picked) : null

  return (
    <>
      {keys.length > 0 && <SequenceSettingsKey path={path} sequence={sequence} keys={keys} />}
      {cut && <SequenceSettingsCut path={path} sequence={sequence} cut={cut} />}
      {event && <SequenceSettingsEvent path={path} event={event} />}
      {sound && <SequenceSettingsAudio path={path} sound={sound} />}
      {sub && <SequenceSettingsSub path={path} sub={sub} />}
      {section && <SequenceSettingsAnimation path={path} found={section} />}
      {aimed && <SequenceSettingsAim path={path} sequence={sequence} binding={aimed} />}
      <SequenceSettingsPlayback path={path} sequence={sequence} />
    </>
  )
}
