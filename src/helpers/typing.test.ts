// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { takesKey } from './typing'

/** A control of the page, made from its markup: what a key lands on. */
function control(markup: string, selector = '[data-at]'): Element {
  document.body.innerHTML = markup
  const found = document.querySelector(selector)
  if (!found) throw new Error(`nothing at ${selector}`)
  return found
}

const takes = (target: Element, key: string): boolean => takesKey({ target, key })

afterEach(() => {
  document.body.replaceChildren()
})

describe('who a key belongs to', () => {
  it('gives a text field, a text area and a list every key, ⌘ chords aside', () => {
    for (const markup of [
      '<input data-at>',
      '<input data-at type="number">',
      '<input data-at type="date">',
      '<textarea data-at></textarea>',
      '<select data-at><option>a</option></select>',
    ])
      for (const key of ['b', 'Delete', 'Backspace', 'ArrowLeft', 'Enter', ' ', 'Escape'])
        expect(takes(control(markup), key), `${markup} ${key}`).toBe(true)
  })

  it('gives the code editor its keys: it types into an element that is no field', () => {
    const line = control('<div class="monaco-editor"><div data-at></div></div>')

    expect(takes(line, 'b')).toBe(true)
  })

  it('gives Enter and Space to what they press, and nothing else', () => {
    for (const markup of [
      '<button data-at></button>',
      '<a data-at href="#"></a>',
      '<details><summary data-at></summary></details>',
      '<input data-at type="checkbox">',
      '<input data-at type="radio">',
      '<input data-at type="color">',
      '<div data-at role="switch" tabindex="0"></div>',
      '<div data-at role="menuitem" tabindex="0"></div>',
    ]) {
      const target = control(markup)
      expect(takes(target, 'Enter'), markup).toBe(true)
      expect(takes(target, ' '), markup).toBe(true)
      expect(takes(target, 'b'), markup).toBe(false)
      expect(takes(target, 'Delete'), markup).toBe(false)
    }
  })

  it('gives the arrows to what steps through them, never to a tick or a button', () => {
    const stepped = [
      '<input data-at type="range">',
      '<input data-at type="radio">',
      '<ul role="tree"><li data-at role="treeitem" tabindex="0"></li></ul>',
      '<div role="listbox"><div data-at role="option" tabindex="0"></div></div>',
      '<div data-at role="slider" tabindex="0"></div>',
    ]
    for (const markup of stepped) expect(takes(control(markup), 'ArrowUp'), markup).toBe(true)
    for (const markup of ['<input data-at type="checkbox">', '<button data-at></button>'])
      expect(takes(control(markup), 'ArrowUp'), markup).toBe(false)
    expect(takes(control('<input data-at type="range">'), 'End')).toBe(true)
  })

  it('gives a slider row’s box its strides and the Enter that types it, as a native slider', () => {
    const slider = control('<div data-at role="slider" tabindex="0"></div>')

    // F2 too: it types the box, where a page shortcut would rename the selection underneath.
    for (const key of ['Home', 'End', 'PageUp', 'PageDown', 'Enter', 'F2'])
      expect(takes(slider, key), key).toBe(true)
    expect(takes(slider, 'b')).toBe(false)
    expect(takes(slider, 'Escape')).toBe(false)
  })

  it('leaves Escape to the page but in an open menu, and a row its letters', () => {
    expect(takes(control('<button data-at></button>'), 'Escape')).toBe(false)
    expect(
      takes(control('<div role="menu"><div data-at role="menuitem"></div></div>'), 'Escape'),
    ).toBe(true)
    expect(takes(control('<ul role="tree"><li data-at role="treeitem"></li></ul>'), 'b')).toBe(
      false,
    )
    expect(takes(control('<div data-at></div>'), 'Enter')).toBe(false)
    expect(takesKey({ target: null, key: 'Enter' })).toBe(false)
  })
})
