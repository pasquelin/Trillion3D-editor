import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { FIELD_ROW } from '@/components/panelStyles'

/**
 * The part of `@testing-library/react` the suites ported from AI Desktop Studio call — `render`,
 * `screen`, `within`, `fireEvent`, `waitFor`, `renderHook` — on React's own `act` and jsdom, so a
 * ported suite keeps its lines and changes only its imports. The editor does not depend on
 * Testing Library: every suite that renders goes through this file.
 *
 * Queries follow Testing Library's rules where the suites lean on them: an element hidden from
 * the accessibility tree is not found by role, a name is the accessible name, whitespace is
 * collapsed before matching, and `getBy` insists on exactly one.
 */

// React warns about every update outside `act` unless the environment says it is a test.
Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)

export { act }

/** How long an awaited query may wait — ADS's `AWAITED_QUERY_MS`, its own reasons included. */
export const AWAITED_QUERY_MS = 3000

type Mounted = { root: Root; container: HTMLElement }
const mounted: Mounted[] = []

export type RenderResult = {
  container: HTMLElement
  baseElement: HTMLElement
  rerender: (ui: ReactElement) => void
  unmount: () => void
}

export function render(ui: ReactElement): RenderResult {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => root.render(ui))
  mounted.push({ root, container })
  return {
    container,
    baseElement: document.body,
    rerender: next => act(() => root.render(next)),
    unmount: () => act(() => root.unmount()),
  }
}

export function cleanup(): void {
  for (const { root, container } of mounted.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  document.body.replaceChildren()
}

export type RenderHookResult<Result, Props> = {
  result: { readonly current: Result }
  rerender: (props?: Props) => void
  unmount: () => void
}

export function renderHook<Result, Props>(
  hook: (props: Props) => Result,
  options: { initialProps?: Props } = {},
): RenderHookResult<Result, Props> {
  const result: { current: Result | undefined } = { current: undefined }
  function Probe({ props }: { props: Props }) {
    result.current = hook(props)
    return null
  }
  // `as`: with no `initialProps` the hook is called with nothing, as Testing Library does.
  let props = options.initialProps as Props
  const view = render(createElement(Probe, { props }))
  return {
    result: {
      get current(): Result {
        // `as`: set by the first render above, which `render` runs synchronously inside `act`.
        return result.current as Result
      },
    },
    rerender: next => {
      if (next !== undefined) props = next
      view.rerender(createElement(Probe, { props }))
    },
    unmount: view.unmount,
  }
}

export async function waitFor<T>(
  callback: () => T | Promise<T>,
  { timeout = AWAITED_QUERY_MS, interval = 20 }: { timeout?: number; interval?: number } = {},
): Promise<T> {
  const start = Date.now()
  for (;;) {
    try {
      return await callback()
    } catch (error) {
      if (Date.now() - start > timeout) throw error
    }
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, interval))
    })
  }
}

