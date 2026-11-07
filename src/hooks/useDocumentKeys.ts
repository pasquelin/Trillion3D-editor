import { useEffect } from 'react'
import { commandFor, type CommandId, type CommandScope } from '@shared/domain/command'
import { signatureOf } from '@shared/domain/shortcut'
import { act } from '@/core/actions/registry'
import {
  holdFrontVerbs,
  reachesVerbPageWide,
  verbOfCommand,
  type FrontVerbs,
} from '@/features/shell/frontVerbs'
import { keyboardElsewhere, keysQuiet } from '@/features/shell/shortcuts'
import { IS_MAC } from '@/helpers/platform'
import { currentOverrides } from '@/stores/bindings'

/** What a document does on a key: an action, handed the document's path beside `input`. */
export type DocumentKeys = Partial<Record<CommandId, { action: string; input?: object }>>

function commandAmong(
  event: KeyboardEvent,
  scopes: readonly CommandScope[],
  keys: DocumentKeys,
): CommandId | null {
  const signature = signatureOf(event, IS_MAC)
  const overrides = currentOverrides()
  for (const scope of scopes) {
    const command = commandFor(signature, scope, overrides)
    if (command && keys[command]) return command
  }
  return null
}

/** What is left for a tab to hear: the keys of the menus' verbs reach it through the menus. */
function commandOf(
  event: KeyboardEvent,
  scopes: readonly CommandScope[],
  keys: DocumentKeys,
): CommandId | null {
  const command = commandAmong(event, scopes, keys)
  return command && !reachesVerbPageWide(command) ? command : null
}

/**
 * The same keys for a window laid over the editor, which holds the keyboard: handed to the window's
 * own key handler, as `keysQuiet` keeps the page's away while one stands.
 */
export function windowKeys(
  path: string,
  scopes: readonly CommandScope[],
  keys: DocumentKeys,
): (event: KeyboardEvent) => void {
  return event => {
    if (keyboardElsewhere(event)) return
    const command = commandAmong(event, scopes, keys)
    const run = command ? keys[command] : undefined
    if (!run) return
    event.preventDefault()
    act(run.action, { path, ...run.input }, 'ui')
  }
}

/** The keys that name a verb of the menus (⌘Z, ⌘S…), each as the menu row runs it. */
function verbsOf(path: string, keys: DocumentKeys): FrontVerbs {
  const verbs: FrontVerbs = {}
  for (const [command, run] of Object.entries(keys)) {
    // `as`: `Object.entries` widens the keys to string; they are `keys`' own command ids.
    const verb = verbOfCommand(command as CommandId)
    if (verb && run) verbs[verb] = () => act(run.action, { path, ...run.input }, 'menu')
  }
  return verbs
}

/**
 * The keys a document answers while its tab is in front, read off the command registry so a
 * remapped key moves here too, each one the action an agent would call. The keys that name a verb
 * of the menus are that tab's rows: Édition › Annuler undoes it, and the page-wide listener brings
 * their key there. What is left is heard here, `scopes` asked in order: a document's own first, so
 * its ⌘Z wins over the level's.
 */
export function useDocumentKeys(
  active: boolean,
  path: string,
  scopes: readonly CommandScope[],
  keys: DocumentKeys,
): void {
  useEffect(() => {
    if (!active) return
    const letGo = holdFrontVerbs(verbsOf(path, keys))
    // A key table of verbs alone has nothing left to hear.
    const own = Object.keys(keys).some(
      // `as`: `Object.keys` widens the keys to string; they are `keys`' own command ids.
      command => !reachesVerbPageWide(command as CommandId),
    )
    if (!own) return letGo
    const onKey = (event: KeyboardEvent) => {
      // A field keeps its keys.
      if (keysQuiet(event) || keyboardElsewhere(event)) return
      const command = commandOf(event, scopes, keys)
      const run = command ? keys[command] : undefined
      if (!run) return
      event.preventDefault()
      if (!event.repeat) act(run.action, { path, ...run.input }, 'shortcut')
    }
    // On the document, bubbling: after a panel that hears its own keys (the Content Browser),
    // before the page-wide listener on the window, which skips a key already taken — the level's
    // ⌘Z is not reached from here.
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      letGo()
    }
  }, [active, keys, path, scopes])
}
