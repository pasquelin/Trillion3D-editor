import { act, fireEvent, setNativeValue } from './library-fixtures'

/**
 * The part of `@testing-library/user-event` (v14) the suites ported from AI Desktop Studio call,
 * so a ported suite keeps `userEvent.click`, `userEvent.keyboard('{ArrowDown}')`,
 * `userEvent.tab()`. Each gesture is the sequence a person's makes — pointer, mouse, focus, click;
 * keydown, the key's default, keyup — and a step that the page prevents stops what follows, as
 * in a browser.
 */

const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]'

function displayed(element: Element): boolean {
  for (let at: Element | null = element; at; at = at.parentElement) {
    if (at.hasAttribute('hidden')) return false
    const style = getComputedStyle(at)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

function disabled(element: Element): boolean {
  if ('disabled' in element && element.disabled === true) return true
  return element.closest('fieldset[disabled]') !== null
}

function refusesPointer(element: Element): boolean {
  for (let at: Element | null = element; at; at = at.parentElement) {
    if (getComputedStyle(at).pointerEvents === 'none') return true
  }
  return false
}

function focus(element: Element | null): void {
  act(() => {
    if (element instanceof HTMLElement || element instanceof SVGElement) element.focus()
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
}

const active = (): Element => document.activeElement ?? document.body

/** The modifiers the keyboard holds: a click made while `{Shift>}` is down is a shift-click. */
const held = { shiftKey: false, ctrlKey: false, altKey: false, metaKey: false }

// ── Pointer ──────────────────────────────────────────────────────────────────────────────────

async function hover(element: Element): Promise<void> {
  fireEvent.pointerOver(element)
  fireEvent.pointerEnter(element)
  fireEvent.mouseOver(element)
  fireEvent.mouseEnter(element)
  fireEvent.pointerMove(element)
  fireEvent.mouseMove(element)
}

async function unhover(element: Element): Promise<void> {
  fireEvent.pointerMove(element)
  fireEvent.mouseMove(element)
  fireEvent.pointerOut(element)
  fireEvent.pointerLeave(element)
  fireEvent.mouseOut(element)
  fireEvent.mouseLeave(element)
}

type Press = { button?: number; detail?: number }

async function press(element: Element, { button = 0, detail = 1 }: Press = {}): Promise<boolean> {
  if (refusesPointer(element))
    throw new Error(
      'Unable to perform pointer interaction as the element has `pointer-events: none`',
    )
  const buttons = button === 2 ? 2 : 1
  await hover(element)
  fireEvent.pointerDown(element, { button, buttons, pointerType: 'mouse', detail, ...held })
  if (disabled(element)) return false
  const focusing = fireEvent.mouseDown(element, { button, buttons, detail, ...held })
  if (focusing) focus(element.closest(FOCUSABLE))
  fireEvent.pointerUp(element, { button, pointerType: 'mouse', detail, ...held })
  fireEvent.mouseUp(element, { button, detail, ...held })
  return true
}

async function click(element: Element): Promise<void> {
  if (await press(element)) fireEvent.click(element, { button: 0, detail: 1, ...held })
}

async function dblClick(element: Element): Promise<void> {
  if (!(await press(element))) return
  fireEvent.click(element, { button: 0, detail: 1, ...held })
  await press(element, { detail: 2 })
  fireEvent.click(element, { button: 0, detail: 2, ...held })
  fireEvent.dblClick(element, { button: 0, detail: 2, ...held })
}

async function contextMenu(element: Element): Promise<void> {
  if (!(await press(element, { button: 2 }))) return
  fireEvent.contextMenu(element, { button: 2, ...held })
}

type PointerAction = { keys?: string; target?: Element }

async function pointer(actions: PointerAction | readonly PointerAction[]): Promise<void> {
  for (const action of Array.isArray(actions) ? actions : [actions]) {
    const target = action.target ?? active()
    if (action.keys?.includes('MouseRight')) await contextMenu(target)
    else if (action.keys?.includes('MouseLeft')) await click(target)
    else await hover(target)
  }
}

// ── Keyboard ─────────────────────────────────────────────────────────────────────────────────

const MODIFIERS: Record<string, 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'> = {
  Shift: 'shiftKey',
  Control: 'ctrlKey',
  Alt: 'altKey',
  Meta: 'metaKey',
}

function codeOf(key: string): string {
  if (key === ' ') return 'Space'
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`
  if (/^\d$/.test(key)) return `Digit${key}`
  if (key in MODIFIERS) return `${key}Left`
  return key
}

function keyOfCode(code: string): string {
  if (code === 'Space') return ' '
  if (/^Key[A-Z]$/.test(code)) return held.shiftKey ? code.slice(3) : code.slice(3).toLowerCase()
  if (/^Digit\d$/.test(code)) return code.slice(5)
  return code.replace(/(Left|Right)$/, '')
}

type Stroke = { key: string; code: string; release: boolean; hold: boolean }

/** `{Enter}`, `{Shift>}`, `{/Shift}`, `[KeyA]`, `{{` and plain characters, as user-event reads them. */
function strokes(text: string): Stroke[] {
  const out: Stroke[] = []
  for (let at = 0; at < text.length;) {
    const char = text[at] ?? ''
    const close = char === '{' ? '}' : char === '[' ? ']' : null
    if (close && text[at + 1] === char) {
      out.push({ key: char, code: codeOf(char), release: true, hold: false })
      at += 2
      continue
    }
    if (close) {
      const end = text.indexOf(close, at)
      let name = text.slice(at + 1, end)
      const release = name.startsWith('/')
      if (release) name = name.slice(1)
      const hold = name.endsWith('>')
      if (hold) name = name.slice(0, -1)
      const key = close === ']' ? keyOfCode(name) : name
      out.push({ key, code: close === ']' ? name : codeOf(name), release, hold })
      at = end + 1
      continue
    }
    out.push({ key: char, code: codeOf(char), release: false, hold: false })
    at += 1
  }
  return out
}

type Editable = HTMLInputElement | HTMLTextAreaElement

function editable(element: Element): element is Editable {
  return (
    (element instanceof HTMLTextAreaElement ||
      (element instanceof HTMLInputElement &&
        !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'].includes(
          element.type,
        ))) &&
    !element.readOnly &&
    !element.disabled
  )
}

function selection(field: Editable): [number, number] {
  try {
    const start = field.selectionStart ?? field.value.length
    return [start, field.selectionEnd ?? start]
  } catch {
    // An input type with no selection (number, email): typing lands at the end.
    return [field.value.length, field.value.length]
  }
}

function edit(
  field: Editable,
  replace: (value: string, start: number, end: number) => [string, number],
) {
  const [start, end] = selection(field)
  const [value, caret] = replace(field.value, start, end)
  setNativeValue(field, value)
  try {
    field.setSelectionRange(caret, caret)
  } catch {
    // No selection on this input type.
  }
  fireEvent.input(field, { inputType: 'insertText' })
}

function activate(element: Element): void {
  fireEvent.click(element, { button: 0, detail: 0 })
}

function keyDefault(target: Element, stroke: Stroke): void {
  const { key } = stroke
  const typing = !held.ctrlKey && !held.metaKey
  if (key === 'Tab') {
    moveFocus(held.shiftKey)
    return
  }
  if (key === 'Enter') {
    if (target instanceof HTMLButtonElement || (target instanceof HTMLAnchorElement && target.href))
      activate(target)
    else if (target instanceof HTMLInputElement && target.form) target.form.requestSubmit()
    return
  }
  if (!editable(target)) return
  if (key === 'Backspace')
    edit(target, (value, start, end) =>
      start === end
        ? [value.slice(0, Math.max(0, start - 1)) + value.slice(end), Math.max(0, start - 1)]
        : [value.slice(0, start) + value.slice(end), start],
    )
  else if (key === 'Delete')
    edit(target, (value, start, end) => [
      value.slice(0, start) + value.slice(start === end ? end + 1 : end),
      start,
    ])
  else if (key.length === 1 && typing)
    edit(target, (value, start, end) => [value.slice(0, start) + key + value.slice(end), start + 1])
}

const SPACE_ACTIVATES = (element: Element): boolean =>
  element instanceof HTMLButtonElement ||
  (element instanceof HTMLInputElement && ['checkbox', 'radio', 'button'].includes(element.type))

async function keyboard(text: string): Promise<void> {
  for (const stroke of strokes(text)) {
    const modifier = MODIFIERS[stroke.key]
    if (!stroke.release || stroke.hold) {
      if (modifier) held[modifier] = true
      const target = active()
      const proceed = fireEvent.keyDown(target, { key: stroke.key, code: stroke.code, ...held })
      if (proceed && !modifier) {
        if (stroke.key.length === 1) keyPress(target, stroke)
        keyDefault(target, stroke)
      }
      if (stroke.hold) continue
    }
    const target = active()
    if (modifier) held[modifier] = false
    const proceed = fireEvent.keyUp(target, { key: stroke.key, code: stroke.code, ...held })
    if (proceed && stroke.key === ' ' && SPACE_ACTIVATES(target)) activate(target)
  }
}

function keyPress(target: Element, stroke: Stroke): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keypress', {
        key: stroke.key,
        code: stroke.code,
        bubbles: true,
        cancelable: true,
        ...held,
      }),
    )
  })
}

function tabbable(): HTMLElement[] {
  const found = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    element => element.tabIndex >= 0 && !disabled(element) && displayed(element),
  )
  // One stop per radio group: the checked one, else the first.
  const groups = new Map<string, HTMLInputElement[]>()
  for (const element of found)
    if (element instanceof HTMLInputElement && element.type === 'radio' && element.name)
      groups.set(element.name, [...(groups.get(element.name) ?? []), element])
  const kept = found.filter(element => {
    if (!(element instanceof HTMLInputElement) || element.type !== 'radio' || !element.name)
      return true
    const group = groups.get(element.name) ?? []
    return element === (group.find(radio => radio.checked) ?? group[0])
  })
  const positive = kept
    .filter(element => element.tabIndex > 0)
    .sort((a, b) => a.tabIndex - b.tabIndex)
  return [...positive, ...kept.filter(element => element.tabIndex === 0)]
}

function moveFocus(backwards: boolean): void {
  const order = tabbable()
  if (order.length === 0) return
  const from = order.indexOf(
    document.activeElement instanceof HTMLElement ? document.activeElement : document.body,
  )
  const next =
    from === -1
      ? backwards
        ? order[order.length - 1]
        : order[0]
      : order[(from + (backwards ? -1 : 1) + order.length) % order.length]
  focus(next ?? null)
}

async function tab({ shift = false }: { shift?: boolean } = {}): Promise<void> {
  await keyboard(shift ? '{Shift>}{Tab}{/Shift}' : '{Tab}')
}

// ── Fields ───────────────────────────────────────────────────────────────────────────────────

async function type(
  element: Element,
  text: string,
  { skipClick = false }: { skipClick?: boolean } = {},
): Promise<void> {
  if (!skipClick) await click(element)
  if (editable(element)) {
    const end = element.value.length
    try {
      element.setSelectionRange(end, end)
    } catch {
      // No selection on this input type.
    }
  }
  await keyboard(text)
}

async function clear(element: Element): Promise<void> {
  focus(element)
  if (!editable(element)) return
  setNativeValue(element, '')
  fireEvent.input(element, { inputType: 'deleteContentBackward' })
}

async function selectOptions(element: Element, values: string | readonly string[]): Promise<void> {
  const wanted = typeof values === 'string' ? [values] : values
  if (element instanceof HTMLSelectElement) {
    for (const option of element.options)
      option.selected = wanted.includes(option.value) || wanted.includes(option.text)
    fireEvent.input(element)
    fireEvent.change(element)
    return
  }
  for (const option of element.querySelectorAll('[role="option"]'))
    if (wanted.includes(option.textContent?.trim() ?? '')) await click(option)
}

/**
 * user-event's `delay: 0`: each gesture ends by yielding one macrotask, inside `act`, so what the
 * gesture started — a promise the handler awaits — has settled when the suite reads the result.
 */
function settled<Args extends unknown[]>(gesture: (...args: Args) => Promise<void>) {
  return async (...args: Args): Promise<void> => {
    await gesture(...args)
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 0))
    })
  }
}

const api = {
  click: settled(click),
  dblClick: settled(dblClick),
  hover: settled(hover),
  unhover: settled(unhover),
  keyboard: settled(keyboard),
  tab: settled(tab),
  type: settled(type),
  clear: settled(clear),
  selectOptions: settled(selectOptions),
  pointer: settled(pointer),
}

export type UserEvent = typeof api

/** `setup()` hands back the same gestures: none of these suites passes it an option it reads. */
const userEvent = { ...api, setup: (): UserEvent => api }

export default userEvent
