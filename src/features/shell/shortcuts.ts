import {
  commandDescriptor,
  commandsFor,
  passesTurn,
  reachesFromField,
  type CommandId,
  type CommandScope,
} from '@shared/domain/command'
import { signatureOf, typesText } from '@shared/domain/shortcut'
import { IS_MAC } from '@/helpers/platform'
import { takesKey } from '@/helpers/typing'
import { modalOpen } from '@/hooks/useEscapeClose'
import { currentOverrides } from '@/stores/bindings'
import { useEditorStore } from '@/stores/editor'
import { useEditorStart } from './editorStart'

/** Whether the editor is still starting, unseen under its start screen (`UnderStartScreen`). */
const editorStarting = (): boolean => useEditorStart.getState().waiting !== null

/**
 * Whether a key is none of a document's or the page's business: a surface already took it, a game
 * is running, a window or a dialog owns the keyboard, or the editor is still starting. What the
 * focused control keeps for itself is `hearKey`'s to ask (`takesKey`).
 */
export const keysQuiet = (event: KeyboardEvent): boolean =>
  event.defaultPrevented ||
  useEditorStore.getState().play === 'playing' ||
  modalOpen() ||
  // No key acts on an editor not seen yet.
  editorStarting()

/**
 * Hears a key while the editor starts unseen (`keysQuiet`): a chord it binds in `scopes` is still
 * taken from the browser — ⌘S opens no "Save Page As" over the start screen — and runs nothing;
 * one it does not bind (a reload, the developer tools) stays the browser's. Answers whether the
 * editor is starting: the key is then none of its business.
 */
export function keyWhileStarting(
  event: KeyboardEvent,
  scopes: () => readonly CommandScope[],
): boolean {
  if (!editorStarting()) return false
  if (!event.defaultPrevented) hearKey(event, scopes(), () => 'refused')
  return true
}

/**
 * What a surface does with a command its key names: runs it, refuses it — its row is greyed, and
 * no other scope gets the key — or does not hear it, which leaves the key to the next scope.
 */
export type KeyAnswer = (() => void) | 'refused' | null

/**
 * The one road from a keydown to a command, for every listener — the page-wide one, a document's,
 * a window's, a panel's: the key read in the active keymap, `scopes` asked in order, the first
 * command the surface answers taken. A key the focused control uses is its own (`takesKey`), but
 * for a chord it has no use for (`reachesFromField`): ⌘= zooms a picture from its caption, where
 * ⌘E merges nothing. A chord is taken even when refused — ⌘R must not reload the page for a
 * picture — but a bare key of a refused command is left to the page: Enter with no crop drawn
 * nor filter being set. A held key runs its command once, but for the commands that step on while
 * held (`repeats`), a nudge, a brush's size. True when the key was taken.
 */
export function hearKey(
  event: KeyboardEvent,
  scopes: readonly CommandScope[],
  answer: (command: CommandId) => KeyAnswer,
): boolean {
  const taken = takesKey(event)
  const signature = signatureOf(event, IS_MAC)
  const bare = typesText(signature)
  if (taken && bare) return false
  const overrides = currentOverrides()
  for (const scope of scopes) {
    // Commands taking turns on the chord (⏎: a crop, a filter): the one that runs now takes it.
    const heard = commandsFor(signature, scope, overrides).flatMap(command => {
      const run = taken && !reachesFromField(command) ? null : answer(command)
      return run ? [{ command, run }] : []
    })
    const chosen = heard.find(one => one.run !== 'refused') ?? heard[0]
    if (!chosen) continue
    const { command, run } = chosen
    // Nothing pending here for a key that takes turns with another scope: its turn passes on.
    if (run === 'refused' && passesTurn(command, overrides)) continue
    if (run === 'refused' && bare) return false
    event.preventDefault()
    if (run !== 'refused' && (!event.repeat || commandDescriptor(command)?.repeats)) run()
    return true
  }
  return false
}
