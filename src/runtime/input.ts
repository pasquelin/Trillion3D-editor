import type { Input } from '@game'
import { createInputActions, type GamepadState, type InputActions } from './inputActions'
import { withDefaultInputMaps, type InputMap } from './inputMap'

/**
 * The keyboard, the mouse and the gamepads as scripts read them: held now, or went down or up
 * since the last frame. Keys by `KeyboardEvent.code` (`KeyE`, `Space`), by a name (`space`,
 * `shift`, `up`), or by the character a key types (`e`, `1`), which follows the user's keyboard
 * layout. Over them, AI Desktop Studio's named actions (`axis('steer')`, `axis2('move')`,
 * `button('jump')`), read from the project's control maps (`Controls/*.input.json`).
 */
export type GameInput = Input & {
  /** The named actions, resolved once a frame by `sample`. */
  readonly actions: InputActions
  /** Once a frame, before the scripts: the actions read the keys, the mouse and the gamepads. */
  sample(): void
  /** Clears the edges; once a frame, after the scripts ran. */
  endFrame(): void
  /** The project's control maps, completed by the three played contexts, read from now on. */
  useMaps(maps: readonly InputMap[]): void
  /**
   * Keys the engine's own controls hear from the game alone (`feed`), never from the keyboard:
   * the game decides what they mean (`characterKeys.ts`). Scripts still read them.
   */
  withhold(codes: readonly string[]): void
  /** A key the game hands the engine's controls, down or up; the scripts never see it. */
  feed(type: 'keydown' | 'keyup', code: string): void
  dispose(): void
}

const ALIASES: Record<string, readonly string[]> = {
  space: ['Space'],
  enter: ['Enter', 'NumpadEnter'],
  escape: ['Escape'],
  esc: ['Escape'],
  tab: ['Tab'],
  backspace: ['Backspace'],
  shift: ['ShiftLeft', 'ShiftRight'],
  control: ['ControlLeft', 'ControlRight'],
  ctrl: ['ControlLeft', 'ControlRight'],
  alt: ['AltLeft', 'AltRight'],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
}

/** Keys held, pressed or released: each by its code, and the character it typed. */
type KeySet = Map<string, string>

function matches(keys: KeySet, name: string): boolean {
  if (name.length === 1) {
    const char = name.toLowerCase()
    const digit = /\d/.test(char) ? [`Digit${char}`, `Numpad${char}`] : []
    for (const [code, typed] of keys) if (typed === char || digit.includes(code)) return true
    return false
  }
  const lower = name.toLowerCase()
  const aliases = ALIASES[lower]
  for (const code of keys.keys())
    if (code.toLowerCase() === lower || aliases?.includes(code)) return true
  return false
}

/** A key typed into a field is the field's, not the game's. */
function editable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
}

/** The connected standard gamepads, as the browser reads them now. */
function connectedPads(view: Window | null): GamepadState[] {
  const pads = view?.navigator.getGamepads?.() ?? []
  return pads.flatMap(pad =>
    pad?.connected
      ? [{ mapping: pad.mapping, axes: pad.axes, buttons: pad.buttons.map(b => b.value) }]
      : [],
  )
}

/** What a fed key types, for a listener that reads `key` rather than `code`. */
const typedBy = (code: string) =>
  code === 'Space' ? ' ' : code.startsWith('Key') ? code.slice(3).toLowerCase() : code

/**
 * `keys` hears the keyboard, `pointer` the mouse. The keys are heard on the window, before
 * anything else on the page: a withheld key goes no further. `report` hears what a control map
 * cannot do (a context pushed that no map declares, an action overwritten).
 */
export function createInput(
  keys: Document,
  pointer: HTMLElement,
  report?: (text: string) => void,
): GameInput {
  const held: KeySet = new Map()
  const pressed: KeySet = new Map()
  const released: KeySet = new Map()
  const buttons = new Set<number>()
  const clicked = new Set<number>()
  const withheld = new Set<string>()
  const fed = new WeakSet<Event>()
  const view = keys.defaultView
  let actions = createInputActions(withDefaultInputMaps([]), report)

  const keep = (event: KeyboardEvent) => {
    if (!withheld.has(event.code) || editable(event.target)) return
    event.stopImmediatePropagation()
    event.preventDefault()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (fed.has(event) || editable(event.target)) return
    keep(event)
    if (held.has(event.code)) return
    const typed = event.key.length === 1 ? event.key.toLowerCase() : ''
    held.set(event.code, typed)
    pressed.set(event.code, typed)
  }
  const onKeyUp = (event: KeyboardEvent) => {
    if (fed.has(event)) return
    keep(event)
    const typed = held.get(event.code)
    if (typed === undefined) return
    held.delete(event.code)
    released.set(event.code, typed)
  }
  const onPointerDown = (event: PointerEvent) => {
    buttons.add(event.button)
    clicked.add(event.button)
  }
  const onPointerUp = (event: PointerEvent) => buttons.delete(event.button)
  // A window that loses the focus never hears the key go up: it would stay held for ever.
  const onBlur = () => {
    for (const [code, typed] of held) released.set(code, typed)
    held.clear()
    buttons.clear()
  }

  // Heard first, on the window, so a withheld key reaches nothing else.
  const ears: Pick<Window, 'addEventListener' | 'removeEventListener'> = view ?? keys
  ears.addEventListener('keydown', onKeyDown, true)
  ears.addEventListener('keyup', onKeyUp, true)
  keys.addEventListener('pointerup', onPointerUp)
  pointer.addEventListener('pointerdown', onPointerDown)
  view?.addEventListener('blur', onBlur)

  return {
    get actions() {
      return actions
    },
    down: name => matches(held, name),
    pressed: name => matches(pressed, name),
    released: name => matches(released, name),
    axis: (first: string, second?: string) =>
      second === undefined
        ? actions.axis(first)
        : Number(matches(held, second)) - Number(matches(held, first)),
    axis2: action => actions.axis2(action),
    button: action => actions.button(action),
    pushContext: id => actions.push(id),
    popContext: id => actions.pop(id),
    mouseDown: (button = 0) => buttons.has(button),
    mousePressed: (button = 0) => clicked.has(button),
    sample() {
      actions.sample({
        held: new Set(held.keys()),
        tapped: new Set(pressed.keys()),
        pointerDown: buttons.has(0),
        gamepads: connectedPads(view),
      })
    },
    endFrame() {
      pressed.clear()
      released.clear()
      clicked.clear()
    },
    useMaps(maps) {
      actions = createInputActions(withDefaultInputMaps(maps), report)
    },
    withhold(codes) {
      withheld.clear()
      for (const code of codes) withheld.add(code)
    },
    feed(type, code) {
      const event = new KeyboardEvent(type, { code, key: typedBy(code), bubbles: true })
      fed.add(event)
      keys.dispatchEvent(event)
    },
    dispose() {
      ears.removeEventListener('keydown', onKeyDown, true)
      ears.removeEventListener('keyup', onKeyUp, true)
      keys.removeEventListener('pointerup', onPointerUp)
      pointer.removeEventListener('pointerdown', onPointerDown)
      view?.removeEventListener('blur', onBlur)
    },
  }
}