/** An attribute value inside `[x="…"]`: jsdom has no `CSS.escape`. */
const quoted = (value: string): string => value.replace(/["\\]/g, '\\$&')

// ── Roles and names ──────────────────────────────────────────────────────────────────────────

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

function inputRole(input: HTMLInputElement): string | null {
  const type = (input.getAttribute('type') ?? 'text').toLowerCase()
  if (type === 'hidden') return null
  if (type === 'checkbox') return 'checkbox'
  if (type === 'radio') return 'radio'
  if (type === 'range') return 'slider'
  if (type === 'number') return 'spinbutton'
  if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button'
  if (input.hasAttribute('list')) return 'combobox'
  return type === 'search' ? 'searchbox' : 'textbox'
}

const IMPLICIT: Record<string, (element: Element) => string | null> = {
  a: element => (element.hasAttribute('href') ? 'link' : null),
  article: () => 'article',
  aside: () => 'complementary',
  button: () => 'button',
  dialog: () => 'dialog',
  fieldset: () => 'group',
  // Outside any article or section, which is the only place the studio puts one.
  footer: () => 'contentinfo',
  form: () => 'form',
  hr: () => 'separator',
  img: element => (element.getAttribute('alt') === '' ? 'presentation' : 'img'),
  input: element => (element instanceof HTMLInputElement ? inputRole(element) : null),
  li: () => 'listitem',
  main: () => 'main',
  nav: () => 'navigation',
  ol: () => 'list',
  option: () => 'option',
  output: () => 'status',
  p: () => 'paragraph',
  progress: () => 'progressbar',
  section: element => (element.hasAttribute('aria-label') ? 'region' : null),
  select: element =>
    element instanceof HTMLSelectElement && (element.multiple || element.size > 1)
      ? 'listbox'
      : 'combobox',
  table: () => 'table',
  td: () => 'cell',
  textarea: () => 'textbox',
  th: () => 'columnheader',
  tr: () => 'row',
  ul: () => 'list',
}

export function roleOf(element: Element): string | null {
  const explicit = element.getAttribute('role')?.trim().split(/\s+/)[0]
  if (explicit) return explicit
  const tag = element.tagName.toLowerCase()
  if (HEADINGS.has(tag)) return 'heading'
  return IMPLICIT[tag]?.(element) ?? null
}

/** Hidden from the accessibility tree: `hidden`, `aria-hidden`, or not displayed — up the tree. */
export function isInaccessible(element: Element): boolean {
  for (let at: Element | null = element; at; at = at.parentElement) {
    if (at.hasAttribute('hidden') || at.getAttribute('aria-hidden') === 'true') return true
    const style = getComputedStyle(at)
    if (style.display === 'none' || style.visibility === 'hidden') return true
  }
  return false
}

/** The roles whose name is read off their content when nothing else names them. */
const NAMED_BY_CONTENT = new Set([
  'button',
  'cell',
  'checkbox',
  'columnheader',
  'gridcell',
  'heading',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'row',
  'rowheader',
  'switch',
  'tab',
  'tooltip',
  'treeitem',
])

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** A name keeps its non-breaking spaces (`42 %`): only ASCII whitespace collapses, as in ADS. */
const collapseName = (text: string): string => text.replace(/[ \t\n\r\f]+/g, ' ').trim()

function textOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof Element)) return ''
  if (node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('hidden')) return ''
  const label = node.getAttribute('aria-label')?.trim()
  if (label) return ` ${label} `
  if (node instanceof HTMLImageElement) return node.alt
  if (node instanceof HTMLInputElement && ['button', 'submit'].includes(node.type))
    return node.value
  const inline = ['span', 'a', 'b', 'i', 'em', 'strong', 'kbd', 'code', 'small', 'label']
  const parts = [...node.childNodes].map(textOf).join('')
  return inline.includes(node.tagName.toLowerCase()) ? parts : ` ${parts} `
}

function labelsOf(element: Element): string {
  const named: string[] = []
  if (element.id) {
    for (const label of document.querySelectorAll(`label[for="${quoted(element.id)}"]`))
      named.push(textOf(label))
  }
  const wrapping = element.closest('label')
  if (wrapping) named.push(textOf(wrapping))
  return collapseName(named.join(' '))
}

export function accessibleName(element: Element): string {
  const labelledBy = element.getAttribute('aria-labelledby')
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map(id => document.getElementById(id))
      .map(found => (found ? textOf(found) : ''))
      .join(' ')
    if (collapseName(text)) return collapseName(text)
  }
  const label = element.getAttribute('aria-label')
  if (label && label.trim()) return collapseName(label)
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  ) {
    const labelled = labelsOf(element)
    if (labelled) return labelled
  }
  if (element instanceof HTMLImageElement && element.alt) return collapseName(element.alt)
  const role = roleOf(element)
  if (role && NAMED_BY_CONTENT.has(role)) {
    const content = collapseName([...element.childNodes].map(textOf).join(''))
    if (content) return content
  }
  const title = element.getAttribute('title')
  if (title) return collapseName(title)
  if (element instanceof HTMLInputElement && element.placeholder)
    return collapseName(element.placeholder)
  return ''
}

// ── Matching ─────────────────────────────────────────────────────────────────────────────────

export type Matcher = string | RegExp | ((content: string, element: Element | null) => boolean)

