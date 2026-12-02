import { z } from 'zod'
import { readStoredJson, writeStored } from '@/helpers/storage'

/**
 * The documents last opened in each project, most recent first, kept in this browser beside its
 * last scene (`lastScene.ts`) and its tabs: never in the project's files, so no export carries
 * them. Stored as written; what each kind means is `features/shell/recentDocuments.ts`'s.
 */
const keyOf = (projectId: string) => `trillion3d.recentDocuments.${projectId}`

const Stored = z.array(z.object({ kind: z.string(), path: z.string().min(1) }))

export type StoredRecent = z.infer<typeof Stored>[number]

/** What the browser keeps for the project; nothing for a value it cannot read. */
export function storedRecentDocuments(projectId: string): StoredRecent[] {
  const parsed = Stored.safeParse(readStoredJson(keyOf(projectId)))
  return parsed.success ? parsed.data : []
}

export const storeRecentDocuments = (projectId: string, documents: readonly StoredRecent[]): void =>
  void writeStored(keyOf(projectId), JSON.stringify(documents))

/**
 * Whether a `storage` event — another tab's write — may have changed the project's list: its key,
 * or none, the whole storage cleared.
 */
export const isRecentDocumentsKey = (key: string | null, projectId: string): boolean =>
  key === null || key === keyOf(projectId)

/** A deleted project's memory goes with it. */
export const forgetRecentDocuments = (projectId: string): void =>
  void writeStored(keyOf(projectId), null)
