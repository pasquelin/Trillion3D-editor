import { reservedByPlatform, type Signature } from './shortcut'
import {
  BOOKMARK_DIGITS,
  type CommandDescriptor,
  type CommandId,
  type CommandScope,
} from './commandTypes'
import { COMMAND_REGISTRY } from './commandRegistry'

export type {
  CommandDescriptor,
  CommandId,
  CommandScope,
  SideViewCommand,
  ViewSide,
} from './commandTypes'
export { BOOKMARK_DIGITS, VIEW_SIDE_OF } from './commandTypes'
export { COMMAND_REGISTRY } from './commandRegistry'

/** The surfaces, in the order the shortcuts page groups them. */
export const COMMAND_SCOPES: readonly CommandScope[] = [
  'global',
  'scene',
  'explorer',
  'canvas',
  'gui',
  'sequenceEditor',
  'skybox',
]

/**
 * The descriptor of a command, or `null` for anything the registry does not declare. Takes a
 * `string`: what asks is often something that has only a name — an MCP client's call.
 */
export function commandDescriptor(id: string): CommandDescriptor | null {
  return COMMAND_REGISTRY.find(descriptor => descriptor.id === id) ?? null
}

/** What a command is called, as its menu row, its button and the settings name it. */
export const commandTitleKey = (id: CommandId): string => commandDescriptor(id)?.titleKey ?? id

/**
 * What a command does, for its tooltip, wherever it is offered. Empty for an id the registry lacks:
 * a tooltip saying nothing rather than a raw id.
 */
export const commandHelpKey = (id: CommandId): string => commandDescriptor(id)?.helpKey ?? ''

/**
 * Whether a command's chord reaches it from a focused field: the editor's own (`global`) and what
 * the field has no use for (`fromField`). A bare key never does, being the field's text.
 */
export function reachesFromField(id: CommandId): boolean {
  const descriptor = commandDescriptor(id)
  return descriptor?.scope === 'global' || descriptor?.fromField === true
}

export function isCommandId(id: string): id is CommandId {
  return commandDescriptor(id) !== null
}

export function commandsIn(scope: CommandScope): readonly CommandDescriptor[] {
  return COMMAND_REGISTRY.filter(descriptor => descriptor.scope === scope)
}

/** What the user remapped. Only the commands they actually changed appear here. */
export type BindingOverrides = Partial<Record<CommandId, Signature>>

/**
 * What ships away from macOS, read UNDER the user's remaps: every chord reads the same once `Meta`
 * means Ctrl, but for those a Mac makes with its own Control key (`Ctrl+`, a spelling only a Mac
 * produces): the bookmarks, because ⌘ and a digit pick a browser tab there, and Last filter —
 * Photoshop's ⌃⌘F is a Mac's full screen, ⌥⌘F Chrome's web search there: ⌃⌥F, the very keys
 * Ctrl+Alt+F is pressed with elsewhere.
 */
const AWAY_FROM_MAC: BindingOverrides = {
  ...Object.fromEntries(
    BOOKMARK_DIGITS.map(digit => [`scene.bookmarkSet${digit}`, `Meta+Digit${digit}`]),
  ),
  'canvas.lastFilter': 'Alt+Meta+KeyF',
}

/**
 * What a Mac moves: ⌥⌘D shows and hides the Dock before any page hears it, and F11 shows the
 * desktop — ⌃F11 is the immersive view's key there.
 */
const ON_MAC: BindingOverrides = {
  'scene.selectChildren': 'Ctrl+Alt+KeyD',
  'scene.immersive': 'Ctrl+F11',
}

/** The bindings this system ships, before anything the user remapped. Never a fresh object. */
export function platformDefaults(isMac: boolean): BindingOverrides {
  return isMac ? ON_MAC : AWAY_FROM_MAC
}

/**
 * The key a command answers to. Resolved on demand rather than kept as a full table: a command
 * added later arrives with its own default, and a remap of a removed command is ignored.
 */
export function bindingOf(id: CommandId, overrides: BindingOverrides): Signature | null {
  return overrides[id] ?? commandDescriptor(id)?.defaultBinding ?? null
}

/**
 * The one key that answers to two names: a Mac's main keyboard has a single « delete » key, and
 * it reports `Backspace`. One way round only: whatever binds `Backspace` keeps it to itself.
 */
const KEY_ALIASES: Partial<Record<Signature, Signature>> = { Backspace: 'Delete' }

