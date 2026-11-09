import { create } from 'zustand'
import {
  emptyHistory,
  markOf,
  run,
  runCoalescing,
  type Command,
  type History,
} from '@/core/history'
import { currentEditGesture, inEditGesture, mergesInto, newEditGesture } from '@/core/gesture'
import { createKeyedHistory } from '@/core/historySteps'
import { cachedOn } from '@/engines/core/cachedOn'
import { i18n } from '@/i18n/i18n'
import { withAxisLock, type AxisLock } from '@/model/axisLocks'
import { actorsById } from '@/model/hierarchy'
import type { Level } from '@/model/level'
import { writeLog } from '@/stores/editor'
import { noProject } from '@/stores/project'

/**
 * The open level: its document, its undo history and its selection. One level at a time is
 * edited; scripts and other files open beside it as documents.
 */
type LevelState = {
  /** Project path of the open scene, `Scenes/Main.scene.json`. */
  path: string | null
  level: Level | null
  history: History<Level>
  /** Selected actor ids; the last one is the anchor the Details panel shows. */
  selection: string[]
  /** The history mark when the level was last saved: dirty is "the mark moved". */
  savedMark: Command<Level> | null
  /** The axes held still (the Details panel's padlocks): session state, in no file, no undo. */
  lockedAxes: AxisLock[]
  /** Which opening this is: a scene read again at its own path is one too, its path saying nothing. */
  opening: number
}

let openings = 0

/** A level as just opened (or none): a fresh history, nothing picked, clean, no axis held. */
const fresh = (path: string | null, level: Level | null): LevelState => ({
  path,
  level,
  history: emptyHistory(),
  selection: [],
  savedMark: null,
  lockedAxes: [],
  opening: ++openings,
})

export const useLevelStore = create<LevelState>(() => fresh(null, null))

const get = useLevelStore.getState
const set = useLevelStore.setState

/** An undoable edit; consecutive edits with the same `id` merge into one step (a drag, a scrub). */
function levelEdit(id: string, change: (level: Level) => Level): Command<Level> {
  let before: Level | null = null
  return {
    id,
    apply: level => {
      before = level
      return change(level)
    },
    revert: level => before ?? level,
  }
}

/**
 * The level as its file holds it: written at an opening and a save, and by what comes in from
 * outside (`rebaseLevel`). The history cannot say it, an edit after an undo or past the limit
 * dropping the step a save stood on.
 */
let savedLevel: Level | null = null

/** Each save under way, by what it will have written: `savedLevel` to be, taking in the same. */
const writing = new Set<{ level: Level }>()

export function openLevel(path: string, level: Level): void {
  savedLevel = level
  set(fresh(path, level))
}

export function closeLevel(): void {
  savedLevel = null
  set(fresh(null, null))
}

/** Holds one axis still, or lets it go: a way of editing, so ⌘Z does not take it back. */
export function holdAxis(lock: AxisLock, held: boolean): void {
  set({ lockedAxes: withAxisLock(get().lockedAxes, lock, held) })
}

/** An action's `unavailable` when it works on the open level. */
export const noLevel = (): string | null =>
  noProject() ?? (get().level ? null : 'No scene is open; call level.open')

/** The open level, for an action whose `unavailable` is `noLevel`. */
export function requireLevel(): Level {
  const level = get().level
  if (!level) throw new Error('No scene is open; call level.open')
  return level
}

/**
 * The actors an action is given (`ids`), or the selection; refused when that is nothing, or names
 * an actor the level lacks. `verb` says what was asked: « Nothing to hide ».
 */
export function actorsAsked(ids: readonly string[] | undefined, verb: string): string[] {
  const chosen = ids ?? get().selection
  if (chosen.length === 0) throw new Error(`Nothing to ${verb}: give ids or select actors`)
  const known = actorsById(requireLevel())
  for (const id of chosen)
    if (!known.has(id)) throw new Error(`No actor with id ${id}. Call level.find.`)
  return [...chosen]
}

