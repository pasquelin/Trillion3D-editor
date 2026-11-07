import { expect } from 'vitest'
import { accessibleName } from './library-fixtures'

/**
 * The `@testing-library/jest-dom` matchers the suites ported from AI Desktop Studio assert with,
 * written against jsdom: `toBeInTheDocument`, `toHaveAttribute`, `toHaveClass`, `toHaveStyle`,
 * `toHaveFocus`, `toHaveTextContent`, `toHaveValue`, `toHaveAccessibleName`, `toBeDisabled`,
 * `toBeVisible`.
 */

type Outcome = { pass: boolean; message: () => string }

const isElement = (value: unknown): value is Element => value instanceof Element

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()

function outcome(pass: boolean, what: string): Outcome {
  return { pass, message: () => (pass ? `expected not ${what}` : `expected ${what}`) }
}

function element(received: unknown, matcher: string): Element {
  if (!isElement(received))
    throw new Error(`${matcher}: received ${String(received)}, not an element`)
  return received
}

function textMatches(text: string, expected: string | RegExp): boolean {
  return typeof expected === 'string' ? text.includes(expected) : expected.test(text)
}

function valueOf(field: Element): unknown {
  if (field instanceof HTMLSelectElement)
    return field.multiple ? [...field.selectedOptions].map(option => option.value) : field.value
  if (field instanceof HTMLInputElement) {
    if (field.type === 'number' || field.type === 'range')
      return field.value === '' ? null : Number(field.value)
    return field.value
  }
  if (field instanceof HTMLTextAreaElement) return field.value
  return field.getAttribute('aria-valuenow') ?? undefined
}

/** The declarations as a dummy element normalises them, so `red` and `rgb(255, 0, 0)` compare. */
function declarations(css: string | Record<string, string | number>): [string, string][] {
  const probe = document.createElement('div')
  if (typeof css === 'string') probe.style.cssText = css
  else Object.assign(probe.style, css)
  return [...probe.style].map(name => [name, probe.style.getPropertyValue(name)])
}

function visible(at: Element): boolean {
  for (let node: Element | null = at; node; node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false
    const style = getComputedStyle(node)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')
      return false
    if (node.tagName === 'DETAILS' && node !== at && !node.hasAttribute('open')) return false
  }
  return true
}

expect.extend({
  toBeInTheDocument(received: unknown) {
    return outcome(
      isElement(received) && received.ownerDocument.contains(received),
      'element in the document',
    )
  },
  toHaveAttribute(received: unknown, name: string, expected?: unknown) {
    const at = element(received, 'toHaveAttribute')
    const has = at.hasAttribute(name)
    const value = at.getAttribute(name)
    const pass = expected === undefined ? has : has && this.equals(value, expected)
    return outcome(
      pass,
      `attribute ${name}${expected === undefined ? '' : `=${String(expected)}`}, got ${String(value)}`,
    )
  },
  toHaveClass(received: unknown, ...names: string[]) {
    const at = element(received, 'toHaveClass')
    const wanted = names.flatMap(name => name.split(/\s+/)).filter(Boolean)
    const pass =
      wanted.length === 0
        ? at.classList.length > 0
        : wanted.every(name => at.classList.contains(name))
    return outcome(pass, `class ${wanted.join(' ')}, got "${at.className}"`)
  },
  toHaveStyle(received: unknown, css: string | Record<string, string | number>) {
    const at = element(received, 'toHaveStyle')
    const computed = getComputedStyle(at)
    const pass = declarations(css).every(
      ([name, value]) => computed.getPropertyValue(name) === value,
    )
    return outcome(pass, `style ${JSON.stringify(css)}, got "${at.getAttribute('style') ?? ''}"`)
  },
  toHaveFocus(received: unknown) {
    const at = element(received, 'toHaveFocus')
    return outcome(at.ownerDocument.activeElement === at, `focus on <${at.tagName.toLowerCase()}>`)
  },
  toHaveTextContent(received: unknown, expected: string | RegExp) {
    const text = collapse(element(received, 'toHaveTextContent').textContent ?? '')
    return outcome(textMatches(text, expected), `text ${String(expected)}, got "${text}"`)
  },
  toHaveValue(received: unknown, expected: unknown) {
    const value = valueOf(element(received, 'toHaveValue'))
    return outcome(this.equals(value, expected), `value ${String(expected)}, got ${String(value)}`)
  },
  toHaveAccessibleName(received: unknown, expected?: string | RegExp) {
    const name = accessibleName(element(received, 'toHaveAccessibleName'))
    const pass =
      expected === undefined
        ? name !== ''
        : typeof expected === 'string'
          ? name === expected
          : expected.test(name)
    return outcome(pass, `accessible name ${String(expected)}, got "${name}"`)
  },
  toBeDisabled(received: unknown) {
    const at = element(received, 'toBeDisabled')
    const pass =
      ('disabled' in at && at.disabled === true) || at.closest('fieldset[disabled]') !== null
    return outcome(pass, 'disabled element')
  },
  toBeVisible(received: unknown) {
    const at = element(received, 'toBeVisible')
    return outcome(at.ownerDocument.contains(at) && visible(at), 'visible element')
  },
})

/**
 * Declared on Vitest's own interface, which is the one place a `type` cannot do: matchers are
 * added to `Matchers` by declaration merging, under its own parameter names — `R`, what an
 * assertion returns, and `T`, what it was handed, which none of these reads.
 */
declare module 'vitest' {
  interface Matchers<R, T> {
    toBeInTheDocument(): R
    toHaveAttribute(name: string, value?: unknown): R
    toHaveClass(...names: string[]): R
    toHaveStyle(css: string | Record<string, string | number>): R
    toHaveFocus(): R
    toHaveTextContent(text: string | RegExp): R
    toHaveValue(value: unknown): R
    toHaveAccessibleName(name?: string | RegExp): R
    toBeDisabled(): R
    toBeVisible(): R
  }
}
