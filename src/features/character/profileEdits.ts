import { create } from 'zustand'
import { currentEditGesture } from '@/core/gesture'
import { emptyHistory, run, runCoalescing, type Command, type History } from '@/core/history'
import { createKeyedHistory } from '@/core/historySteps'
import { noteMotionFileWritten } from '@/features/animation/motionFiles'
import { sameValues } from '@/helpers/objects'
import { withoutKey } from '@shared/collections'
import { editJsonFile, readJsonFile } from '@/project/jsonFile'
import {
  PROFILES_FILE,
  profileForBones,
  profilesOf,
  signatureOf,
  type RetargetProfile,
} from '@/runtime/animation/retargetProfile'
import type { MotionBone } from '@/runtime/animation/motion'

/**
 * The skeleton profiles a character's tab corrects, with their undo history — the drafts ADS's
 * retarget window holds (`useRetargetWorkspace`'s source and target profiles) until « Appliquer »
 * files them (`confirmedProfiles`). By signature: two motions of one rig share one correction, and
 * a skeleton both shown and played (the same rig on both sides) is described once. Saved, they
 * join the project's (`PROFILES_FILE`), which the transfer reads in play and in the exported game.
 */

/** Every skeleton this tab corrected, by signature. */
type ProfileEdits = Readonly<Record<string, RetargetProfile>>

type EditsEntry = {
  edits: ProfileEdits
  history: History<ProfileEdits>
  /**
   * What the project's file held of this tab when it was last saved. Compared by value rather than
   * by the history's mark: the history also holds steps that are no profile (`pushCharacterStep`),
   * and a notify written into a motion leaves the corrections as saved as they were.
   */
  savedEdits: ProfileEdits
}

const fresh = (): EditsEntry => ({ edits: {}, history: emptyHistory(), savedEdits: {} })

export const useProfileEdits = create<{ entries: Record<string, EditsEntry> }>(() => ({
  entries: {},
}))

const entryOf = (manifest: string): EditsEntry =>
  useProfileEdits.getState().entries[manifest] ?? fresh()

function put(manifest: string, entry: EditsEntry): void {
  useProfileEdits.setState(state => ({ entries: { ...state.entries, [manifest]: entry } }))
}

/** The project's saved profiles, read once and again after each save. */
export const useSavedProfiles = create<{ saved: ReadonlyMap<string, RetargetProfile> }>(() => ({
  saved: new Map(),
}))

/** Reads the project's profiles file; none when the project has not saved one yet. */
export async function readSavedProfiles(): Promise<ReadonlyMap<string, RetargetProfile>> {
  const file = await readJsonFile(PROFILES_FILE)
  const saved = file === undefined ? new Map<string, RetargetProfile>() : profilesOf(file)
  useSavedProfiles.setState({ saved })
  return saved
}

/** The field gesture each tab's last entry was pushed in: its steps are one ⌘Z, as in ADS. */
const gestures = new Map<string, number | null>()

/** One step of a tab's history, merged into the last one when the same field gesture made both. */
function pushed(manifest: string, command: Command<ProfileEdits>): boolean {
  const entry = entryOf(manifest)
  const gesture = currentEditGesture()
  const merging = gesture !== null && gestures.get(manifest) === gesture
  const [edits, history] = (merging ? runCoalescing : run)(entry.edits, entry.history, command)
  if (history === entry.history) return false
  gestures.set(manifest, gesture)
  put(manifest, { ...entry, edits, history })
  return true
}

/**
 * A step of the tab's history that lives outside the profiles — a notify written into a motion
 * file: the tab keeps one undo history for both, so ⌘Z in the tab undoes whichever came
 * last. Leaves the corrections, and whether they are saved, as they are.
 */
export function pushCharacterStep(
  manifest: string,
  id: string,
  effect: { apply: () => void; revert: () => void },
): void {
  pushed(manifest, {
    id,
    apply: state => {
      effect.apply()
      return state
    },
    revert: state => {
      effect.revert()
      return state
    },
  })
}

