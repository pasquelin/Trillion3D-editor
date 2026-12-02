import { readStored, readStoredJson, writeStored } from '@/helpers/storage'
import { projectModules } from '@/engine/openProjectModules'
import { moduleOn } from '@/engine/projectModules'
import { DOCUMENT_KIND_SPECS, documentFileOf } from '@/features/document/documentKinds'
import { isScenePath } from '@/model/project'
import { rememberScene } from '@/project/lastScene'
import { scenePathOf, useLevelStore } from '@/stores/level'
import { projectFs, useProjectStore } from '@/stores/project'
import { dropTab } from './Document/closeTab'
import {
  documentId,
  documentIdParts,
  openDocumentBehind,
  openDocumentIds,
  showDocumentTab,
  useFrontDocument,
} from './documents'
import { pruneRecentDocuments, startRecentDocuments } from './recentDocuments'

/**
 * The documents open beside the level, kept per project so a reload opens them again, in the
 * order they stood — as ADS reopens the tabs of its window. Written as the page goes away, and as
 * another project takes its place: its tabs go then, and it would be remembered empty after.
 */

const keyOf = (projectId: string) => `trillion3d.openDocuments.${projectId}`
const frontKeyOf = (projectId: string) => `${keyOf(projectId)}.front`

/** The tabs beside the level, which is the one tab a project change keeps: it follows the level. */
const fileTabs = () => openDocumentIds().filter(id => documentIdParts(id)?.kind !== 'level')

/**
 * The visit under way: its project, and whether its remembered tabs are back. Until they are, what
 * is open is not what it remembers: written then, a reload during a long level load would forget
 * them.
 */
let visit: { projectId: string; back: boolean } | null = null

function keep(projectId: string): void {
  if (visit?.projectId !== projectId || !visit.back) return
  writeStored(keyOf(projectId), JSON.stringify(fileTabs()))
  writeStored(frontKeyOf(projectId), useFrontDocument.getState().id)
}

function remember(): void {
  const projectId = useProjectStore.getState().project?.id
  if (projectId) keep(projectId)
}

/**
 * Another project opened, or none: the tabs of the one left go, and wait in its memory. Its files
 * are not in the next project, where a tab would read them for ever. What they held unsaved was
 * settled before leaving (`settleLeaving`). The one opened has its recent documents pruned there
 * and then (`pruneRecentDocuments`): its files settled, no move of the editor's begun yet, whether
 * a scene of it opens after or none does. The answer stops listening.
 */
export function followProjectChange(): () => void {
  return useProjectStore.subscribe((state, previous) => {
    const left = previous.project?.id
    const entered = state.project?.id
    if (entered === left) return
    if (entered && state.fs) void pruneRecentDocuments(state.fs, entered)
    if (!left) return
    keep(left)
    visit = null
    for (const id of fileTabs()) dropTab(id)
  })
}

/** For the page's life: what is open as it goes away is what the next visit reopens. */
export function startDocumentsMemory(): void {
  window.addEventListener('pagehide', remember)
  followProjectChange()
  rememberOpenScene()
  startRecentDocuments()
}

/**
 * The scene open in each project, remembered as it changes — opened, made, saved as, renamed —,
 * so the editor opens the project on it again (`project/lastScene.ts`). A model open as a scene is
 * not one.
 */
function rememberOpenScene(): void {
  let last: string | null = null
  useLevelStore.subscribe(state => {
    // Every edit passes here: only a scene opened or renamed goes further. Another project's comes
    // after none at all, its predecessor closed first.
    const path = scenePathOf(state)
    if (path === last) return
    last = path
    const projectId = useProjectStore.getState().project?.id
    if (path && projectId && isScenePath(path)) rememberScene(projectId, path)
  })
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
  // What may stand in front without anyone having chosen it: what stood there, the scene's own tab
  // coming up beside this, the first tab laid in a centre that had none. Anything else is a choice.
  const nobodyChose = new Set([useFrontDocument.getState().id, 'level'])
  for (const id of Array.isArray(stored) ? stored : []) {
    // Left meanwhile: what remains to reopen waits in its memory for the next visit.
    if (!here()) return
    const parts = typeof id === 'string' ? documentIdParts(id) : null
    if (!parts?.path || parts.kind === 'level') continue
    // A tab of a module the project switched off meanwhile stays closed, its file kept.
    if (!moduleOn(projectModules(), DOCUMENT_KIND_SPECS[parts.kind].module)) continue
    // A document held in another file (an image a model carries) stands as long as that file does.
    const entry = await projectFs()
      .stat(documentFileOf(parts.kind, parts.path))
      .catch(() => null)
    if (entry?.kind !== 'file' || !here()) continue
    openDocumentBehind(parts.kind, parts.path)
    nobodyChose.add(documentId(parts.kind, parts.path))
  }
  if (!here()) return
  current.back = true
  // The front tab kept under a former name is shown under its current one, as the tabs above.
  const kept = readStored(frontKeyOf(projectId))
  const parts = documentIdParts(kept)
  const front = parts?.path ? documentId(parts.kind, parts.path) : kept
  if (front && nobodyChose.has(useFrontDocument.getState().id)) showDocumentTab(front)
}
