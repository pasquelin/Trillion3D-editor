import { isTyping } from '@/helpers/typing'
import { modalOpen } from '@/hooks/useEscapeClose'
import { useEditorStore } from '@/stores/editor'

/**
 * Whether a key is none of a document's or the page's business: a surface already took it, a game
 * is running, or a window or a dialog owns the keyboard.
 */
export const keysQuiet = (event: KeyboardEvent): boolean =>
  event.defaultPrevented || useEditorStore.getState().play === 'playing' || modalOpen()

/**
 * A key typed into a field is text, never a shortcut, unless it carries ⌘/Ctrl. The chords
 * themselves live in the keymap (`@shared/domain/command`, `stores/bindings.ts`). ADS's `isTyping`,
 * plus the code editor: Monaco types into an EditContext `div`, which is no field.
 */
export function keyboardElsewhere(event: KeyboardEvent): boolean {
  const target = event.target
  return (
    isTyping(target) || (target instanceof Element && target.closest('.monaco-editor') !== null)
  )
}
