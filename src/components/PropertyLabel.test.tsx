// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import { PropertyLine } from './PropertyLine'

/**
 * Ported from AI Desktop Studio's `PropertyLine.test.tsx` › « names its column so a truncated
 * label can still be read », with the editor's rule on top: a title only where the name IS cut,
 * since a tooltip repeating a label read in full says nothing (the row's hint explains it).
 */

/** jsdom lays nothing out: the widths a browser would measure on the name, set by hand. */
function laidOut(column: HTMLElement, scroll: number, client: number): void {
  const name = column.lastElementChild
  if (!name) throw new Error('no name')
  Object.defineProperty(name, 'scrollWidth', { configurable: true, value: scroll })
  Object.defineProperty(name, 'clientWidth', { configurable: true, value: client })
}

function column(container: HTMLElement): HTMLElement {
  const name = container.querySelector('span.truncate')
  const found = name?.parentElement
  if (!name || !found) throw new Error('no name column')
  return found
}

describe('the name column of a property line', () => {
  it('names a truncated label so it can still be read', () => {
    const { container } = render(
      <PropertyLine label="Segments radiaux" root="div">
        <input aria-label="Segments radiaux" />
      </PropertyLine>,
    )
    const name = column(container)
    laidOut(name, 140, 60)

    fireEvent.pointerEnter(name)

    expect(name.title).toBe('Segments radiaux')
  })

  it('repeats no label that is read in full', () => {
    const { container } = render(
      <PropertyLine label="Nom" root="div">
        <input aria-label="Nom" />
      </PropertyLine>,
    )
    const name = column(container)
    laidOut(name, 30, 60)

    fireEvent.pointerEnter(name)

    expect(name.title).toBe('')
  })
})
