import { useEffect } from 'react'
import { commandFor, type CommandId } from '@shared/domain/command'
import { signatureOf, typesText } from '@shared/domain/shortcut'
import { IS_MAC } from '@/helpers/platform'
import { currentOverrides } from '@/stores/bindings'
import { runCommand } from './commandRunner'
import { PAGE_SCOPES } from './frontVerbs'
import { keyboardElsewhere, keysQuiet } from './shortcuts'

/** What ⌘C, ⌘X and ⌘V run on the level, unless words of the page are picked. */
const CLIPBOARD_COMMANDS: ReadonlySet<CommandId> = new Set([
  'scene.copy',
  'scene.cut',
  'scene.paste',
])

const textPicked = (): boolean => {
  const picked = window.getSelection()
  return picked !== null && !picked.isCollapsed && picked.toString().trim() !== ''
}

/**
 * The keyboard commands, page-wide, matched against the active keymap (`stores/bindings.ts`). A
 * field keeps every key that types — only a `global` chord carrying ⌘/Ctrl reaches through it, and
 * never ⌘Z, which is the field's own undo. A flight owns its keys before this hears them. While a
 * game runs, or a dialog is open, the keyboard is theirs.
 */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (keysQuiet(event)) return
      const typing = keyboardElsewhere(event)
      const signature = signatureOf(event, IS_MAC)
      const overrides = currentOverrides()
      for (const scope of PAGE_SCOPES) {
        if (typing && (scope !== 'global' || typesText(signature))) continue
        const command = commandFor(signature, scope, overrides)
        if (!command) continue
        // Words picked in the log or a panel are the browser's to copy, not the level's actors.
        if (CLIPBOARD_COMMANDS.has(command) && textPicked()) return
        event.preventDefault()
        // A held key repeats keydown: one press is one command.
        if (!event.repeat) runCommand(command)
        return
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
