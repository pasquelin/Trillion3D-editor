/**
 * Keyboard vocabulary, ported from AI Desktop Studio: the settings window edits these bindings,
 * the menus and tooltips display them, and the page-wide listener matches them.
 *
 * A binding is spelled with a `KeyboardEvent.code` — `KeyA`, `Semicolon` — but that spelling is
 * a NAME, not a position: a keypress is signed by the character PRINTED on the key, resolved
 * back to the code that character occupies on a US keyboard. A French keyboard needs it: ⌘ and
 * the key marked A must reach `Meta+KeyA`, where reading the position gave `Meta+KeyQ`.
 *
 * Position survives where the character cannot serve: flying (`DEFAULT_MOTION`, where `KeyW KeyA
 * KeyS KeyD` IS the shape under the hand, and reads ZQSD on AZERTY), the keypad, and any key
 * printing a character this file does not know — a dead key, `!`, `ù` — named by position.
 */

/** Held keys, read every frame while flying — not fired once like a command. */
export type MotionId = 'forward' | 'back' | 'left' | 'right' | 'up' | 'down' | 'boost'

export type Signature = string

/** What a signature is built from. A real `KeyboardEvent` satisfies it. */
export type KeyChord = {
  code: string
  /** The character the key produces, as `KeyboardEvent.key` spells it. `''` where none is known. */
  key: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

/**
 * Codes folded onto the key of the same name on the main keyboard. `NumpadEnter` is the ONLY key
 * of the pad that folds: the rest keep their own position — Blender's numbered views live there.
 */
const CODE_ALIASES: Record<string, string> = {
  NumpadEnter: 'Enter',
}

/** Where each character sits on a US keyboard. Built once: read on every keystroke. */
const US_CODE_BY_CHARACTER: Record<string, string> = {
  ...Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map(c => [c, `Key${c.toUpperCase()}`])),
  ...Object.fromEntries([...'0123456789'].map(d => [d, `Digit${d}`])),
  ' ': 'Space',
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  '`': 'Backquote',
}

/** The key that plays the part ⌘ plays on macOS: Ctrl everywhere else. */
function commandHeld(event: KeyChord, isMac: boolean): boolean {
  return isMac ? event.metaKey : event.ctrlKey
}

/**
 * Whether Shift TYPED the key rather than being part of the chord. AZERTY puts the digits under
 * Shift, so ⌘⇧1 is the user's ⌘1. Digits alone: a letter under Shift is still a chord.
 */
function shiftTypesTheKey(event: KeyChord): boolean {
  return event.shiftKey && event.code === `Digit${event.key}`
}

/** Fixed modifier order, so one combination always produces one signature. */
function chordOf(event: KeyChord, isMac: boolean, code: string): Signature {
  const parts: string[] = []
  // The Windows/Super key names no chord: `SIGNATURE_SHAPE` refuses this spelling, so it matches
  // nothing rather than reading as the same chord pressed without it.
  if (!isMac && event.metaKey) parts.push('Super')
  if (isMac && event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey && !shiftTypesTheKey(event)) parts.push('Shift')
  if (commandHeld(event, isMac)) parts.push('Meta')
  parts.push(code)
  return parts.join('+')
}

/** The code a keypress is named by: the character it prints, or the position where none is. */
function codeOf(event: KeyChord): string {
  // The keypad is a PLACE, never a character: with the lock on it prints the main row's digit.
  const printed =
    event.key.length === 1 && !event.code.startsWith('Numpad')
      ? US_CODE_BY_CHARACTER[event.key.toLowerCase()]
      : undefined
  return printed ?? CODE_ALIASES[event.code] ?? event.code
}

/** What a keypress is called: what a recorder writes down, and what a tooltip displays. */
export function signatureOf(event: KeyChord, isMac: boolean): Signature {
  return chordOf(event, isMac, codeOf(event))
}

/**
 * Chords the browser or the desktop answers before any page does: a new window, a new tab,
 * closing the tab, quitting, the screenshot keys. A command bound to one is unreachable — `Meta`
 * reads as ⌘ on macOS and Ctrl elsewhere, which is where these sit on all three systems.
 */
const PLATFORM_CHORDS: ReadonlySet<Signature> = new Set([
  'Meta+KeyN',
  'Shift+Meta+KeyN',
  'Meta+KeyT',
  'Shift+Meta+KeyT',
  'Meta+KeyW',
  'Shift+Meta+KeyW',
  'Meta+KeyQ',
  'Meta+KeyM',
  'Meta+KeyH',
  'Meta+Space',
  'Meta+Tab',
  'Shift+Meta+Digit3',
  'Shift+Meta+Digit4',
  'Shift+Meta+Digit5',
  'Alt+F4',
])