/** The field gesture (`core/gesture.ts`) the last entry was pushed in, null for none. */
let lastGesture: number | null = null

/**
 * What may take an edit before it lands in the level — the Sequencer's Auto Key, which turns a
 * bound actor's move into a key of its sequence — and hands back the level without what it took.
 */
export type LevelEditTaker = (id: string, before: Level, after: Level) => Level
let taker: LevelEditTaker | null = null

export function takeLevelEdits(next: LevelEditTaker | null): void {
  taker = next
}

/** Runs `change` on the open level as one undo step. Throws what `change` throws. */
export function editLevel(id: string, change: (level: Level) => Level): Level {
  const { level, history, selection } = get()
  if (!level) throw new Error('No scene is open')
  const changed = change(level)
  const after = taker && changed !== level ? taker(id, level, changed) : changed
  // All of it taken: the level has nothing to undo.
  if (after === level && changed !== level) return level
  // ADS's rule: a field's steps merge inside its gesture and never across two of them.
  const merge = mergesInto(lastGesture) ? runCoalescing : run
  const [next, nextHistory] = merge(
    level,
    history,
    levelEdit(id, () => after),
  )
  if (nextHistory !== history) lastGesture = currentEditGesture()
  set({ level: next, history: nextHistory, selection: kept(next, selection) })
  return next
}

/** The open level's moves along its history, each one store write: the viewport rebuilds once. */
const levelHistory = createKeyedHistory<void, Level>(
  () => {
    const { level, history } = get()
    return level ? { state: level, history } : null
  },
  (_, level, history) => set({ level, history, selection: kept(level, get().selection) }),
)

export const undoLevel = (): boolean => levelHistory.undo()
export const redoLevel = (): boolean => levelHistory.redo()

/** The Undo History's jump: undone or redone until `applied` entries are applied. */
export const jumpLevelHistory = (applied: number): boolean => levelHistory.jump(undefined, applied)

/** The Undo History's « Discard History »: the level, modified or not, stays as it is. */
export const clearLevelHistory = (): void => levelHistory.clear()

type LevelChange = (level: Level) => Level

/** What `rebaseLevel` gave each step, by key. */
const rebases = new WeakMap<Command<Level>, Map<string, LevelChange>>()

/**
 * A step's changes. It is wrapped once, the first time, and reads them as it runs: an undo costs
 * the files a step carries, not how many times they were written since.
 */
const rebasesOf = (step: Command<Level>): Map<string, LevelChange> =>
  cachedOn(rebases, step, () => {
    const changes = new Map<string, LevelChange>()
    const carried: LevelChange = state =>
      [...changes.values()].reduce((level, change) => change(level), state)
    const { apply, revert } = step
    step.apply = state => carried(apply(state))
    step.revert = state => carried(revert(state))
    return changes
  })

/**
 * Takes in what changed outside the scene's edits — a linked file another hand wrote — as if it
 * had always been so: the level, every state its undo and redo give back, and what « Don't save »
 * goes back to all carry it, so none of them takes it back. No step, and the scene stays as saved
 * as it was. Each step is wrapped where it stands, never replaced: the saved mark and the Undo
 * History's names hold it by identity. `key` names what changed (a linked file's path): a later
 * change under it wholly replaces the one before, and changes under two keys touch different things.
 */
export function rebaseLevel(key: string, change: (level: Level) => Level): void {
  const { level, history } = get()
  if (!level) return
  const next = change(level)
  if (next === level) return
  for (const step of [...history.past, ...history.future]) rebasesOf(step).set(key, change)
  savedLevel = savedLevel && change(savedLevel)
  for (const save of writing) save.level = change(save.level)
  set({ level: next })
}

/**
 * The ids still in `level`. The same array when none went: a new one per drag step re-renders the
 * Details and the Outliner for a selection that did not change.
 */
