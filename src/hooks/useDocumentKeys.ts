import { useEffect } from 'react'
import type { CommandId, CommandScope } from '@shared/domain/command'
import { act, type ActionSource } from '@/core/actions/registry'
import {
  holdFrontVerbs,
  reachesVerbPageWide,
  verbOfCommand,
  type Followed,
  type FrontPasses,
  type FrontRefusals,
  type FrontVerbs,
} from '@/features/shell/frontVerbs'
import { hearKey, keysQuiet, type KeyAnswer } from '@/features/shell/shortcuts'

/**
 * What a document does on a key: an action, handed the document's path beside `input` — or, for a
 * verb aimed at what is picked, the one `aims` reads off the document when the key is pressed:
 * Delete takes a picture's adjustment while one is. A verb's `refuses` says why it cannot now,
 * which greys its menu row — and its key does nothing, the page-wide listener asking the row.
 * `passes`: the key and the verb are left to the level now, as if the document had neither —
 * Delete with nothing of a sequence's picked takes the scene's selected actors its tab shows.
 * `keeps`: refused, the key stays the document's, doing nothing, rather than reaching the page's
 * own — S with nothing to key in a sequence's tab, where the level's S would scale.
 */
export type DocumentKey = {
  input?: object
  refuses?: (path: string) => string | null
  passes?: (path: string) => boolean
  keeps?: true
} & ({ action: string } | { aims: (path: string) => string })

export type DocumentKeys = Partial<Record<CommandId, DocumentKey>>

/** The action a key runs on the document at `path` now. */
const actionOf = (key: DocumentKey, path: string): string =>
  'aims' in key ? key.aims(path) : key.action

/** Runs a key's action on the document at `path`, its `input` beside the path. */
export const runKey = (key: DocumentKey, path: string, source: ActionSource) =>
  act(actionOf(key, path), { path, ...key.input }, source)

/** Taken, doing nothing: a key a document `keeps` while it refuses it. */
const KEPT = () => {}

/**
 * What a document's key does: its action; refused, doing nothing, where it `refuses` now, as its
 * row is greyed — kept from the page where it `keeps` —; nothing for a key it does not have, or
 * one it `passes` now.
 */
function answerOf(
  path: string,
  keys: DocumentKeys,
  command: CommandId,
  source: ActionSource,
): KeyAnswer {
  const key = keys[command]
  if (!key || key.passes?.(path)) return null
  if (!key.refuses?.(path)) return () => runKey(key, path, source)
  return key.keeps ? KEPT : 'refused'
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
  return event => void hearKey(event, scopes, command => answerOf(path, keys, command, 'ui'))
}

/** The keys that name a verb of the menus (⌘Z, ⌘S…), each as the menu row runs it. */
function verbsOf(path: string, keys: DocumentKeys, follows?: readonly Followed[]): FrontVerbs {
  const verbs: FrontVerbs = {}
  const refuses: FrontRefusals = {}
  const passes: FrontPasses = {}
  for (const [command, key] of Object.entries(keys)) {
    // `as`: `Object.entries` widens the keys to string; they are `keys`' own command ids.
    const verb = verbOfCommand(command as CommandId)
    if (!verb || !key) continue
    verbs[verb] = () => runKey(key, path, 'menu')
    const why = key.refuses
    if (why) refuses[verb] = () => why(path)
    const leaves = key.passes
    if (leaves) passes[verb] = () => leaves(path)
  }
  return { ...verbs, refuses, passes, follows }
}

/**
 * The keys of a document that name a verb of the menus, its tab's rows while `active`: Édition ›
 * Annuler undoes it, and the page-wide listener brings their key there. `follows` holds the stores
 * their refusals read, which an open menu follows. Hand the same objects from one render to the
 * next, or each render holds them again.
 */
export function useDocumentVerbs(
  active: boolean,
  path: string,
  keys: DocumentKeys,
  follows?: readonly Followed[],
): void {
  useEffect(
    () => (active ? holdFrontVerbs(verbsOf(path, keys, follows)) : undefined),
    [active, path, keys, follows],
  )
}

/**
 * The keys a document answers while its tab is in front, read off the command registry so a
 * remapped key moves here too, each one the action an agent would call: its verbs as its tab's rows
 * (`useDocumentVerbs`), and what is left heard here, `scopes` asked in order — a document's own
 * first, so its ⌘Z wins over the level's.
 */
export function useDocumentKeys(
  active: boolean,
  path: string,
  scopes: readonly CommandScope[],
  keys: DocumentKeys,
): void {
  useDocumentVerbs(active, path, keys)
  useEffect(() => {
    // A key table of verbs alone has nothing left to hear.
    const own = Object.keys(keys).some(
      // `as`: `Object.keys` widens the keys to string; they are `keys`' own command ids.
      command => !reachesVerbPageWide(command as CommandId),
    )
    if (!active || !own) return
    const onKey = (event: KeyboardEvent) => {
      if (keysQuiet(event)) return
      hearKey(event, scopes, command =>
        reachesVerbPageWide(command) ? null : answerOf(path, keys, command, 'shortcut'),
      )
    }
    // On the document, bubbling: after a panel that hears its own keys (the Content Browser),
    // before the page-wide listener on the window, which skips a key already taken — the level's
    // ⌘Z is not reached from here.
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [active, keys, path, scopes])
}
