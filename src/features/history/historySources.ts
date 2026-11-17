import { useMemo, useSyncExternalStore } from 'react'
import { canRedo, canUndo } from '@/core/history'
import { DOCUMENT_KIND_SPECS, type DocumentHistory } from '@/features/document/documentKinds'
import {
  DOCUMENT_KINDS,
  documentIdParts,
  followSequenceEditorTrail,
  useFrontDocument,
  type DocumentKind,
} from '@/features/shell/documents'
import { followAll, type Followed, type FrontVerb } from '@/features/shell/frontVerbs'
import { jointCan, SCENE_HISTORY } from '@/features/sequenceEditor/jointHistory'
import { needs } from '@/features/shell/menuRefusals'
import { meets, panelStateOf } from '@/features/shell/panels'
import { useEditorStore, type EditorMode } from '@/stores/editor'
import { clearLevelHistory, jumpLevelHistory, useLevelStore } from '@/stores/level'
import { normalizePath } from '@/vfs/types'
import { nameTop, OPERATION_TITLES, type HistoryLike, type StepTitles } from './historyLabels'

/**
 * Every undo history the editor keeps — the scene's, and one per open document of each kind that
 * has its own (`documentKinds.ts`) — read through one shape, so the Undo History lists and jumps
 * in whichever is in front: the steps of the editor in hand.
 */

/**
 * A kind of document with a history per file: that history's store, moves and step titles; `mode`
 * the one mode it answers in, beside the level's (`modeHistory`).
 */
type Family = { kind: DocumentKind; titles: StepTitles; mode?: EditorMode } & DocumentHistory

const FAMILIES: readonly Family[] = DOCUMENT_KINDS.flatMap(kind => {
  const { history, modeHistory } = DOCUMENT_KIND_SPECS[kind]
  const family = (held: DocumentHistory, mode?: EditorMode): Family => ({
    kind,
    ...held,
    mode,
    titles: { ...OPERATION_TITLES, ...held.titles },
  })
  return [
    ...(history ? [family(history)] : []),
    ...(modeHistory ? [family(modeHistory.history, modeHistory.mode)] : []),
  ]
})

/** Every store a history in front is read from: what follows one follows these. */
export const HISTORY_STORES: readonly Followed[] = [
  useLevelStore,
  useFrontDocument,
  // A mode may bring its own history in front (`modeHistory`).
  useEditorStore,
  // The sequence shown, whose history the scene's ⌘Z steps with (`jointHistory.ts`).
  { subscribe: followSequenceEditorTrail },
  ...FAMILIES.map(family => family.store),
]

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
  /** What its steps no action ran are called (`stepFacts`). */
  titles: StepTitles
  jump: (applied: number) => void
  clear: () => void
  /** What the jump waits for first (`DocumentHistory.handsOff`). */
  handsOff?: () => Promise<void>
}

function levelSource(): HistorySource | null {
  const { level, history, path } = useLevelStore.getState()
  if (!level) return null
  return {
    kind: 'level',
    path,
    history,
    titles: OPERATION_TITLES,
    jump: jumpLevelHistory,
    clear: clearLevelHistory,
  }
}

function familySource(family: Family, path: string): HistorySource | null {
  const history = family.store.getState().entries[path]?.history
  if (!history) return null
  return {
    kind: family.kind,
    path,
    history,
    titles: family.titles,
    jump: applied => family.jump(path, applied),
    clear: () => family.clear(path),
    handsOff: family.handsOff && (() => family.handsOff?.(path) ?? Promise.resolve()),
  }
}

/**
 * Which history is in front: the document's own where its kind keeps one, the scene's on the
 * level's tab, none on another — the code editor's undo is in its text, and answers for itself.
 */
function frontHistory(): { family: Family; path: string } | 'level' | null {
  const front = documentIdParts(useFrontDocument.getState().id)
  const { mode } = useEditorStore.getState()
  // A mode's own first — a model's retarget corrections in its Animation mode —, else the kind's.
  const family =
    FAMILIES.find(one => one.kind === front?.kind && one.mode === mode) ??
    FAMILIES.find(one => one.kind === front?.kind && one.mode === undefined)
  if (family && front?.path) return { family, path: front.path }
  return meets('levelDocument', panelStateOf()) ? 'level' : null
}

/**
 * The history in front, once its document holds one; the scene's for any other tab. A mode's own
 * stands even empty: its ⌘Z undoes nothing else, so the panel lists nothing else.
 */
function frontSource(): HistorySource | null {
  const front = frontHistory()
  if (!front || front === 'level') return levelSource()
  return familySource(front.family, front.path) ?? (front.family.mode ? null : levelSource())
}

/**
 * Why Annuler or Rétablir has nothing to do on the history in front (`frontHistory`) — a document
 * still opening has none yet; the scene and the sequence open with it share theirs
 * (`jointHistory.ts`). Null for any other verb, and on a tab that answers for itself.
 */
export function frontStepRefusal(verb: FrontVerb): string | null {
  if (verb !== 'undo' && verb !== 'redo') return null
  const front = frontHistory()
  if (!front) return null
  const why = verb === 'undo' ? 'menus.needs.nothingToUndo' : 'menus.needs.nothingToRedo'
  const joint = jointCan(verb, front === 'level' ? SCENE_HISTORY : front.path)
  if (joint !== null) return needs(joint, why)
  const history =
    front === 'level'
      ? useLevelStore.getState().history
      : front.family.store.getState().entries[front.path]?.history
  return needs(!!history && (verb === 'undo' ? canUndo : canRedo)(history), why)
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

const subscribeAll = (listener: () => void): (() => void) => followAll(HISTORY_STORES, listener)

/** The history in front, read again whenever it or the front moves. */
export function useFrontHistory(): HistorySource | null {
  // The history value itself is the snapshot: the same object until a step changes it.
  const history = useSyncExternalStore(subscribeAll, () => frontSource()?.history ?? null)
  const front = useFrontDocument(state => state.id)
  const levelPath = useLevelStore(state => state.path)
  const mode = useEditorStore(state => state.mode)
  // `history`, `front`, `levelPath` and `mode` are what `frontSource` answers from.
  return useMemo(() => (history ? frontSource() : null), [history, front, levelPath, mode])
}