/** The steps pushed under an id starting with `prefix`, gone; the others stay as they are. */
export function dropCharacterSteps(manifest: string, prefix: string): void {
  const entry = useProfileEdits.getState().entries[manifest]
  if (!entry) return
  const stays = (command: Command<ProfileEdits>) => !command.id.startsWith(prefix)
  const { past, future } = entry.history
  put(manifest, {
    ...entry,
    history: { ...entry.history, past: past.filter(stays), future: future.filter(stays) },
  })
}

/** ⌘Z, ⇧⌘Z, the jump and « Discard History » of a tab that holds corrections. */
const steps = createKeyedHistory<string, ProfileEdits>(
  manifest => {
    const entry = useProfileEdits.getState().entries[manifest]
    return entry ? { state: entry.edits, history: entry.history } : null
  },
  (manifest, edits, history) => put(manifest, { ...entryOf(manifest), edits, history }),
)

export const profileEdits = {
  /** What a skeleton is retargeted by: this tab's correction, else the saved one, else its names. */
  profileOf(manifest: string, bones: readonly MotionBone[]): RetargetProfile {
    return (
      entryOf(manifest).edits[signatureOf(bones)] ??
      profileForBones(bones, useSavedProfiles.getState().saved)
    )
  },

  isDirty(manifest: string): boolean {
    const entry = useProfileEdits.getState().entries[manifest]
    return entry !== undefined && !sameValues(entry.edits, entry.savedEdits)
  },

  /** One undoable step: skeletons' profiles replaced. Profiles equal to those held are none. */
  change(manifest: string, profiles: readonly RetargetProfile[], id: string): boolean {
    const entry = entryOf(manifest)
    const previous = entry.edits
    const next: ProfileEdits = {
      ...previous,
      ...Object.fromEntries(profiles.map(profile => [profile.signature, profile])),
    }
    return pushed(manifest, {
      id,
      apply: () => next,
      revert: () => previous,
      refuses: state => profiles.every(profile => sameValues(state[profile.signature], profile)),
    })
  },

  undo: steps.undo,
  redo: steps.redo,
  /** The Undo History's jump: undone or redone until `applied` steps stand, in one write. */
  jump: steps.jump,
  /** « Discard History »: the edits stay, and so does whether they are saved. */
  clearHistory: steps.clear,

  /** What the tab holds of `from`, corrections and history, its file having moved. */
  move(from: string, to: string): void {
    useProfileEdits.setState(state => {
      const entry = state.entries[from]
      return entry ? { entries: { ...withoutKey(state.entries, from), [to]: entry } } : state
    })
  },

  /** A close's « Don't save »: the tab's corrections go, the saved ones stay. */
  forget(manifest: string): void {
    useProfileEdits.setState(state => ({ entries: withoutKey(state.entries, manifest) }))
  },

  /**
   * Files every correction of the tab among the project's, by signature — what replaces a saved
   * one of the same skeleton —, each named after what it was read from when it has no name yet,
   * and tells the models playing a motion to read their clips again.
   */
  async save(
    manifest: string,
    providers: Readonly<Record<string, string>> = {},
  ): Promise<{ path: string; signatures: string[] }> {
    const entry = entryOf(manifest)
    // Over the file as the last save left it: two tabs saved together both land.
    await editJsonFile(
      PROFILES_FILE,
      current => {
        const saved = profilesOf(current)
        for (const profile of Object.values(entry.edits)) {
          const provider = profile.provider ?? providers[profile.signature]
          saved.set(profile.signature, provider ? { ...profile, provider } : profile)
        }
        return Object.fromEntries(saved)
      },
      { written: file => useSavedProfiles.setState({ saved: profilesOf(file) }) },
    )
    put(manifest, { ...entryOf(manifest), savedEdits: entry.edits })
    noteMotionFileWritten(PROFILES_FILE)
    return { path: PROFILES_FILE, signatures: Object.keys(entry.edits) }
  },
}