export function reservedByPlatform(signature: Signature | null): boolean {
  return signature !== null && PLATFORM_CHORDS.has(signature)
}

/**
 * The shape of a whole signature: the modifiers in the one order `signatureOf` writes them, then
 * a `KeyboardEvent.code`. The order is what makes it one expression: read as a set,
 * `Meta+Ctrl+KeyS` and `Ctrl+Meta+KeyS` would be one chord under two spellings.
 */
const SIGNATURE_SHAPE = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Meta\+)?[A-Z][A-Za-z0-9]+$/

/**
 * Whether a string is a signature this editor could ever produce. Checked for the registry, the
 * recorder and the overrides read back from storage: `'P'` written where `'KeyP'` was meant
 * typechecks and never fires. A folded code (`NumpadEnter`) is refused: no keypress produces it.
 */
export function isSignature(value: unknown): value is Signature {
  if (typeof value !== 'string' || !SIGNATURE_SHAPE.test(value)) return false
  return CODE_ALIASES[value.split('+').at(-1) ?? ''] === undefined
}

/**
 * Whether the caret would have a use for the key: anything a bare key carries, and anything Shift
 * or Alt do — both produce a character on a Mac. Such a chord stays text inside a field.
 */
export function typesText(signature: Signature | null): boolean {
  if (!signature) return false
  const modifiers = signature.split('+').slice(0, -1)
  return !modifiers.includes('Ctrl') && !modifiers.includes('Meta')
}

const MODIFIER_GLYPHS: Record<string, string> = {
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Meta: '⌘',
}

/** How the other two desktops write the same chord: words, and `Meta` reading as Ctrl. */
const MODIFIER_WORDS: Record<string, string> = {
  Alt: 'Alt',
  Shift: 'Shift',
  Meta: 'Ctrl',
}

/** Those desktops put the command key first: `Ctrl+Shift+Z`, never `Shift+Ctrl+Z`. */
const WORD_ORDER = ['Meta', 'Ctrl', 'Alt', 'Shift']

/**
 * Turns a signature into what a tooltip shows — the display counterpart of `signatureOf`.
 * `keyName` names the keys that are words, which differ between languages.
 */
export function shortcutLabel(
  signature: Signature | null,
  keyName: (code: NamedKey) => string,
  isMac: boolean,
): string {
  // A command may be bound to nothing: listed and searchable, waiting for a key.
  if (!signature) return ''

  const parts = signature.split('+')
  const code = parts.at(-1) ?? ''
  const spelling = isMac ? MODIFIER_GLYPHS : MODIFIER_WORDS
  const held = parts.slice(0, -1)
  if (!isMac) held.sort((a, b) => WORD_ORDER.indexOf(a) - WORD_ORDER.indexOf(b))
  const modifiers = held.map(part => spelling[part] ?? part)
  return [...modifiers, keyGlyph(code, keyName)].join(isMac ? '' : '+')
}

/** What is printed on the keys that are neither letters nor named keys. */
const KEY_GLYPHS: Record<string, string> = {
  Equal: '=',
  Minus: '−',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  // The key under Escape: `²` on a French keyboard, matched by its code either way.
  Backquote: '`',
  ShiftLeft: '⇧',
  ShiftRight: '⇧',
  BracketLeft: '[',
  BracketRight: ']',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  NumpadDecimal: 'Num .',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num −',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
}

/** The keys whose name is a word, and so differs between languages. */
export type NamedKey =
  | 'Space'
  | 'Enter'
  | 'Escape'
  | 'Delete'
  | 'Backspace'
  | 'Tab'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown'

const NAMED_KEYS: readonly NamedKey[] = [
  'Space',
  'Enter',
  'Escape',
  'Delete',
  'Backspace',
  'Tab',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]

function isNamedKey(code: string): code is NamedKey {
  return NAMED_KEYS.some(candidate => candidate === code)
}

function keyGlyph(code: string, keyName: (code: NamedKey) => string): string {
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`
  if (isNamedKey(code)) return keyName(code)

  // A key nothing above claims reads as its code, still closer to what was pressed than nothing.
  return KEY_GLYPHS[code] ?? code
}

/**
 * Every key a direction answers to, as a BARE code: motion is matched on `event.code` and never
 * through `signatureOf`, boost being Shift itself. The arrows are a second key for the ground plane.
 */
export const DEFAULT_MOTION: Record<MotionId, readonly Signature[]> = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  down: ['KeyQ'],
  up: ['KeyE'],
  boost: ['ShiftLeft'],
}
