/**
 * Whether the target is a field — a box one types or picks in — rather than the row around it: a
 * field inside a row owes its double-click to its words and its right-click to the native
 * clipboard menu, which Chromium never opens once the row has called `preventDefault`. A key asks
 * `takesKey`, which knows which keys each control uses.
 */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
}

/** The inputs no key writes into: a tick, a choice, a colour, a file, a slider, a button. */
const UNWRITTEN_INPUTS: ReadonlySet<string> = new Set([
  'checkbox',
  'radio',
  'color',
  'file',
  'range',
  'button',
  'submit',
  'reset',
  'image',
  'hidden',
])

/** The inputs Enter and Space press, as they press a button: all of those but a slider. */
const PRESSED_INPUTS: ReadonlySet<string> = new Set(
  [...UNWRITTEN_INPUTS].filter(type => type !== 'range' && type !== 'hidden'),
)

const roles = (names: readonly string[]): string => names.map(name => `[role="${name}"]`).join(', ')

/** What Enter and Space press: a button, a link, a fold, and the controls that stand for them. */
const PRESSED = [
  'button',
  'a[href]',
  'summary',
  roles([
    'button',
    'checkbox',
    'radio',
    'tab',
    'menuitem',
    'menuitemcheckbox',
    'menuitemradio',
    'switch',
    'option',
  ]),
].join(', ')

/** The widgets whose arrows step through them: around the focus, as a tree hears its rows'. */
const STEPPED = roles([
  'slider',
  'spinbutton',
  'radio',
  'radiogroup',
  'tab',
  'tablist',
  'menu',
  'menubar',
  'menuitem',
  'option',
  'listbox',
  'tree',
  'treeitem',
  'grid',
])

/** Where Escape closes what is open before it reaches the page: a menu. */
const CLOSED_BY_ESCAPE = roles(['menu', 'menubar'])

const ARROWS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'])

/** What a native slider or list also steps by, besides the arrows. */
const STRIDES: ReadonlySet<string> = new Set(['Home', 'End', 'PageUp', 'PageDown'])

/**
 * Whether a field keeps its keys whole: a caret writes, steps, commits on Enter and gives up on
 * Escape, and a native list types ahead. Plus the code editor: Monaco types into an EditContext
 * `div`, which is no field.
 */
function writes(target: HTMLElement): boolean {
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true
  if (target instanceof HTMLSelectElement) return true
  if (target instanceof HTMLInputElement) return !UNWRITTEN_INPUTS.has(target.type)
  return target.closest('.monaco-editor') !== null
}

/** Whether `target` is a field one types in, as `writes` says. */
export const typesIn = (target: Element): boolean => target instanceof HTMLElement && writes(target)

/**
 * Whether the focused control does something with this key, so no shortcut may take it: every key
 * of a text field or a list; Enter and Space of a button, a link, a tick, a colour square; the
 * arrows of a slider, a radio group, a tree, a menu; Escape of an open menu. Anything else — a
 * letter after a colour was picked, Delete from a layer's row, an arrow from a tick — is the
 * page's. One answer for every listener (the shortcuts, a document's keys, a panel's, a flight,
 * the canvas's held space), so a key never acts twice or not at all.
 */
export function takesKey(event: { target: EventTarget | null; key: string }): boolean {
  const { target, key } = event
  if (!(target instanceof HTMLElement)) return false
  if (writes(target)) return true
  const input = target instanceof HTMLInputElement ? target.type : null
  if (key === 'Enter' || key === ' ')
    return input === null ? target.matches(PRESSED) : PRESSED_INPUTS.has(input)
  if (input === 'range' && (ARROWS.has(key) || STRIDES.has(key))) return true
  if (ARROWS.has(key)) return input === 'radio' || target.closest(STEPPED) !== null
  if (key === 'Escape') return target.closest(CLOSED_BY_ESCAPE) !== null
  return false
}