type TextOptions = { exact?: boolean; selector?: string; normalizer?: (text: string) => string }

function matches(text: string, element: Element | null, matcher: Matcher, exact = true): boolean {
  if (typeof matcher === 'function') return matcher(text, element)
  if (matcher instanceof RegExp) return matcher.test(text)
  return exact ? text === matcher : text.toLowerCase().includes(matcher.toLowerCase())
}

export type RoleOptions = {
  name?: Matcher
  hidden?: boolean
  selected?: boolean
  checked?: boolean
  pressed?: boolean
  expanded?: boolean
  level?: number
  current?: boolean | string
}

function ariaState(element: Element, attribute: string): boolean | undefined {
  const value = element.getAttribute(attribute)
  return value === null ? undefined : value === 'true'
}

function checkedOf(element: Element): boolean | undefined {
  if (element instanceof HTMLInputElement && ['checkbox', 'radio'].includes(element.type))
    return element.checked
  return ariaState(element, 'aria-checked')
}

function levelOf(element: Element): number | undefined {
  const level = element.getAttribute('aria-level')
  if (level) return Number(level)
  const tag = element.tagName.toLowerCase()
  return HEADINGS.has(tag) ? Number(tag.slice(1)) : undefined
}

function withRole(element: Element, role: string, options: RoleOptions): boolean {
  if (roleOf(element) !== role) return false
  if (!options.hidden && isInaccessible(element)) return false
  if (
    options.selected !== undefined &&
    (ariaState(element, 'aria-selected') ?? false) !== options.selected
  )
    return false
  if (options.checked !== undefined && (checkedOf(element) ?? false) !== options.checked)
    return false
  if (
    options.pressed !== undefined &&
    (ariaState(element, 'aria-pressed') ?? false) !== options.pressed
  )
    return false
  if (
    options.expanded !== undefined &&
    (ariaState(element, 'aria-expanded') ?? false) !== options.expanded
  )
    return false
  if (options.level !== undefined && levelOf(element) !== options.level) return false
  if (options.current !== undefined) {
    const current = element.getAttribute('aria-current')
    const isCurrent = current !== null && current !== 'false'
    const wanted =
      typeof options.current === 'boolean'
        ? isCurrent === options.current
        : current === options.current
    if (!wanted) return false
  }
  return options.name === undefined || matches(accessibleName(element), element, options.name)
}

/** What `getByText` reads: the element's own text nodes, not its descendants'. */
function ownText(element: Element): string {
  return [...element.childNodes]
    .filter(child => child.nodeType === Node.TEXT_NODE)
    .map(child => child.textContent ?? '')
    .join('')
}

function describe(kind: string, matcher: unknown): string {
  return `${kind} ${matcher instanceof RegExp ? String(matcher) : JSON.stringify(matcher)}`
}

function one<T>(found: T[], what: string): T {
  const [only] = found
  if (found.length > 1) throw new Error(`Found ${found.length} elements by ${what}`)
  if (!only) throw new Error(`Unable to find an element by ${what}`)
  return only
}

function atMostOne<T>(found: T[], what: string): T | null {
  if (found.length > 1) throw new Error(`Found ${found.length} elements by ${what}`)
  return found[0] ?? null
}

function some<T>(found: T[], what: string): T[] {
  if (found.length === 0) throw new Error(`Unable to find an element by ${what}`)
  return found
}