function kept(level: Level, ids: string[]): string[] {
  const alive = new Set(level.actors.map(actor => actor.id))
  const left = ids.filter(id => alive.has(id))
  return left.length === ids.length ? ids : left
}

type SelectMode = 'replace' | 'add' | 'toggle'

export function selectActors(ids: readonly string[], mode: SelectMode = 'replace'): void {
  const current = get().selection
  const level = get().level
  // A copy: the store must not hold the caller's array.
  const valid = level ? kept(level, [...ids]) : []
  if (mode === 'replace') return set({ selection: valid })
  if (mode === 'add')
    return set({ selection: [...current.filter(id => !valid.includes(id)), ...valid] })
  const toggled = current.filter(id => !valid.includes(id))
  set({ selection: [...toggled, ...valid.filter(id => !current.includes(id))] })
}

export function markLevelSaved(): void {
  savedLevel = get().level
  set({ savedMark: markOf(get().history) })
}

/**
 * The open level put in its file by `write`, then marked saved as it was handed over, not as the
 * store holds it by then: an edit made during the write is not on disk, and stays unsaved. A scene
 * opened meanwhile has a saved state of its own.
 */
export async function writeOpenLevel(write: (level: Level) => Promise<void>): Promise<void> {
  const { level, history } = get()
  if (!level) throw new Error('No scene is open')
  const aimed = aimAtLevel()
  const mark = markOf(history)
  const save = { level }
  writing.add(save)
  try {
    await write(level)
  } finally {
    writing.delete(save)
  }
  if (!aimed()) return
  savedLevel = save.level
  set({ savedMark: mark })
}

/**
 * Whether the level open now is still open later: the check a drop or a slot that waits — a
 * download, a compile, a file written — takes before it acts, and asks once it lands.
 */
export function aimAtLevel(): () => boolean {
  const { opening } = get()
  return () => get().opening === opening
}

/**
 * Refuses an action that waited — a file read, files written — once the scene it was asked of is
 * no longer the one open (`aimAtLevel`): what it would write would land in another.
 */
export function requireAimed(aimed: () => boolean, waited: string): void {
  if (!aimed()) throw new Error(`Another scene was opened while ${waited}: call again`)
}

/**
 * `aimed` (`aimAtLevel`), and the actors `ids` too: what lands later lands only while their level
 * is the one open and every one of them is still in it.
 */
export function aimAtActors(aimed: () => boolean, ids: readonly string[]): () => boolean {
  return () => {
    const { level } = get()
    if (!aimed() || !level) return false
    const byId = actorsById(level)
    return ids.every(id => byId.has(id))
  }
}

/**
 * Where a drop that waited — a download, a compile, a file imported — lands once it comes: where
 * it was aimed (`aimed`, taken at the drop), as its own undo step, else nowhere, the miss said
 * under `name`. Its own step: a hand may hold a field's gesture by then, which an edit the UI
 * asks for would join. Answers what `land` did, `undefined` for a miss.
 */
export function landAimed<T>(aimed: () => boolean, name: string, land: () => T): T | undefined {
  if (aimed()) return inEditGesture(newEditGesture(), land)
  sayDropMissed(name)
  return undefined
}

/** Says a drop missed, under `name`: the scene it fell on, or the actor under it, went first. */
export const sayDropMissed = (name: string): void =>
  writeLog('warning', 'level', i18n.t('content.log.dropMissed', { name }))

export const isLevelDirty = (state: LevelState): boolean =>
  state.level !== null && markOf(state.history) !== state.savedMark

/** Don't save: the open scene shows what its file holds again, with a fresh history. */
export function revertLevel(): void {
  const state = get()
  const saved = savedLevel
  if (!saved || !isLevelDirty(state)) return
  set({
    level: saved,
    history: emptyHistory(),
    savedMark: null,
    selection: kept(saved, state.selection),
  })
}
