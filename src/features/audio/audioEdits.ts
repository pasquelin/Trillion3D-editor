import { create } from 'zustand'
import { withoutKey } from '@shared/collections'
import { emptyHistory, markOf, run, type Command, type History } from '@/core/history'
import { createKeyedHistory } from '@/core/historySteps'
import type { AudioData } from '@/engines/audio/audioData'
import { UNTOUCHED_TAKE, type TakeEdit } from '@/engines/audio/edits'
import { forgetAllSounds, forgetSound, soundData } from '@/runtime/audio/soundBuffers'
import { projectFs, useProjectStore } from '@/stores/project'
import { projectUrl } from '@/vfs/projectUrls'

/**
 * One take per open sound file, with its own history — AI Desktop Studio's `stores/audioEdits`,
 * held by path as the editor holds its other documents, so the actions an agent calls and the tab
 * a person clicks in edit ONE take. What is stored is the chain and the bounds, never the samples
 * (`engines/audio/edits.ts`); the samples are decoded once per version of the file, beside it.
 */
type AudioEditEntry = {
  take: TakeEdit
  history: History<TakeEdit>
  /** Where the history stood when the file last held what is heard: dirty is « it moved ». */
  savedMark: Command<TakeEdit> | null
}

export const useAudioEdits = create<{ entries: Record<string, AudioEditEntry> }>(() => ({
  entries: {},
}))

const fresh = (): AudioEditEntry => ({
  take: UNTOUCHED_TAKE,
  history: emptyHistory(),
  savedMark: null,
})

const entryOf = (path: string): AudioEditEntry => useAudioEdits.getState().entries[path] ?? fresh()

/**
 * Each take's samples, by the URL they were decoded under: once a sound has been played, the cache
 * copies them out of its buffer per ask, which was a whole file per action (a region dragged too).
 */
const sources = new Map<string, { url: string; data: Promise<AudioData>; kept?: boolean }>()

function forgetSource(path: string): void {
  sources.delete(path)
  forgetSound(path)
}

// Another project's sounds are other files, whatever their paths.
useProjectStore.subscribe((state, previous) => {
  if (state.fs === previous.fs) return
  sources.clear()
  forgetAllSounds()
})

function put(path: string, entry: AudioEditEntry): void {
  useAudioEdits.setState(state => ({ entries: { ...state.entries, [path]: entry } }))
}

/** ⌘Z, ⇧⌘Z, the Undo History's jump and « Discard History » over a held take. */
const steps = createKeyedHistory<string, TakeEdit>(
  path => {
    const entry = useAudioEdits.getState().entries[path]
    return entry ? { state: entry.take, history: entry.history } : null
  },
  (path, take, history) => put(path, { ...entryOf(path), take, history }),
)

export const audioEdits = {
  /** The take as edited, unsaved steps included; an untouched one for a file never opened. */
  takeOf: (path: string): TakeEdit => entryOf(path).take,

  held: (path: string): boolean => path in useAudioEdits.getState().entries,

  /** Laid down untouched the first time a tab or an action reaches the file. */
  hold(path: string): void {
    if (!audioEdits.held(path)) put(path, fresh())
  },

  /** Where the take's history stands: compared across a write, it tells the edits made meanwhile. */
  versionOf: (path: string): Command<TakeEdit> | null => markOf(entryOf(path).history),

  isDirty(path: string): boolean {
    const entry = useAudioEdits.getState().entries[path]
    return entry !== undefined && markOf(entry.history) !== entry.savedMark
  },

  /** One step of the take's history; a step that changes nothing is none. Answers whether it ran. */
  run(path: string, command: Command<TakeEdit>): boolean {
    const entry = entryOf(path)
    const [take, history] = run(entry.take, entry.history, command)
    if (history === entry.history) return false
    put(path, { ...entry, take, history })
    return true
  },

  /** The take written back out of the history — a region dragged, an A/B pressed. */
  replace(path: string, take: TakeEdit): void {
    put(path, { ...entryOf(path), take })
  },

  undo: steps.undo,
  redo: steps.redo,
  /** The Undo History's jump: undone or redone until `applied` steps stand, in one write. */
  jump: steps.jump,
  /** « Discard History »: the take stays as heard, and so does whether it is modified. */
  clearHistory: steps.clear,

  /**
   * What « Appliquer » leaves behind once the file holds the chain: the chain has to go, or a
   * replay over the new bytes would lay every fade and gain down a second time; and the history
   * with it, which would describe a take the file no longer holds — ADS's `applied()`.
   */
  applied(path: string): void {
    put(path, fresh())
    forgetSource(path)
  },

  /**
   * The samples a take's chain is laid on, kept past a write that did not take the whole chain:
   * the file holds part of it now, and read again it would have that part laid twice. Let go with
   * the take (`applied`, `forget`).
   */
  keepSource(path: string, data: AudioData): void {
    sources.set(path, { url: projectUrl(path), data: Promise.resolve(data), kept: true })
  },

  /** The edits thrown away: the file is read again the next time it is opened. */
  forget(path: string): void {
    useAudioEdits.setState(state => ({ entries: withoutKey(state.entries, path) }))
    forgetSource(path)
  },

  /** What is held of `from` — the take and its history — taken to `to`, its file having moved. */
  move(from: string, to: string): void {
    const entry = useAudioEdits.getState().entries[from]
    const kept = sources.get(from)
    audioEdits.forget(from)
    if (entry) put(to, entry)
    if (kept?.kept) sources.set(to, kept)
  },

  paths: (): string[] => Object.keys(useAudioEdits.getState().entries),

  /**
   * The file's samples, decoded once for this version of it, by the page's one decoder and cache
   * (`soundBuffers.ts`), under the URL the viewport and the sequences play it from: one decode for
   * all of them. Shared by the tab and the actions; a caller that hands them to a worker gives it
   * a copy, the worker taking what it is given.
   */
  source(path: string): Promise<AudioData> {
    const url = projectUrl(path)
    const known = sources.get(path)
    if (known && (known.kept || known.url === url)) return known.data
    const data = soundData(url, () => projectFs().read(path))
    sources.set(path, { url, data })
    data.catch(() => {
      if (sources.get(path)?.data === data) sources.delete(path)
    })
    return data
  },
}