/**
 * Commands that share a chord and take turns on it, in this order, the first that answers taking
 * it: a crop frame and a filter being set are never both pending, so ⏎ applies whichever is; Esc
 * lets go of the filter being set, else ends the pen's subpath, else takes the crop frame off,
 * else deselects — a turn passing from the picture's scope to the level's Deselect.
 */
const IN_TURN: readonly (readonly CommandId[])[] = [
  ['canvas.cropApply', 'canvas.filterApply'],
  ['canvas.filterCancel', 'canvas.endSubpath', 'canvas.cropCancel', 'scene.deselect'],
]

/** Each command that takes turns, with the group it takes them in. */
const TURNS = new Map<CommandId, readonly CommandId[]>(
  IN_TURN.flatMap(group => group.map((id): [CommandId, readonly CommandId[]] => [id, group])),
)

/** Whether two commands may share a chord, never answering at once. */
export const inTurn = (one: CommandId, other: CommandId): boolean =>
  TURNS.get(one)?.includes(other) ?? false

/** A command's place among those it takes turns with; -1 for one that takes no turn. */
const turnOf = (id: CommandId): number => TURNS.get(id)?.indexOf(id) ?? -1

/**
 * Whether a refused `id` leaves its chord to a command of another scope it takes turns with — Esc
 * with nothing pending on the picture deselects — rather than to the page: only while that one
 * still answers the same chord. Rebound apart, each keeps its own.
 */
export const passesTurn = (id: CommandId, overrides: BindingOverrides): boolean => {
  const signature = bindingOf(id, overrides)
  const scope = commandDescriptor(id)?.scope
  return (
    signature !== null &&
    (TURNS.get(id) ?? []).some(
      other =>
        commandDescriptor(other)?.scope !== scope && bindingOf(other, overrides) === signature,
    )
  )
}

/**
 * The commands a signature fires on one surface, scoped because only one surface listens: one, or
 * those that take turns on it (`IN_TURN`), the first that answers taking the key.
 */
export function commandsFor(
  signature: Signature,
  scope: CommandScope,
  overrides: BindingOverrides,
): readonly CommandId[] {
  const bound = (wanted: Signature): CommandId[] =>
    COMMAND_REGISTRY.filter(
      descriptor => descriptor.scope === scope && bindingOf(descriptor.id, overrides) === wanted,
    ).map(descriptor => descriptor.id)

  // The alias is tried second, so a scope that binds the pressed key outright still wins. Those
  // taking turns are asked in their turn's order (`IN_TURN`).
  const own = bound(signature)
  const alias = KEY_ALIASES[signature]
  const heard = own.length > 0 || !alias ? own : bound(alias)
  return heard.toSorted((one, other) => turnOf(one) - turnOf(other))
}

/** The first command a signature fires on one surface. */
export function commandFor(
  signature: Signature,
  scope: CommandScope,
  overrides: BindingOverrides,
): CommandId | null {
  return commandsFor(signature, scope, overrides)[0] ?? null
}

/**
 * Commands sharing a signature with another one they could both answer to — what the shortcuts
 * page shows in red. Across two surfaces a shared key is the design, not a clash; against a
 * `global` one it always is, because those fire wherever the focus sits.
 */
export function conflicts(overrides: BindingOverrides): readonly CommandId[] {
  // Grouped by signature in one pass: the page recomputes this on every captured chord.
  const bySignature = new Map<Signature, CommandDescriptor[]>()

  for (const descriptor of COMMAND_REGISTRY) {
    const signature = bindingOf(descriptor.id, overrides)
    if (signature === null) continue
    bySignature.set(signature, [...(bySignature.get(signature) ?? []), descriptor])
  }

  // Bound to a chord the browser keeps, a command is just as unreachable.
  const clashing: CommandId[] = COMMAND_REGISTRY.filter(descriptor =>
    reservedByPlatform(bindingOf(descriptor.id, overrides)),
  ).map(descriptor => descriptor.id)

  for (const sharing of bySignature.values()) {
    if (sharing.length < 2) continue

    for (const descriptor of sharing) {
      const contested = sharing.some(
        other =>
          other.id !== descriptor.id &&
          !inTurn(other.id, descriptor.id) &&
          (other.scope === descriptor.scope ||
            other.scope === 'global' ||
            descriptor.scope === 'global'),
      )
      if (contested) clashing.push(descriptor.id)
    }
  }

  return clashing
}
