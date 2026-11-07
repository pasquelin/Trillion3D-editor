import { readStoredJson, writeStored } from '@/helpers/storage'
import { projectFs, useProjectStore } from '@/stores/project'
import { dropTab } from './Document/closeTab'
import { documentIdParts, openDocument, openDocumentIds } from './documents'

/**
 * The documents open beside the level, kept per project so a reload opens them again, in the
 * order they stood — as ADS reopens the tabs of its window. Written as the page goes away, and as
 * another project takes its place: its tabs go then, and it would be remembered empty after.
 */

const keyOf = (projectId: string) => `trillion3d.openDocuments.${projectId}`

/** The tabs beside the level, which is the one tab a project change keeps: it follows the level. */
const fileTabs = () => openDocumentIds().filter(id => documentIdParts(id)?.kind !== 'level')

/**
 * The visit under way: its project, and whether its remembered tabs are back. Until they are, what
 * is open is not what it remembers: written then, a reload during a long level load would forget
 * them.
 */
let visit: { projectId: string; back: boolean } | null = null

function keep(projectId: string): void {
  if (visit?.projectId === projectId && visit.back)
    writeStored(keyOf(projectId), JSON.stringify(fileTabs()))
}

function remember(): void {
  const projectId = useProjectStore.getState().project?.id
  if (projectId) keep(projectId)
}

/**
 * Another project opened, or none: the tabs of the one left go, and wait in its memory. Its files
 * are not in the next project, where a tab would read them for ever. What they held unsaved was
 * settled before leaving (`settleLeaving`). The answer stops listening.
 */
export function closeTabsOfLeftProject(): () => void {
  return useProjectStore.subscribe((state, previous) => {
    const left = previous.project?.id
    if (!left || state.project?.id === left) return
    keep(left)
    visit = null
    for (const id of fileTabs()) dropTab(id)
  })
}

/** For the page's life: what is open as it goes away is what the next visit reopens. */
export function startDocumentsMemory(): void {
  window.addEventListener('pagehide', remember)
  closeTabsOfLeftProject()
}

/**
 * The project's documents of the last visit, once per visit, opened again where their files still
 * stand.
 */
export async function reopenDocuments(projectId: string): Promise<void> {
  if (visit?.projectId === projectId) return
  const current = { projectId, back: false }
  visit = current
  const stored = readStoredJson(keyOf(projectId))
  const here = () => useProjectStore.getState().project?.id === projectId
  for (const id of Array.isArray(stored) ? stored : []) {
    // Left meanwhile: what remains to reopen waits in its memory for the next visit.
    if (!here()) return
    const parts = typeof id === 'string' ? documentIdParts(id) : null
    if (!parts?.path || parts.kind === 'level') continue
    const entry = await projectFs()
      .stat(parts.path)
      .catch(() => null)
    if (entry?.kind === 'file' && here()) openDocument(parts.kind, parts.path)
  }
  if (here()) current.back = true
}
