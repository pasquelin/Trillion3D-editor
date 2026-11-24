// @vitest-environment jsdom
import { installIntersectionObserver } from '@/testing/setup-fixtures'
import { describe, expect, it, onTestFinished } from 'vitest'
import { render } from '@/testing/library-fixtures'
import { LinesOnSight } from './LinesOnSight'

describe('property lines mounted as the screen reaches them', () => {
  // jsdom places no box, and a box of no size is never on screen: the check made before the
  // browser paints went untried, and taking it out reddened nothing.
  it('mounts at once the lines whose place is on screen as they mount, with no report of it', () => {
    const eager = globalThis.IntersectionObserver
    const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'getBoundingClientRect')
    onTestFinished(() => {
      globalThis.IntersectionObserver = eager
      if (own) Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', own)
      else Reflect.deleteProperty(HTMLElement.prototype, 'getBoundingClientRect')
    })
    // The screen reaches a box only once the test says so, which it never does here.
    installIntersectionObserver({ eager: false })
    // Every box placed 100 × 24 at the top of the screen.
    HTMLElement.prototype.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 100,
      bottom: 24,
      width: 100,
      height: 24,
      toJSON: () => ({}),
    })

    const { container } = render(
      <div>
        <LinesOnSight count={2}>
          <p>first</p>
          <p>second</p>
        </LinesOnSight>
      </div>,
    )

    const lines = [...container.querySelectorAll('p')].map(line => line.textContent)
    expect(lines).toEqual(['first', 'second'])
    // No empty line is left standing in their place.
    expect(container.querySelector('[aria-hidden]')).toBeNull()
  })
})
