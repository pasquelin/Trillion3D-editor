/**
 * The gesture a hand is making on a field — a scrub, a slider dragged, a number typed — AI
 * Desktop Studio's `beginGesture` / `endGesture` (`stores/documentStore.ts`): the steps of one
 * gesture are one undo entry, two gestures are two. In ADS a field writes its document store at
 * once, and the store merges only the command the gesture ran last. Here a field edits through an
 * ACTION, which may land in the level, an interface or a file document, and may write after an
 * await, while an agent's action or a scheduled edit lands in between. So a gesture is a token
 * its own edits carry — `act` hands the field's to the action, which writes inside it — and a
 * store merges an entry only into the one before it that carried the same token: an edit that
 * carries none is its own step, wherever it lands.
 */

import { listeners } from '@/helpers/listeners'
import { settledWithin } from '@/helpers/settledWithin'

export type EditGesture = number

let serial = 0
/** The gesture a field holds, from its `onGestureStart` to its `onGestureEnd`. */
let held: EditGesture | null = null
/** What had the focus as it began: a field removed with the focus gets no blur to end it. */
let holder: Element | null = null
/** Whether the held gesture has written a step yet: a caret only in a box has not. */
let heldWrote = false
/** The gesture of the edit being written now. */
let writing: EditGesture | null = null

/** A gesture of its own, for several actions committed as one step (a Curve Editor release). */
export function newEditGesture(): EditGesture {
  serial += 1
  return serial
}

export function beginEditGesture(): void {
  held = newEditGesture()
  holder = globalThis.document?.activeElement ?? null
  heldWrote = false
}

export function endEditGesture(): void {
  held = null
  holder = null
  heldWrote = false
  ended.emit()
}

/**
 * A store pushed or merged a step in `gesture`: the gesture its field holds has written, from now
 * on a drag that agents wait for (`holdsAgents`). Answers `gesture`, what the store tags it with.
 */
export function steppedIn(gesture: EditGesture | null): EditGesture | null {
  if (gesture !== null && gesture === held) heldWrote = true
  return gesture
}

/** Whether `gesture` is the one a field holds now. */
export const isHeld = (gesture: EditGesture | null): boolean =>
  gesture !== null && gesture === heldEditGesture()

const ended = listeners()
/** A gesture nobody lets go of must not hold an agent's action forever. */
const WAIT_FOR_GESTURE_MS = 3000
/** The gesture an agent's wait last ran out on: a field held on and on — a box typed in at length
 *  — holds the agents once, not at each of their calls. */
let waitedOut: EditGesture | null = null

/** Whether an agent's edit asked now waits for a field's gesture: one is held that has written (a
 *  drag, a box typed in; not a caret only), and no wait ran out on it yet. */
export function holdsAgents(): boolean {
  const gesture = heldEditGesture()
  return gesture !== null && heldWrote && gesture !== waitedOut && gesture !== cancelled
}

/**
 * Resolves once the gesture a field holds is over, or after a few seconds, from when on it holds
 * no agent (`holdsAgents`). An agent's edit asked in the middle of a drag waits for it: its own
 * step, written after the drag's, which stays one step instead of two halves with the agent's
 * between them.
 */
export function heldGestureEnded(): Promise<unknown> {
  const gesture = held
  return settledWithin(
    WAIT_FOR_GESTURE_MS,
    ended.on,
    // `held`, not `heldEditGesture()`: a check must not end a gesture while `ended` is told. One
    // a ⌘Z cancelled lands nothing more between an agent's steps.
    () => (held === gesture && gesture !== cancelled ? undefined : true),
    () => {
      waitedOut = gesture
      return true
    },
  )
}

/** The gesture a ⌘Z cut short: its hand goes on holding it, but nothing it writes lands. */
let cancelled: EditGesture | null = null

/** The field held goes on in a gesture of its own, which has written nothing yet. */
function afresh(): void {
  held = newEditGesture()
  heldWrote = false
}

/** The pointers whose main button is down: a drag's hand, whose rest a ⌘Z drops. */
const pressed = new Set<number>()

/**
 * `pointer` let go of, or every one (null). None left down, a field still held after its drag was
 * cancelled — a colour picked on — goes on in a gesture of its own, once the release is told: a
 * drag that commits on it lands nowhere.
 */
function letGo(pointer: number | null): void {
  if (pointer === null) pressed.clear()
  else pressed.delete(pointer)
  if (pressed.size > 0) return
  setTimeout(() => pressed.size === 0 && held !== null && held === cancelled && afresh())
}

