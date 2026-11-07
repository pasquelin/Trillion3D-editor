// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, cleanup, fireEvent, render } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { entryOf, type LibraryEntry } from './libraryCatalog'
import { LibraryPreview } from './LibraryPreview'

const fire = (): LibraryEntry => {
  const entry = entryOf('particleSystem', 'fire')
  if (!entry) throw new Error('no fire')
  return entry
}

describe('the stage of the library', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('gives its world back once the pointer has been away, and opens it again on return', () => {
    const { container } = render(
      <div>
        <LibraryPreview entry={fire()} />
      </div>,
    )
    const surface = container.firstElementChild
    if (!surface) throw new Error('no surface')
    expect(container.querySelector('canvas')).not.toBeNull()

    fireEvent.pointerLeave(surface)
    act(() => {
      vi.advanceTimersByTime(9_000)
    })
    expect(container.querySelector('canvas')).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(container.querySelector('canvas')).toBeNull()

    fireEvent.pointerEnter(surface)
    expect(container.querySelector('canvas')).not.toBeNull()
  })

  it('stays when the pointer comes back in time', () => {
    const { container } = render(
      <div>
        <LibraryPreview entry={fire()} />
      </div>,
    )
    const surface = container.firstElementChild
    if (!surface) throw new Error('no surface')
    fireEvent.pointerLeave(surface)
    fireEvent.pointerEnter(surface)
    act(() => {
      vi.advanceTimersByTime(20_000)
    })
    expect(container.querySelector('canvas')).not.toBeNull()
  })
})
