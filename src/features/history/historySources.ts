import { useMemo, useSyncExternalStore } from 'react'
import { DOCUMENT_KIND_SPECS, type DocumentHistory } from '@/features/document/documentKinds'
import {
  DOCUMENT_KINDS,
  documentIdParts,
  useFrontDocument,
  type DocumentKind,
} from '@/features/shell/documents'
import { clearLevelHistory, jumpLevelHistory, useLevelStore } from '@/stores/level'
import { normalizePath } from '@/vfs/types'
import { nameTop, type HistoryLike } from './historyLabels'

/**
 * Every undo history the editor keeps — the scene's, and one per open document of each kind that
 * has its own (`documentKinds.ts`) — read through one shape, so the Undo History lists and jumps
 * in whichever is in front: the steps of the editor in hand.
 */

/** A kind of document with a history per file, and that history's store and moves. */
type Family = { kind: DocumentKind } & DocumentHistory

const FAMILIES: readonly Family[] = DOCUMENT_KINDS.flatMap(kind => {
  const { history } = DOCUMENT_KIND_SPECS[kind]
  return history ? [{ kind, ...history }] : []
})

/** Names the steps of every history from the first edit on, whether or not the panel is open. */
export function nameAllSteps(): void {
  useLevelStore.subscribe((state, previous) =>
    nameTop(state.history, previous.history, state.level ?? undefined),
  )
  for (const { store } of FAMILIES)
    store.subscribe((state, previous) => {
      for (const [path, entry] of Object.entries(state.entries))
        nameTop(entry.history, previous.entries[path]?.history)
    })
}

/** The history the panel and the actions work on: what it is, and the two moves it offers. */
export type HistorySource = {
  kind: DocumentKind
  /** The scene's file, or the document's: what the actions name it by. */
  path: string | null
  history: HistoryLike
  jump: (applied: number) => boolean
  clear: () => void
}

function levelSource(): HistorySource | null {
  const { level, history, path } = useLevelStore.getState()
  if (!level) return null
  return { kind: 'level', path, history, jump: jumpLevelHistory, clear: clearLevelHistory }
}

function familySource(family: Family, path: string): HistorySource | null {
  const history = family.store.getState().entries[path]?.history
  if (!history) return null
  return {
    kind: family.kind,
    path,
    history,
    jump: applied => family.jump(path, applied),
    clear: () => family.clear(path),
  }
}

/** The document in front with a history of its own; the scene for any other tab. */
function frontSource(): HistorySource | null {
  const front = documentIdParts(useFrontDocument.getState().id)
  const family = FAMILIES.find(one => one.kind === front?.kind)
  const held = family && front?.path ? familySource(family, front.path) : null
  return held ?? levelSource()
}

/**
 * The history of `path` — the scene's file or an open document's — or of what is in front when
 * none is named. Refused, naming why, when that file holds no history.
 */
export function historySource(path?: string): HistorySource {
  if (path === undefined) {
    const front = frontSource()
    if (!front) throw new Error('No scene or document with an undo history is open')
    return front
  }
  const clean = normalizePath(path)
  const level = levelSource()
  if (level && level.path === clean) return level
  for (const family of FAMILIES) {
    const held = familySource(family, clean)
    if (held) return held
  }
  throw new Error(`${clean} is not open: only the scene and open documents keep an undo history`)
}

const subscribeAll = (listener: () => void): (() => void) => {
  const stops = [
    useLevelStore.subscribe(listener),
    useFrontDocument.subscribe(listener),
    ...FAMILIES.map(family => family.store.subscribe(listener)),
  ]
  return () => stops.forEach(stop => stop())
}

/** The history in front, read again whenever it or the front moves. */
export function useFrontHistory(): HistorySource | null {
  // The history value itself is the snapshot: the same object until a step changes it.
  const history = useSyncExternalStore(subscribeAll, () => frontSource()?.history ?? null)
  const front = useFrontDocument(state => state.id)
  const levelPath = useLevelStore(state => state.path)
  // `history`, `front` and `levelPath` are what `frontSource` answers from.
  return useMemo(() => (history ? frontSource() : null), [history, front, levelPath])
}