/** Listens to the page, where there is one: a test without a document has none. */
function onPage<K extends keyof WindowEventMap>(
  type: K,
  listener: (event: WindowEventMap[K]) => void,
): void {
  globalThis.window?.addEventListener(type, listener, true)
}

onPage('pointerdown', event => event.button === 0 && pressed.add(event.pointerId))
onPage('pointerup', event => letGo(event.pointerId))
onPage('pointercancel', event => letGo(event.pointerId))
// A release the page never heard — off the window, under a menu of the system — said by the next
// move of that pointer with no button down, or by the page losing the focus.
onPage(
  'pointermove',
  event => pressed.has(event.pointerId) && event.buttons === 0 && letGo(event.pointerId),
)
onPage('blur', () => letGo(null))

/**
 * A move along a history (⌘Z, ⇧⌘Z, a jump) that took back the step a held field wrote
 * (`createKeyedHistory`): the field's gesture is closed as the one step it is, so the move takes
 * it back whole. Mid-press the pointer's later values land nowhere — the drag ends without a
 * second step —; a field held past its press — a box typed in, a colour picked on — goes on at
 * once in a gesture of its own.
 */
export function cancelHeldGesture(): void {
  cancelled = heldEditGesture()
  if (cancelled === null) return
  if (pressed.size === 0) afresh()
  // Nothing of it lands between an agent's steps now: one waiting for it goes on.
  ended.emit()
}

/** Whether `gesture` is one a history move cancelled: what it writes is dropped. */
export const isCancelled = (gesture: EditGesture | null): boolean =>
  gesture !== null && gesture === cancelled

/** Whether the edit being written is one of a gesture a history move cancelled (to be dropped). */
export const writingCancelled = (): boolean => isCancelled(writing)

/**
 * The gesture a field holds now: what an edit its hand asks for carries (`act`). A field gone is
 * holding nothing, or every edit made after it would merge into one undo step.
 */
export function heldEditGesture(): EditGesture | null {
  if (holder && !holder.isConnected) endEditGesture()
  return held
}

/**
 * Runs `edit` as a step of `gesture`, or of none. Synchronous: what `edit` writes after an await
 * is out of it, so code that reads before it writes takes `currentEditGesture()` first and writes
 * inside it again.
 */
export function inEditGesture<T>(gesture: EditGesture | null, edit: () => T): T {
  const outer = writing
  writing = gesture
  try {
    return edit()
  } finally {
    writing = outer
  }
}

/**
 * A change that is a gesture of its own: a switch or a choice has no drag to hold, and two of
 * them in a row would otherwise merge into one undo step.
 */
export const ownGesture =
  <T>(onChange: (value: T) => void): ((value: T) => void) =>
  value =>
    inEditGesture(newEditGesture(), () => onChange(value))

/**
 * Runs `edit` in the gesture under way, or in one of its own: an edit whose id alone would merge
 * it with the next one of that id (two clicks on « Add ») stays its own step.
 */
export const inOwnGesture = <T>(edit: () => T): T =>
  inEditGesture(writing ?? newEditGesture(), edit)

/** The gesture of the edit under way, or null: what a store tags the entry it pushes with. */
export const currentEditGesture = (): EditGesture | null => writing

let named: { name: string; serial: EditGesture } | null = null

/**
 * Runs `edit` inside the gesture a command id names — a gizmo drag's `move:<actor>:12` — so that a
 * store merging by gesture merges that drag's steps too: what the Sequence editor's Auto Key writes for
 * one drag is one undo step of the sequence. The gesture of an edit already under way is kept.
 */
export function inNamedGesture<T>(name: string, edit: () => T): T {
  return inEditGesture(writing ?? nameEditGesture(name), edit)
}

/**
 * The gesture `name` names, a new one unless the last edit named the same: every level edit names
 * its command id, so a named gesture lasts across consecutive edits of one id alone — a drag's —
 * and never merges two of them with another edit between them.
 */
export function nameEditGesture(name: string): EditGesture {
  if (named?.name !== name) named = { name, serial: newEditGesture() }
  return named.serial
}

/** What a field spreads to make its edits one gesture: `<NumberField {...EDIT_GESTURE} />`. */
export const EDIT_GESTURE = { onGestureStart: beginEditGesture, onGestureEnd: endEditGesture }
