// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@/testing/library-fixtures'
import { useDockWithSize } from './useDockWithSize'

const { layoutDocuments } = vi.hoisted(() => ({ layoutDocuments: vi.fn() }))

vi.mock('../documents', () => ({ layoutDocuments }))

function Host({ arrangement }: { arrangement?: unknown }) {
  const host = useRef<HTMLDivElement>(null)
  useDockWithSize(host, arrangement)
  return <div ref={host} />
}

let report: (width: number, height: number) => void = () => {}
const disconnect = vi.fn()
const realObserver = globalThis.ResizeObserver

beforeEach(() => {
  layoutDocuments.mockReset()
  disconnect.mockReset()
  globalThis.ResizeObserver = class {
    constructor(listener: ResizeObserverCallback) {
      report = (width, height) =>
        listener(
          [{ contentRect: new DOMRect(0, 0, width, height) } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        )
    }
    observe() {}
    unobserve() {}
    disconnect = disconnect
  }
})

afterEach(() => {
  globalThis.ResizeObserver = realObserver
})

describe('the centre changing size', () => {
  it('lays the tabs out as the browser reports it', () => {
    render(<Host />)
    layoutDocuments.mockReset()

    report(938.4, 600.6)

    expect(layoutDocuments).toHaveBeenCalledExactlyOnceWith(938.4, 600.6)
  })

  it('leaves them alone while the centre is hidden and measures nothing', () => {
    render(<Host />)
    layoutDocuments.mockReset()

    report(0, 0)

    expect(layoutDocuments).not.toHaveBeenCalled()
  })

  it('lays them out again in the commit the panels round the centre change, before any report', () => {
    // Every element's size under the fixtures (`setup-fixtures`).
    const { clientWidth: WIDTH, clientHeight: HEIGHT } = document.createElement('div')
    const { rerender } = render(<Host arrangement="start" />)
    // Mounted: at the size the centre has in the very commit.
    expect(layoutDocuments).toHaveBeenCalledExactlyOnceWith(WIDTH, HEIGHT)
    layoutDocuments.mockReset()

    rerender(<Host arrangement="start" />)
    expect(layoutDocuments).not.toHaveBeenCalled()

    rerender(<Host arrangement="band declared" />)
    expect(layoutDocuments).toHaveBeenCalledExactlyOnceWith(WIDTH, HEIGHT)
  })

  it('stops listening when it goes', () => {
    const { unmount } = render(<Host />)

    unmount()

    expect(disconnect).toHaveBeenCalledOnce()
  })
})
