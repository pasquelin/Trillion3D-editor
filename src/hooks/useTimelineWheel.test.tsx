// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { useRef, useState } from 'react'
import { act, render, screen } from '@/testing/library-fixtures'
import { describe, expect, it } from 'vitest'
import { WHEEL_PER_DOUBLING } from '@/engines/canvas/viewport'
import type { Viewport } from '@/engines/timeline/timelineGeometry'
import { useTimelineWheel } from './useTimelineWheel'

const START: Viewport = { offset: 1_000_000, scale: 100 / 1_000_000, scrollTop: 40 }

let view = START

function Band({ rows }: { rows?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [, redraw] = useState(0)
  useTimelineWheel(
    ref,
    () => view,
    next => {
      view = next
      redraw(count => count + 1)
    },
    { rows },
  )
  return <div ref={ref} data-testid="band" />
}

const wheel = (init: WheelEventInit) =>
  act(() => {
    screen.getByTestId('band').dispatchEvent(new WheelEvent('wheel', { cancelable: true, ...init }))
  })

const mount = (rows?: boolean) => {
  view = START
  return render(<Band rows={rows} />)
}

describe('the zoom of a time band', () => {
  it('follows the travel of a pinch, not the number of its events', () => {
    mount()
    // A trackpad's pinch: many small events, here 40 px of travel in 20 steps.
    for (let step = 0; step < 20; step++) wheel({ deltaY: -2, ctrlKey: true })
    expect(view.scale / START.scale).toBeCloseTo(Math.exp(40 / WHEEL_PER_DOUBLING), 5)
  })

  it('moves as every canvas of the editor does for a mouse’s notch, in and out', () => {
    mount()
    wheel({ deltaY: -100, ctrlKey: true })
    expect(view.scale / START.scale).toBeCloseTo(Math.exp(100 / WHEEL_PER_DOUBLING), 5)
    wheel({ deltaY: 100, ctrlKey: true })
    expect(view.scale / START.scale).toBeCloseTo(1, 5)
  })

  it('answers ⌘ as it answers Ctrl', () => {
    mount()
    wheel({ deltaY: -100, metaKey: true })
    expect(view.scale / START.scale).toBeCloseTo(Math.exp(100 / WHEEL_PER_DOUBLING), 5)
  })
})

describe('a plain wheel over a time band', () => {
  it('scrolls on both axes, touching no zoom', () => {
    mount()
    wheel({ deltaX: 30, deltaY: 10 })
    expect(view).toEqual({ scale: START.scale, offset: 1_300_000, scrollTop: 50 })
  })

  it('goes sideways under shift', () => {
    mount()
    wheel({ deltaY: 30, shiftKey: true })
    expect(view).toEqual({ scale: START.scale, offset: 1_300_000, scrollTop: 40 })
  })

  it('goes sideways on a band with no rows', () => {
    mount(false)
    wheel({ deltaY: 30 })
    expect(view).toEqual({ scale: START.scale, offset: 1_300_000, scrollTop: 40 })
  })
})
