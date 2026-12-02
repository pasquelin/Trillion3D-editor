import { useEffect } from 'react'
import type { CommandId } from '@shared/domain/command'
import { commandAnswer } from './commandRunner'
import { shortcutScopes } from './frontVerbs'
import { hearKey, keysQuiet, keyWhileStarting } from './shortcuts'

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
 * The keyboard commands, page-wide, matched against the active keymap (`stores/bindings.ts`): the
 * scopes of the tab in front first (`holdFrontScope`), then the page's, each command run as its
 * menu row runs it and refused where its row is greyed (`hearKey`). A key a surface already took —
 * a tree's arrows — is left to it (`keysQuiet`), and so is a key the focused control uses
 * (`takesKey`): a field's letters, a button's Enter. Only a chord the field has no use for reaches
 * through (`reachesFromField`) — ⌘S, a picture's ⌘= or ⌘R after a number was typed in Details —,
 * never ⌘Z, the field's own undo, nor ⌘E merging layers. A flight owns its keys before this hears
 * them. While a game runs, or a dialog is open, the keyboard is theirs; while the editor starts,
 * nothing runs, but a chord it binds is still kept from the browser (`keyWhileStarting`).
 */
export function useGlobalShortcuts(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (keyWhileStarting(event, shortcutScopes) || keysQuiet(event)) return
      hearKey(event, shortcutScopes(), command => {
        // Words picked in the log or a panel are the browser's to copy, not the level's actors.
        if (CLIPBOARD_COMMANDS.has(command) && textPicked()) return null
        return commandAnswer(command)
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
