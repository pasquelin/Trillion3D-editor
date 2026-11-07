import { useEffect } from 'react'
import { commandDescriptor, type CommandId, type CommandScope } from '@shared/domain/command'
import { useFrontDocument } from './documents'

/**
 * What the generic rows of File and Edit do, on whatever tab is in front — ADS's
 * `commandIn(scope, 'undo')`: Annuler undoes the material in front, not the level behind it.
 */
export type FrontVerb =
  | 'save'
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'delete'
  | 'selectAll'
  | 'deselect'

export type FrontVerbs = Partial<Record<FrontVerb, () => void>> & {
  /** The verbs a surface has but cannot answer now, each with why: its row is greyed saying so. */
  refused?: Partial<Record<FrontVerb, string>>
}

const FRONT_VERBS: readonly FrontVerb[] = [
  'save',
  'undo',
  'redo',
  'cut',
  'copy',
  'paste',
  'duplicate',
  'delete',
  'selectAll',
  'deselect',
]

/**
 * The verb a keyboard command names, read off its id as ADS's `commandIn(scope, 'undo')` is, in
 * every scope a document hears it under: `gui.undo` is `undo`. Saving is the keymap's `level.save`.
 */
export function verbOfCommand(command: CommandId): FrontVerb | null {
  if (command === 'level.save') return 'save'
  const name = command.slice(command.indexOf('.') + 1)
  return FRONT_VERBS.find(verb => verb === name) ?? null
}

/** The surfaces the page-wide listener answers for: the Content Browser hears its own. */
export const PAGE_SCOPES: readonly CommandScope[] = ['global', 'scene']

/**
 * Whether the page-wide listener brings a command to the tab's verb, through the menu row it is
 * the key of: a document then has no key of its own to hear for it.
 */
export function reachesVerbPageWide(command: CommandId): boolean {
  const scope = commandDescriptor(command)?.scope
  return verbOfCommand(command) !== null && scope !== undefined && PAGE_SCOPES.includes(scope)
}

/** What the tab in front answers, one layer per surface of it: its file's keys, its canvas. */
const layers = new Set<FrontVerbs>()

/** What the tab in front does for `verb`, or null when none of its surfaces answers it. */
export function frontVerb(verb: FrontVerb): (() => void) | null {
  let found: (() => void) | null = null
  for (const layer of layers) found = layer[verb] ?? found
  return found
}

/** Why the tab in front cannot answer `verb` now, or null when no surface of it says. */
export function frontRefusal(verb: FrontVerb): string | null {
  let found: string | null = null
  for (const layer of layers) found = layer.refused?.[verb] ?? found
  return found
}

/** Holds a surface's verbs until the answer is called: while its tab is in front. */
export function holdFrontVerbs(verbs: FrontVerbs): () => void {
  // A layer of its own: one object handed twice is still two surfaces.
  const layer = { ...verbs }
  layers.add(layer)
  return () => void layers.delete(layer)
}

/**
 * The verbs a surface of the document `id` answers while its tab is in front, for the menus and
 * their keys. Hand the same object from one render to the next, or each render holds it again.
 */
export function useFrontVerbs(id: string, verbs: FrontVerbs): void {
  const front = useFrontDocument(state => state.id) === id
  useEffect(() => (front ? holdFrontVerbs(verbs) : undefined), [front, verbs])
}