function queriesFor(scope: () => HTMLElement) {
  const all = (): HTMLElement[] => [...scope().querySelectorAll<HTMLElement>('*')]

  const queryAllByRole = (role: string, options: RoleOptions = {}): HTMLElement[] =>
    all().filter(element => withRole(element, role, options))

  const queryAllByText = (text: Matcher, options: TextOptions = {}): HTMLElement[] =>
    all()
      .filter(element => !['SCRIPT', 'STYLE'].includes(element.tagName))
      .filter(element => !options.selector || element.matches(options.selector))
      .filter(element => {
        const read = (options.normalizer ?? collapse)(ownText(element))
        return matches(read, element, text, options.exact ?? true)
      })

  const controlOf = (label: Element): HTMLElement | null => {
    const target = label.getAttribute('for')
    if (target) return document.getElementById(target)
    return label.querySelector<HTMLElement>('input, select, textarea, button')
  }

  const queryAllByLabelText = (text: Matcher, options: TextOptions = {}): HTMLElement[] => {
    const exact = options.exact ?? true
    const fromLabels = [...scope().querySelectorAll('label')]
      .filter(label => matches(collapse(label.textContent ?? ''), label, text, exact))
      .map(controlOf)
      .filter((found): found is HTMLElement => found !== null)
    const fromAria = all().filter(element => {
      const label = element.getAttribute('aria-label')
      if (label !== null && matches(collapse(label), element, text, exact)) return true
      const by = element.getAttribute('aria-labelledby')
      if (!by) return false
      const named = by
        .split(/\s+/)
        .map(id => document.getElementById(id)?.textContent ?? '')
        .join(' ')
      return matches(collapse(named), element, text, exact)
    })
    return [...new Set([...fromLabels, ...fromAria])]
  }

  const queryAllByTestId = (id: string): HTMLElement[] => [
    ...scope().querySelectorAll<HTMLElement>(`[data-testid="${quoted(id)}"]`),
  ]

  const queryAllByTitle = (title: Matcher): HTMLElement[] =>
    all().filter(element => {
      const held = element.getAttribute('title')
      return held !== null && matches(held, element, title)
    })

  const queryAllByDisplayValue = (value: Matcher): HTMLElement[] =>
    all().filter(
      element =>
        (element instanceof HTMLInputElement ||
          element instanceof HTMLTextAreaElement ||
          element instanceof HTMLSelectElement) &&
        matches(element.value, element, value),
    )

  const byRole = (role: string, options?: RoleOptions) =>
    describe('role', role) +
    (options?.name === undefined ? '' : ` and ${describe('name', options.name)}`)

  return {
    queryAllByRole,
    queryByRole: (role: string, options?: RoleOptions) =>
      atMostOne(queryAllByRole(role, options), byRole(role, options)),
    getAllByRole: (role: string, options?: RoleOptions) =>
      some(queryAllByRole(role, options), byRole(role, options)),
    getByRole: (role: string, options?: RoleOptions) =>
      one(queryAllByRole(role, options), byRole(role, options)),
    findByRole: (role: string, options?: RoleOptions) =>
      waitFor(() => one(queryAllByRole(role, options), byRole(role, options))),
    findAllByRole: (role: string, options?: RoleOptions) =>
      waitFor(() => some(queryAllByRole(role, options), byRole(role, options))),

    queryAllByText,
    queryByText: (text: Matcher, options?: TextOptions) =>
      atMostOne(queryAllByText(text, options), describe('text', text)),
    getAllByText: (text: Matcher, options?: TextOptions) =>
      some(queryAllByText(text, options), describe('text', text)),
    getByText: (text: Matcher, options?: TextOptions) =>
      one(queryAllByText(text, options), describe('text', text)),
    findByText: (text: Matcher, options?: TextOptions) =>
      waitFor(() => one(queryAllByText(text, options), describe('text', text))),
    findAllByText: (text: Matcher, options?: TextOptions) =>
      waitFor(() => some(queryAllByText(text, options), describe('text', text))),

    queryAllByLabelText,
    queryByLabelText: (text: Matcher, options?: TextOptions) =>
      atMostOne(queryAllByLabelText(text, options), describe('label', text)),
    getAllByLabelText: (text: Matcher, options?: TextOptions) =>
      some(queryAllByLabelText(text, options), describe('label', text)),
    getByLabelText: (text: Matcher, options?: TextOptions) =>
      one(queryAllByLabelText(text, options), describe('label', text)),
    findByLabelText: (text: Matcher, options?: TextOptions) =>
      waitFor(() => one(queryAllByLabelText(text, options), describe('label', text))),

    queryAllByTestId,
    queryByTestId: (id: string) => atMostOne(queryAllByTestId(id), describe('test id', id)),
    getByTestId: (id: string) => one(queryAllByTestId(id), describe('test id', id)),
    getAllByTestId: (id: string) => some(queryAllByTestId(id), describe('test id', id)),

    queryByTitle: (title: Matcher) => atMostOne(queryAllByTitle(title), describe('title', title)),
    getByTitle: (title: Matcher) => one(queryAllByTitle(title), describe('title', title)),
    getByDisplayValue: (value: Matcher) =>
      one(queryAllByDisplayValue(value), describe('display value', value)),
  }
}

