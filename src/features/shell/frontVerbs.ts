import { useEffect } from 'react'
import { commandDescriptor, type CommandId, type CommandScope } from '@shared/domain/command'
import { listeners } from '@/helpers/listeners'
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
  | 'group'
  | 'ungroup'
  | 'delete'
  | 'selectAll'
  | 'deselect'

/**
 * Why a surface cannot answer a verb now, asked as its row is drawn and as its key is pressed: the
 * row is greyed saying so, and the key does nothing — Annuler with nothing to undo.
 */
export type FrontRefusals = Partial<Record<FrontVerb, () => string | null>>

/**
 * Whether a surface leaves a verb to the level now, as if it had none: Delete with nothing of a
 * sequence's picked takes the scene's selected actors its tab shows.
 */
export type FrontPasses = Partial<Record<FrontVerb, () => boolean>>

/** A store an open menu follows, to draw again what it reads: zustand's `subscribe`. */
export type Followed = { subscribe: (listener: () => void) => () => void }

/** Follows each of `stores` once; answers what lets them all go. */
export function followAll(stores: Iterable<Followed>, listener: () => void): () => void {
  const stops = [...new Set(stores)].map(store => store.subscribe(listener))
  return () => stops.forEach(stop => stop())
}

export type FrontVerbs = Partial<Record<FrontVerb, () => void>> & {
  refuses?: FrontRefusals
  passes?: FrontPasses
  /** The stores `refuses` reads, which an open menu follows (`FRONT_SURFACES`). */
  follows?: readonly Followed[]
}

const FRONT_VERBS: readonly FrontVerb[] = [
  'save',
  'undo',
  'redo',
  'cut',
  'copy',
  'paste',
  'duplicate',
  'group',
  'ungroup',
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
const PAGE_SCOPES: readonly CommandScope[] = ['global', 'scene']

/**
 * Whether the page-wide listener brings a command to the tab's verb, through the menu row it is
 * the key of: a document then has no key of its own to hear for it.
 */
export function reachesVerbPageWide(command: CommandId): boolean {
  const scope = commandDescriptor(command)?.scope
  return verbOfCommand(command) !== null && scope !== undefined && PAGE_SCOPES.includes(scope)
}

/** The keymap scopes the tab in front hears before the page's own — a picture's `canvas`. */
const scopes = new Set<{ scope: CommandScope }>()

/** Holds a scope for the tab in front until the answer is called: while it answers its keys. */
export function holdFrontScope(scope: CommandScope): () => void {
  const held = { scope }
  scopes.add(held)
  return () => void scopes.delete(held)
}

/** What the page-wide listener walks, the tab in front's own scopes first. */
export const shortcutScopes = (): CommandScope[] => [
  ...new Set([...[...scopes].map(held => held.scope), ...PAGE_SCOPES]),
]

/** What the tab in front answers, one layer per surface of it: its file's keys, its canvas. */
const layers = new Set<FrontVerbs>()

/** Told when a surface comes forward or goes. */
const layersMoved = listeners()

const followedByLayers = (listener: () => void) =>
  followAll(
    [...layers].flatMap(layer => layer.follows ?? []),
    listener,
  )

/**
 * The surfaces in front, followed as one store by an open menu: a surface coming or going, or a
 * store its refusals read moving, draws Édition's rows again — a picture's wake once it has loaded.
 */
export const FRONT_SURFACES: Followed = {
  subscribe: listener => {
    let letGo = followedByLayers(listener)
    const stop = layersMoved.on(() => {
      letGo()
      letGo = followedByLayers(listener)
      listener()
    })
    return () => {
      stop()
      letGo()
    }
  },
}

/** The surfaces in front that answer `verb` now: those that pass it to the level left out. */
const answering = (verb: FrontVerb): FrontVerbs[] =>
  [...layers].filter(layer => !layer.passes?.[verb]?.())

/**
 * What the tab in front does for `verb`, or null when none of its surfaces answers it — the
 * level's row then, where the tab is a level's.
 */
export function frontVerb(verb: FrontVerb): (() => void) | null {
  let found: (() => void) | null = null
  for (const layer of answering(verb)) found = layer[verb] ?? found
  return found
}

/**
 * Why the tab in front cannot answer `verb` now, or null: asked of the surface that answers it, as
 * `frontVerb` picks it, or of one that only says why it does not.
 */
export function frontRefusal(verb: FrontVerb): string | null {
  let asked: (() => string | null) | undefined
  for (const layer of answering(verb))
    if (layer[verb] || layer.refuses?.[verb]) asked = layer.refuses?.[verb]
  return asked?.() ?? null
}

/** Holds a surface's verbs until the answer is called: while its tab is in front. */
export function holdFrontVerbs(verbs: FrontVerbs): () => void {
  // A layer of its own: one object handed twice is still two surfaces.
  const layer = { ...verbs }
  layers.add(layer)
  layersMoved.emit()
  return () => {
    layers.delete(layer)
    layersMoved.emit()
  }
}

/**
 * The verbs a surface of the document `id` answers while its tab is in front, for the menus and
 * their keys. Hand the same object from one render to the next, or each render holds it again.
 */
export function useFrontVerbs(id: string, verbs: FrontVerbs): void {
  const front = useFrontDocument(state => state.id) === id
  useEffect(() => (front ? holdFrontVerbs(verbs) : undefined), [front, verbs])
}
