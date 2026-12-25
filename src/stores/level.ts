import { create } from 'zustand'
import {
  emptyHistory,
  markOf,
  run,
  runCoalescing,
  type Command,
  type History,
} from '@/core/history'
import { inEditGesture, nameEditGesture, newEditGesture } from '@/core/gesture'
import { createKeyedHistory } from '@/core/historySteps'
import { cachedOn } from '@/engines/core/cachedOn'
import { litForWater } from '@/engine/waterDrawing'
import { i18n } from '@/i18n/i18n'
import { withAxisLock, type AxisLock } from '@/model/axisLocks'
import { actorsById } from '@/model/hierarchy'
import type { Actor, ActorKind, ActorOf, Level } from '@/model/level'
import { resetLooking, writeLog } from '@/stores/editor'
import { noProject, useProjectStore } from '@/stores/project'

/** One level document: its file, its level, its undo history and its selection. */
type DocumentState = {
  /** Which document this is: the scene (`SCENE_DOCUMENT`), a model open as one, or an avatar. */
  document: string
  /** Project path of its file: the scene's (`Scenes/Main.scene.json`), a model's, an avatar's. */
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

/** A document waiting to be edited again, as it was left, with what its file holds. */
type ParkedDocument = { state: DocumentState; saved: Level | null }

/**
 * The level being edited, at the top: one at a time — the scene, or a model open as a scene or an
 * avatar beside it (`model:<path>`, `avatar:<path>`) —; the others wait `parked`, each with its own
 * history (`showLevelDocument`).
 */
export type LevelState = DocumentState & { parked: Readonly<Record<string, ParkedDocument>> }

let openings = 0

/**
 * The scene's document key: a model open as a scene is `model:<path>` (`modelDocumentKey`), an
 * avatar `avatar:<path>` (`avatarDocumentKey`).
 */
export const SCENE_DOCUMENT = 'level'

/** What a level document beside the scene is: a glTF model open as a scene, or an avatar. */
export type LevelPiece = 'model' | 'avatar'

const PIECES: readonly LevelPiece[] = ['model', 'avatar']

/** The document key of the `piece` whose file is `path`: its tab's id. */
export const pieceKey = (piece: LevelPiece, path: string): string => `${piece}:${path}`

/** The document key of the model `path` open as a scene: its tab's id. */
export const modelDocumentKey = (path: string): string => pieceKey('model', path)

/** The document key of the avatar `path`: its tab's id. */
export const avatarDocumentKey = (path: string): string => pieceKey('avatar', path)

/** What document `key` is beside the scene; null for the scene itself. */
const pieceOf = (key: string): LevelPiece | null =>
  PIECES.find(piece => key.startsWith(`${piece}:`)) ?? null

/** A level as just opened (or none): a fresh history, nothing picked, clean, no axis held. */
const fresh = (
  path: string | null,
  level: Level | null,
  document = SCENE_DOCUMENT,
): DocumentState => ({
  document,
  path,
  level,
  history: emptyHistory(),
  selection: [],
  savedMark: null,
  lockedAxes: [],
  opening: ++openings,
})

export const useLevelStore = create<LevelState>(() => ({ ...fresh(null, null), parked: {} }))

const get = useLevelStore.getState
const set = useLevelStore.setState

/** An undoable edit; consecutive edits with the same `id` merge into one step (a drag, a scrub). */
function levelEdit(id: string, change: (level: Level) => Level): Command<Level> {
  let before: Level | null = null
  return {
    id,
    apply: level => {
      before = level
      // The one door of every edit: whatever brings the scene its first water.
      return litForWater(level, change(level), useProjectStore.getState().project)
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
/** The level documents being written, each with its key: what a rebase of one carries along. */
const writing = new Set<{ key: string; level: Level }>()

/** What document `key` holds in `state`: its own while edited, else as it was parked. */
export const documentIn = (state: LevelState, key: string): DocumentState | null =>
  state.document === key ? state : (state.parked[key]?.state ?? null)

/** What document `key` holds now: the store's while it is edited, else as it was parked. */
export const levelDocumentState = (key: string): DocumentState | null => documentIn(get(), key)

/**
 * Whether the document edited is a piece of a scene — a model open as one, or an avatar —, which the
 * scene's own settings, game, modes and partition leave alone.
 */
export const editsModel = (state: LevelState): boolean => state.document !== SCENE_DOCUMENT

/**
 * Whether the document edited is a glTF model's: groups and meshes wearing the file's materials
 * are all its file holds, where an avatar carries cameras, scripts and bodies too.
 */
export const editsModelFile = (state: LevelState): boolean => isModelDocument(state.document)

/** Whether level document `key` is a model's open as a scene. */
export const isModelDocument = (key: string): boolean => pieceOf(key) === 'model'

/** Whether level document `key` is an avatar's. */
export const isAvatarDocument = (key: string): boolean => pieceOf(key) === 'avatar'

/** Whether the document edited is an avatar's (`avatarDocumentKey`). */
export const editsAvatar = (state: LevelState): boolean => isAvatarDocument(state.document)

/** The file of the document edited when it is a `piece`, else null: what a save in front writes. */
export const editedPieceFile = (state: LevelState, piece: LevelPiece): string | null =>
  pieceOf(state.document) === piece ? state.path : null

/** The files of the documents of `piece` open beside the scene, edited or parked. */
export function openPiecePaths(piece: LevelPiece): string[] {
  const state = get()
  return [state, ...Object.values(state.parked).map(one => one.state)].flatMap(one =>
    pieceOf(one.document) === piece && one.path !== null ? [one.path] : [],
  )
}

/** The scene's file, whether it is edited or waits behind a model; null with none open. */
export const scenePathOf = (state: LevelState): string | null =>
  documentIn(state, SCENE_DOCUMENT)?.path ?? null

/** Whether document `key` holds edits its file lacks, edited or parked. */
export function isDocumentDirty(state: LevelState, key: string): boolean {
  const held = documentIn(state, key)
  return held !== null && isLevelDirty(held)
}

/** The documents parked, the one edited among them unless it holds nothing. */
function withEditedParked(state: LevelState): Record<string, ParkedDocument> {
  const { parked, ...edited } = state
  return edited.level
    ? { ...parked, [edited.document]: { state: edited, saved: savedLevel } }
    : parked
}

/** `next` edited, its file holding `saved`, the others parked as `parked` says. */
function beEdited(
  next: DocumentState,
  saved: Level | null,
  parked: Readonly<Record<string, ParkedDocument>>,
): void {
  savedLevel = saved
  levelHistory.forget()
  const { [next.document]: _edited, ...others } = parked
  set({ ...next, parked: others }, true)
}

/**
 * Brings document `key` forward to be edited, the one edited parked as it stands: the Outliner,
 * Details, the actions and ⌘Z then work on it. False when no such document is open.
 */
export function showLevelDocument(key: string): boolean {
  const state = get()
  if (state.document === key) return true
  const next = state.parked[key]
  if (!next) return false
  beEdited(next.state, next.saved, withEditedParked(state))
  return true
}

/**
 * The scene brought forward to be edited (`showLevelDocument`); with no scene open, the document
 * edited — a model's, an avatar's — parked as it stands and none edited: what a sequence's tab in
 * front does, which acts on its own stage then, so that no action reaches a document it hides.
 */
export function showSceneDocument(): void {
  if (showLevelDocument(SCENE_DOCUMENT)) return
  beEdited(fresh(null, null), null, withEditedParked(get()))
}

/** Document `key` changed by `change` where it is: in the store's top while edited, else parked. */
function changeDocument(key: string, change: (held: DocumentState) => DocumentState): void {
  const state = get()
  if (state.document === key) return set(change(state))
  const waiting = state.parked[key]
  if (waiting)
    set({ parked: { ...state.parked, [key]: { ...waiting, state: change(waiting.state) } } })
}

/**
 * `change` on document `key` as one undo step of its own history, edited or parked — a scene's
 * paths rewritten while a model is in front —; marked saved again when `stillSaved` and it was.
 * Refused where no tab holds it any more: the caller would go on as if it had been written.
 */
export function editLevelDocument(
  key: string,
  id: string,
  change: (level: Level) => Level,
  stillSaved: boolean,
): void {
  const held = documentIn(get(), key)
  if (!held?.level)
    throw new Error(
      `The level document's tab (${key}) is no longer open: nothing was written to it`,
    )
  const clean = !isLevelDirty(held)
  if (get().document === key) editLevel(id, change)
  else
    changeDocument(key, waiting => {
      if (!waiting.level) return waiting
      const [level, history] = run(waiting.level, waiting.history, levelEdit(id, change))
      return { ...waiting, level, history, selection: kept(level, waiting.selection) }
    })
  const after = documentIn(get(), key)
  if (clean && stillSaved && after?.level)
    markLevelDocumentSaved(key, after.level, markOf(after.history))
}

/** Document `key` showing what its file holds again, with a fresh history (« Don't save »). */
export function revertLevelDocument(key: string): void {
  if (get().document === key) return revertLevel()
  const waiting = get().parked[key]
  if (!waiting?.saved || !isLevelDirty(waiting.state)) return
  const saved = waiting.saved
  changeDocument(key, held => ({
    ...held,
    level: saved,
    history: emptyHistory(),
    savedMark: null,
    selection: kept(saved, held.selection),
  }))
}

/** Document `key`'s file moved to `path`: a model's or an avatar's, its key naming it, keyed anew. */
export function moveLevelDocument(key: string, path: string): void {
  const piece = pieceOf(key)
  const next = piece ? pieceKey(piece, path) : key
  const seen = seenOpenings.get(key)
  seenOpenings.delete(key)
  if (seen !== undefined) seenOpenings.set(next, seen)
  // A save under way goes with it: marked, and rebased, under the key it holds now.
  for (const save of writing) if (save.key === key) save.key = next
  const state = get()
  if (state.document === key) return set({ document: next, path })
  const waiting = state.parked[key]
  if (!waiting) return
  const { [key]: _moved, ...others } = state.parked
  set({
    parked: {
      ...others,
      [next]: { ...waiting, state: { ...waiting.state, document: next, path } },
    },
  })
}

/** Document `key`, the file `path` holds read as `level`: edited at once if it is the edited one. */
function holdOpened(key: string, path: string, level: Level): void {
  const state = get()
  if (state.document === key) return beEdited(fresh(path, level, key), level, state.parked)
  set({ parked: { ...state.parked, [key]: { state: fresh(path, level, key), saved: level } } })
}

/**
 * The scene `path` holds opened in place of the scene open before: edited at once, or waiting
 * behind the model edited until its tab comes forward.
 */
export const openLevel = (path: string, level: Level): void =>
  holdOpened(SCENE_DOCUMENT, path, level)

/** Document `key`, the file `path` holds read as `level`, parked until it is shown to be edited. */
export const parkLevelDocument = (key: string, path: string, level: Level): void =>
  holdOpened(key, path, level)

/**
 * Document `key` written to its file as `level` stood at history mark `mark`: saved as it was
 * handed over, an edit made during the write staying unsaved — edited now or parked meanwhile.
 */
function markLevelDocumentSaved(key: string, level: Level, mark: Command<Level> | null): void {
  const state = get()
  if (state.document === key) {
    savedLevel = level
    return set({ savedMark: mark })
  }
  const waiting = state.parked[key]
  if (waiting)
    set({
      parked: {
        ...state.parked,
        [key]: { state: { ...waiting.state, savedMark: mark }, saved: level },
      },
    })
}

/** Closes document `key`; the scene goes back to being edited when the one closed was. */
export function closeLevelDocument(key: string): void {
  seenOpenings.delete(key)
  const state = get()
  const { [key]: _closed, ...parked } = state.parked
  if (state.document !== key) return set({ parked })
  const scene = key === SCENE_DOCUMENT ? undefined : parked[SCENE_DOCUMENT]
  if (scene) beEdited(scene.state, scene.saved, parked)
  else beEdited(fresh(null, null), null, parked)
}

/** Closes the scene; a model or an avatar open beside it stays, to be shown again from its tab. */
export const closeLevel = (): void => closeLevelDocument(SCENE_DOCUMENT)

/** Closes every document — the scene, the models open as scenes, the avatars —, as a project goes. */
export const closeLevelDocuments = (): void => beEdited(fresh(null, null), null, {})

/** Holds one axis still, or lets it go: a way of editing, so ⌘Z does not take it back. */
export function holdAxis(lock: AxisLock, held: boolean): void {
  set({ lockedAxes: withAxisLock(get().lockedAxes, lock, held) })
}

/**
 * Why the tab in front keeps the level's commands from the level edited, or null: a Level
 * Sequence's tab showing a stage of its own edits the scene behind it, which it does not show
 * (`stageRefusal`, `workingScene.ts`, held at start-up).
 */
let commandsHeld: () => string | null = () => null

export function holdLevelCommands(why: () => string | null): void {
  commandsHeld = why
}

/** An action's `unavailable` when it only reads the open level, whichever tab is in front. */
export const noLevelOpen = (): string | null =>
  noProject() ?? (get().level ? null : 'No scene is open; call level.open')

/**
 * An action's `unavailable` when it works on the open level from the tab in front — edits it, picks
 * in it, looks at its actors in the view in front —: refused too while that tab keeps the level's
 * commands from it (`holdLevelCommands`).
 */
export const noLevel = (): string | null => noProject() ?? commandsHeld() ?? noLevelOpen()

/**
 * An action's `unavailable` when it works on the scene itself — its file, its game, its HLOD —, not
 * on a model open as one; from any tab, a Level Sequence's stage among them.
 */
export const noScene = (): string | null =>
  noLevelOpen() ??
  (get().document === SCENE_DOCUMENT
    ? null
    : "A model or an avatar is edited as a scene: bring the scene's tab forward first")

/** The open level, for an action whose `unavailable` is `noLevel`. */
export function requireLevel(): Level {
  const level = get().level
  if (!level) throw new Error('No scene is open; call level.open')
  return level
}

/** Whether `actor` is of `kind`. */
const isActorOf = <K extends ActorKind>(actor: Actor, kind: K): actor is ActorOf<K> =>
  actor.kind === kind

/** The actor `id` of the open scene, read through its cached index: a scrub reads it each move. */
export function requireActor(id: string): Actor {
  const actor = actorsById(requireLevel()).get(id)
  if (!actor) throw new Error(`No actor with id ${id}`)
  return actor
}

/** The open level's actor `id`, refused when it is missing or of another kind than `kind`. */
export function requireActorOf<K extends ActorKind>(id: string, kind: K): ActorOf<K> {
  const actor = requireActor(id)
  if (!isActorOf(actor, kind)) throw new Error(`${actor.name} is a ${actor.kind}, not a ${kind}`)
  return actor
}

export const requireModelActor = (id: string) => requireActorOf(id, 'model')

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

/**
 * What may take an edit before it lands in the level — the Sequence editor's Auto Key, which turns a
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
  // ADS's rule: a field's steps merge inside its gesture and never across two of them; the rest of
  // a drag a ⌘Z took back is refused here (`GestureCancelled`).
  const merges = levelHistory.merges(undefined, true)
  const changed = change(level)
  // Each edit made names its id: a gesture Auto Key writes in under that name ends with another
  // edit, and an edit refused (thrown above) ends none.
  nameEditGesture(id)
  const after = taker && changed !== level ? taker(id, level, changed) : changed
  // All of it taken: the level has nothing to undo.
  if (after === level && changed !== level) return level
  const merge = merges ? runCoalescing : run
  const [next, nextHistory] = merge(
    level,
    history,
    levelEdit(id, () => after),
  )
  if (nextHistory !== history) levelHistory.pushed()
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

/** A step of the sequence undone with the scene (`jointHistory.ts`): the scene's redo ends. */
export const levelSteppedBeside = (): void => levelHistory.steppedBeside(undefined)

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
 * `change` runs on each of those states, so it leaves one that holds it already as it is: a level
 * holding it already — an edit of its own brought the same — still has its steps and its file
 * rebased, which an undo or « Don't save » would otherwise take it back to. The document rebased
 * is the one edited, or `document`, edited or parked.
 */
export function rebaseLevel(
  key: string,
  change: (level: Level) => Level,
  document = get().document,
): void {
  const state = get()
  const held = documentIn(state, document)
  if (!held?.level) return
  const next = change(held.level)
  const { past, future } = held.history
  for (const step of [...past, ...future]) rebasesOf(step).set(key, change)
  // The saves of the document rebased alone: a model's, written meanwhile, holds none of it.
  for (const save of writing) if (save.key === document) save.level = change(save.level)
  if (state.document === document) {
    savedLevel = savedLevel && change(savedLevel)
    if (next !== held.level) set({ level: next })
    return
  }
  const { saved } = state.parked[document]
  const rebased = saved && change(saved)
  if (next === held.level && rebased === saved) return
  set({
    parked: {
      ...state.parked,
      [document]: { state: { ...held, level: next }, saved: rebased },
    },
  })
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

/**
 * The scene's selection let go, the scene edited or parked behind a model's tab: what picking an
 * actor of a Level Sequence's own in the scene's world does (`levelSequence.selectSpawn`), so the
 * two never stand together once its tab comes forward.
 */
export const unselectScene = (): void =>
  changeDocument(SCENE_DOCUMENT, held =>
    held.selection.length === 0 ? held : { ...held, selection: [] },
  )

export function markLevelSaved(): void {
  savedLevel = get().level
  set({ savedMark: markOf(get().history) })
}

/**
 * The level document `key` — the scene, a model open as one, an avatar — put in its file by `write`,
 * then marked saved as it was handed over, not as the store holds it by then: an edit made during
 * the write is not on disk, and stays unsaved. One opened again meanwhile has a saved state of its
 * own. Answers what `write` answers.
 */
export async function writeLevelDocument<T>(
  key: string,
  write: (level: Level) => Promise<T>,
): Promise<T> {
  const held = documentIn(get(), key)
  if (!held?.level) throw new Error(`${key} is not open`)
  const { level, opening } = held
  const mark = markOf(held.history)
  const save = { key, level }
  writing.add(save)
  let written: T
  try {
    written = await write(level)
  } finally {
    writing.delete(save)
  }
  // Its own document, edited or parked behind another meanwhile, moved or not; not one opened in
  // its place.
  if (documentIn(get(), save.key)?.opening === opening)
    markLevelDocumentSaved(save.key, save.level, mark)
  return written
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

export const isLevelDirty = (state: DocumentState): boolean =>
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

/**
 * The opening each document had when it was last the edited one. One read again since — while
 * edited, or parked behind another — holds new actor ids, which what isolates, hides, follows or
 * pilots them no longer names: put back as it comes to the front again (`resetLooking`), before
 * the person looks anew, whatever view draws it.
 */
const seenOpenings = new Map<string, number>()
useLevelStore.subscribe(({ document, opening }, before) => {
  if (document === before.document && opening === before.opening) return
  const seen = seenOpenings.get(document)
  if (seen === opening) return
  seenOpenings.set(document, opening)
  if (seen !== undefined) resetLooking()
})
