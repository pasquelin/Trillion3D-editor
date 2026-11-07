import { z } from 'zod'
import { dbGet, dbUpdate, STORES } from '@/vfs/database'

const KEY = 'ai.jobs'

/**
 * What is kept of a job so that closing the tab does not lose it. The status and the progress are
 * deliberately absent — they are whatever the API says on the next poll.
 */
const Persisted = z.array(
  z.object({
    id: z.string(),
    remoteId: z.string(),
    targetId: z.string(),
    label: z.string(),
    /** What the person wrote, which names the files once collected. */
    prompt: z.string().optional(),
    /** The account's fingerprint: a job id asked about under another key answers 404. */
    accountId: z.string(),
    /** Where its outputs go: they are collected only while that project is open. */
    projectPath: z.string(),
    /** What that project was called, for the line saying the result waits for it. */
    projectName: z.string().optional(),
    /**
     * Its files, once they landed with their lines of the index not written yet: what its project,
     * open again, is given — those lines alone, never a second download.
     */
    landed: z.array(z.object({ assetId: z.string(), path: z.string() })).optional(),
    createdAt: z.string(),
  }),
)

export type PersistedJob = z.infer<typeof Persisted>[number]

const parsed = (stored: unknown): PersistedJob[] => {
  const notes = Persisted.safeParse(stored)
  return notes.success ? notes.data : []
}

/**
 * The notes a save leaves: those of the `handled` jobs replaced with `unfinished` — one job's per
 * save — and every other kept: another tab's, and those it dropped.
 */
export const mergeNotes = (
  stored: readonly PersistedJob[],
  unfinished: readonly PersistedJob[],
  handled: readonly string[],
): PersistedJob[] => [...stored.filter(job => !handled.includes(job.id)), ...unfinished]

/**
 * The notes of unfinished generations, in this browser's IndexedDB: a tab closed mid-generation
 * picks the job up on its next start — the generation is paid for, and its output is collected
 * into the project it was asked for. ADS keeps the same notes in `userData/jobs.json`.
 */
type JobStore = {
  read: () => Promise<PersistedJob[]>
  /** Writes what a save leaves of the notes (`mergeNotes`). */
  write: (unfinished: readonly PersistedJob[], handled: readonly string[]) => Promise<void>
}

export function createJobStore(): JobStore {
  return {
    read: async () => parsed(await dbGet(STORES.settings, KEY)),
    // One transaction per write: two settles in a row, or two tabs, never race their edits.
    write: async (unfinished, handled) => {
      await dbUpdate(STORES.settings, KEY, stored =>
        mergeNotes(parsed(stored), unfinished, handled),
      )
    },
  }
}
