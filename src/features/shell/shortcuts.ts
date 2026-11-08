import {
  commandDescriptor,
  commandFor,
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

/**
 * Whether a key is none of a document's or the page's business: a surface already took it, a game
 * is running, or a window or a dialog owns the keyboard. What the focused control keeps for itself
 * is `hearKey`'s to ask (`takesKey`).
 */
export const keysQuiet = (event: KeyboardEvent): boolean =>
  event.defaultPrevented || useEditorStore.getState().play === 'playing' || modalOpen()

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
 * picture — but a bare key of a refused command is left to the page: Enter with no crop drawn. A
 * held key runs its command once, but for the commands that step on while held (`repeats`), a
 * nudge, a brush's size. True when the key was taken.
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
    const command = commandFor(signature, scope, overrides)
    if (!command || (taken && !reachesFromField(command))) continue
    const run = answer(command)
    if (!run) continue
    if (run === 'refused' && bare) return false
    event.preventDefault()
    if (run !== 'refused' && (!event.repeat || commandDescriptor(command)?.repeats)) run()
    return true
  }
  return false
}