export const screen = queriesFor(() => document.body)

export function within(element: HTMLElement) {
  return queriesFor(() => element)
}

// ── Events ───────────────────────────────────────────────────────────────────────────────────

type EventInit = Record<string, unknown> & { target?: Record<string, unknown> }

type EventSpec = { type: string; bubbles: boolean; kind: 'mouse' | 'keyboard' | 'plain' }

const EVENTS: Record<string, EventSpec> = {
  click: { type: 'click', bubbles: true, kind: 'mouse' },
  dblClick: { type: 'dblclick', bubbles: true, kind: 'mouse' },
  contextMenu: { type: 'contextmenu', bubbles: true, kind: 'mouse' },
  mouseDown: { type: 'mousedown', bubbles: true, kind: 'mouse' },
  mouseUp: { type: 'mouseup', bubbles: true, kind: 'mouse' },
  mouseMove: { type: 'mousemove', bubbles: true, kind: 'mouse' },
  pointerDown: { type: 'pointerdown', bubbles: true, kind: 'mouse' },
  pointerUp: { type: 'pointerup', bubbles: true, kind: 'mouse' },
  pointerMove: { type: 'pointermove', bubbles: true, kind: 'mouse' },
  pointerOver: { type: 'pointerover', bubbles: true, kind: 'mouse' },
  pointerOut: { type: 'pointerout', bubbles: true, kind: 'mouse' },
  pointerEnter: { type: 'pointerenter', bubbles: false, kind: 'mouse' },
  pointerLeave: { type: 'pointerleave', bubbles: false, kind: 'mouse' },
  mouseOver: { type: 'mouseover', bubbles: true, kind: 'mouse' },
  mouseOut: { type: 'mouseout', bubbles: true, kind: 'mouse' },
  mouseEnter: { type: 'mouseenter', bubbles: false, kind: 'mouse' },
  mouseLeave: { type: 'mouseleave', bubbles: false, kind: 'mouse' },
  keyDown: { type: 'keydown', bubbles: true, kind: 'keyboard' },
  keyUp: { type: 'keyup', bubbles: true, kind: 'keyboard' },
  dragStart: { type: 'dragstart', bubbles: true, kind: 'plain' },
  dragEnter: { type: 'dragenter', bubbles: true, kind: 'plain' },
  dragOver: { type: 'dragover', bubbles: true, kind: 'plain' },
  dragLeave: { type: 'dragleave', bubbles: true, kind: 'plain' },
  drop: { type: 'drop', bubbles: true, kind: 'plain' },
  dragEnd: { type: 'dragend', bubbles: true, kind: 'plain' },
  error: { type: 'error', bubbles: false, kind: 'plain' },
  load: { type: 'load', bubbles: false, kind: 'plain' },
  scroll: { type: 'scroll', bubbles: false, kind: 'plain' },
  focus: { type: 'focus', bubbles: false, kind: 'plain' },
  blur: { type: 'blur', bubbles: false, kind: 'plain' },
  input: { type: 'input', bubbles: true, kind: 'plain' },
  change: { type: 'change', bubbles: true, kind: 'plain' },
  wheel: { type: 'wheel', bubbles: true, kind: 'mouse' },
}

/** Sets `value` past React's tracker, which ignores a write made through the instance. */
export function setNativeValue(element: Element, value: unknown): void {
  const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')
  if (descriptor?.set) descriptor.set.call(element, value)
  else Reflect.set(element, 'value', value)
}

