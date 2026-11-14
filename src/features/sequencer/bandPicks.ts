import { useMemo } from 'react'
import { keyRefParts, picksIn } from '@/engines/timeline/sequenceBandRows'
import type { Sequence, SequenceTrack } from '@/model/sequence'
import { trackById } from '@/model/sequenceEdits'
import {
  patchSequencerView,
  sequencerViewOf,
  useSequencer,
  useSequencerView,
} from '@/stores/sequencer'
import { heldSequence, sequenceDocuments } from './sequenceDocuments'

/** No pick: one list, so a reader that finds none holds the same one. */
const NONE: readonly string[] = []

/** The rule every reader goes by: what of `selected` `sequence` still holds (`picksIn`). */
const livePicks = (sequence: Sequence | null | undefined, selected: readonly string[]) =>
  sequence ? picksIn(sequence, selected) : NONE

/**
 * What the band of `path` has picked, as every reader of the picks reads it — Delete, the keys an
 * action takes unless told, Details, the band's paint, the tool column: the picks `sequence` still
 * holds (`picksIn`). An edit does not prune the picks: an undo, a redo, a file replaced or read
 * again may leave one naming nothing, which no reader then takes. An explicit key (S, the key tool,
 * a header's key button) picks the keys it makes; Auto Key writes back the live part of the pick it
 * found, so that an old pick of a key gone never lands on the key it makes.
 */
export const bandPicksIn = (path: string, sequence: Sequence | null): readonly string[] =>
  livePicks(sequence, sequencerViewOf(path).selected)

/**
 * Auto Key's way with the pick, before it keys `sequence`: the band of `path` keeps what of its
 * pick still names something, so that an old pick of a key gone never lands on the key it makes.
 */
export function keepLivePicks(path: string, sequence: Sequence | null): void {
  const live = bandPicksIn(path, sequence)
  if (live !== sequencerViewOf(path).selected) patchSequencerView(path, { selected: live })
}

/** `bandPicksIn` the sequence `path` as the editor holds it now. */
export const bandPicksOf = (path: string): readonly string[] =>
  bandPicksIn(path, heldSequence(path))

/** `bandPicksIn`, followed: the same list while neither the picks nor `sequence` change. */
export function useBandPicks(path: string, sequence: Sequence | null): readonly string[] {
  const selected = useSequencerView(path, view => view.selected)
  return useMemo(() => livePicks(sequence, selected), [sequence, selected])
}

/**
 * Whether the band of the sequence `path` holds a pick it still has (`bandPicksIn`), followed:
 * drawn again only when that flips, never for an edit that leaves it as it was.
 */
export function useHasBandPicks(path: string | null): boolean {
  const selected = useSequencer(state => (path ? state.views[path]?.selected : undefined) ?? NONE)
  return sequenceDocuments.useEntries(
    state => livePicks(path ? state.entries[path]?.value : null, selected).length > 0,
  )
}

/** The first key picked in `selected` whose track `sequence` still holds, by that track's id. */
function curveTrackId(sequence: Sequence, selected: readonly string[]): string | null {
  for (const ref of selected) {
    const key = keyRefParts(ref)
    if (key && trackById(sequence, key.trackId)) return key.trackId
  }
  return null
}

/**
 * The track the Curve Editor shows: that of the first picked key whose TRACK still stands — not the
 * key: a key moved there is picked again once moved, and one an undo takes back leaves its curve
 * shown rather than the editor blank and made again; a pick of a track gone is passed over.
 * Followed by its id alone: a pick that leaves the track as it was draws nothing again.
 */
export function useCurveTrack(path: string, sequence: Sequence): SequenceTrack | null {
  const trackId = useSequencerView(path, view => curveTrackId(sequence, view.selected))
  return trackId ? (trackById(sequence, trackId)?.track ?? null) : null
}
