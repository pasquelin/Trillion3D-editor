import { canRedo, canUndo, type History } from '@/core/history'
import { shownSequence } from '@/features/shell/documents'
import type { Level } from '@/model/level'
import type { Sequence } from '@/model/sequence'
import {
  documentIn,
  levelSteppedBeside,
  redoLevel,
  SCENE_DOCUMENT,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { sequenceDocuments } from './sequenceDocuments'
import { editsActedScene } from './workingScene'

/**
 * ONE ⌘Z for a scene and the sequence whose tab is open showing it: both are worked at once — an
 * actor moved in either tab, a key set in the Sequence editor —, so whichever tab is in front, ⌘Z takes
 * back the most recent step of the two histories, and ⇧⌘Z gives back the one undone last; an edit
 * on either side ends the redo of both, as in one history. Each step is stamped as it moves; a
 * sequence whose tab shows its own stage, or shown with no scene edited beside it, keeps its own
 * history alone.
 */

/** The side a move asks for: the scene, or a sequence by its path. */
export const SCENE_HISTORY = 'scene'

/** What a joint move did, and in which history: `SCENE_HISTORY` or the sequence's path. */
type JointMove = { moved: boolean; history: string }

type Move = 'undo' | 'redo'

/** When each step last went into the past, done or redone, and into the future, undone. */
const doneAt = new WeakMap<object, number>()
const undoneAt = new WeakMap<object, number>()
let clock = 0

/** The steps of `now` that `before` did not hold, in `now`'s order. */
function entered<T>(now: readonly T[], before: readonly T[]): T[] {
  if (now === before) return []
  const was = new Set(before)
  return now.filter(step => !was.has(step))
}

/**
 * Stamps what moved between two states of one history, in the order it moved: the steps that went
 * into the past — an edit, a merge, a redo, those a jump redid, oldest first — are done; those that
 * went into the future — an undo's, those a jump took back, the deepest last — undone. Answers
 * whether one of them is new, neither done nor waiting before: an edit, not a redo.
 */
function stampMoves<S>(now: History<S> | undefined, before: History<S> | undefined): boolean {
  if (!now || !before || now === before) return false
  const done = entered(now.past, before.past)
  for (const step of done) doneAt.set(step, ++clock)
  for (const step of entered(now.future, before.future).reverse()) undoneAt.set(step, ++clock)
  const waiting = new Set(before.future)
  return done.some(step => !waiting.has(step))
}

/**
 * The sequence stepped with the scene: the one whose tab is open, while that tab shows the scene,
 * edited (`editsActedScene`). A tab on its own stage shows nothing of the scene: its sequence steps
 * alone, and ⌘Z there takes back no unseen step of the scene.
 */
function jointSequence(): string | null {
  const path = shownSequence()
  const sequence = path ? sequenceDocuments.entryOf(path)?.value : undefined
  return path && sequence && editsActedScene(sequence.levelId) ? path : null
}

// From the first edit on, whoever asks: the steps are stamped as the module loads, as their names
// are (`nameAllSteps`). The scene's history is followed parked too, a model's tab in front. An edit
// on either side of the two stepped together ends the other's redo, as in one history: what was
// undone there is no longer the step after it (`steppedBeside`).
useLevelStore.subscribe((state, previous) => {
  const edited = stampMoves(
    documentIn(state, SCENE_DOCUMENT)?.history,
    documentIn(previous, SCENE_DOCUMENT)?.history,
  )
  const path = edited ? jointSequence() : null
  if (path) sequenceDocuments.steppedBeside(path)
})
sequenceDocuments.useEntries.subscribe((state, previous) => {
  const joint = jointSequence()
  for (const [path, entry] of Object.entries(state.entries))
    if (stampMoves(entry.history, previous.entries[path]?.history) && path === joint)
      levelSteppedBeside()
})

/**
 * The two histories stepped together, when `side` — `SCENE_HISTORY` or a sequence's path — is one
 * of them; null while no sequence is stepped with the scene, or for another sequence.
 */
function jointHistories(side: string): {
  path: string
  scene: History<Level>
  sequence: History<Sequence>
} | null {
  const path = jointSequence()
  if (!path || (side !== SCENE_HISTORY && side !== path)) return null
  const sequence = sequenceDocuments.entryOf(path)?.history
  return sequence ? { path, scene: useLevelStore.getState().history, sequence } : null
}

/** The step `move` would take in `history`: the top of its past, or the first of its future. */
const stepOf = <S>(move: Move, history: History<S>): object | undefined =>
  move === 'undo' ? history.past.at(-1) : history.future[0]

/**
 * Which of the two steps `move` takes: the one moved last, `scene` or `sequence`, either missing
 * leaving the other; a tie — two steps never stamped — goes to the side asked.
 */
function newer(
  move: Move,
  scene: object | undefined,
  sequence: object | undefined,
  asked: 'scene' | 'sequence',
): 'scene' | 'sequence' | null {
  if (!scene || !sequence) return scene ? 'scene' : sequence ? 'sequence' : null
  const stamps = move === 'undo' ? doneAt : undoneAt
  const sceneAt = stamps.get(scene) ?? 0
  const sequenceAt = stamps.get(sequence) ?? 0
  if (sceneAt === sequenceAt) return asked
  return sceneAt > sequenceAt ? 'scene' : 'sequence'
}

/**
 * ⌘Z (`undo`) or ⇧⌘Z (`redo`) asked of `asked` — `SCENE_HISTORY` from `level.undo`, a sequence's
 * path from `levelSequence.undo` —, taken in whichever of the two histories moved last. Null when
 * `asked` is stepped alone: no sequence open with the scene, or another sequence than that one.
 */
export function jointMove(move: Move, asked: string): JointMove | null {
  const joint = jointHistories(asked)
  if (!joint) return null
  const side = newer(
    move,
    stepOf(move, joint.scene),
    stepOf(move, joint.sequence),
    asked === SCENE_HISTORY ? 'scene' : 'sequence',
  )
  if (side === null) return { moved: false, history: asked }
  if (side === 'scene')
    return { moved: move === 'undo' ? undoLevel() : redoLevel(), history: SCENE_HISTORY }
  const { path } = joint
  const moved = move === 'undo' ? sequenceDocuments.undo(path) : sequenceDocuments.redo(path)
  return { moved, history: path }
}

/**
 * Whether the two histories stepped together hold a step for `move`, either of them; null while
 * no sequence is stepped with the scene, or `front` — the history in front — is not one of the two.
 */
export function jointCan(move: Move, front: string): boolean | null {
  const joint = jointHistories(front)
  if (!joint) return null
  const can = move === 'undo' ? canUndo : canRedo
  return can(joint.scene) || can(joint.sequence)
}