function eventFor(spec: EventSpec, init: EventInit): Event {
  const options = { bubbles: spec.bubbles, cancelable: true, composed: true, ...init }
  const event =
    spec.kind === 'mouse'
      ? new MouseEvent(spec.type, options)
      : spec.kind === 'keyboard'
        ? new KeyboardEvent(spec.type, options)
        : new Event(spec.type, options)
  // What the constructors do not carry — `dataTransfer` above all, on an event jsdom has no class for.
  for (const [key, value] of Object.entries(init)) {
    if (key === 'target' || key in event) continue
    Object.defineProperty(event, key, { value, configurable: true })
  }
  if ('dataTransfer' in init)
    Object.defineProperty(event, 'dataTransfer', {
      value: init['dataTransfer'],
      configurable: true,
    })
  return event
}

function dispatch(
  element: Element | Document | Window,
  name: string,
  init: EventInit = {},
): boolean {
  const spec = EVENTS[name]
  if (!spec) throw new Error(`No event ${name}`)
  if (init.target && element instanceof Element) {
    for (const [key, value] of Object.entries(init.target)) {
      if (key === 'value') setNativeValue(element, value)
      else Reflect.set(element, key, value)
    }
  }
  let result = true
  act(() => {
    result = element.dispatchEvent(eventFor(spec, init))
  })
  return result
}

type Fire = (element: Element | Document | Window, init?: EventInit) => boolean

/**
 * React draws `onPointerEnter` and `onMouseEnter` from the `over` and `out` events, so the
 * enters and leaves fire those too — exactly what `@testing-library/react` wraps them with.
 */
const PAIRED: Record<string, string> = {
  pointerEnter: 'pointerOver',
  pointerLeave: 'pointerOut',
  mouseEnter: 'mouseOver',
  mouseLeave: 'mouseOut',
}

export const fireEvent = Object.fromEntries(
  Object.keys(EVENTS).map(name => [
    name,
    ((element, init = {}) => {
      const pair = PAIRED[name]
      const first = dispatch(element, name, init)
      return pair ? dispatch(element, pair, init) && first : first
    }) satisfies Fire,
  ]),
) as Record<keyof typeof EVENTS, Fire> // `as`: `fromEntries` loses the keys it was built from.

/** What every tooltip drawn says: a row's sentence sits on its name, not on its control. */
export const tips = (): (string | null)[] =>
  [...document.querySelectorAll('[data-tooltip-content]')].map(one =>
    one.getAttribute('data-tooltip-content'),
  )

/** What a control's tooltip says: the sentence that explains it. */
export const tipOf = (element: Element | null): string =>
  element?.getAttribute('data-tooltip-content') ?? ''

/** The element drawn whose handle (`data-sc`, `scHandle.ts`) ends with `scId`; null for none. */
export const scElement = (scId: string): Element | null =>
  document.querySelector(`[data-sc$="${scId}"]`)

/** Whether a row or a section whose id ends with `scId` is drawn. */
export const shown = (scId: string): boolean => scElement(scId) !== null

/** The class only a property line wears (`FIELD_ROW`, `PropertyLine`): its gauge. */
const LINE = `[class*="${FIELD_ROW.split(' ')[1]}"]`

/** The property line a control stands in: its name, its control, its end column. */
export const lineOf = (control: Element | null): HTMLElement | null =>
  control?.closest<HTMLElement>(LINE) ?? null

/** A slider row's value (`SliderBox`), by its handle; throws for none. */
export function sliderOf(handle: string): HTMLElement {
  const found = document.querySelector(`[data-sc="field:${handle}"][role="slider"]`)
  if (!(found instanceof HTMLElement)) throw new Error(`no slider ${handle}`)
  return found
}

/**
 * Sets a slider row's value as a person types it (`SliderBox`): a click on its box opens the
 * typing field, then the text and Enter. A row that opens none — greyed — throws.
 */
export function typeOnSlider(slider: Element, text: string): void {
  const box = slider.closest('[data-slider-box]')
  fireEvent.pointerDown(slider, { pointerId: 1, button: 0, clientX: 0 })
  fireEvent.pointerUp(slider, { pointerId: 1, button: 0, clientX: 0 })
  const field = box?.querySelector('input')
  if (!field) throw new Error('the slider opened no field to type in')
  fireEvent.change(field, { target: { value: text } })
  fireEvent.keyDown(field, { key: 'Enter' })
}
