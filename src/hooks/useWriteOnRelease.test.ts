// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, renderHook } from '@/testing/library-fixtures'
import { describe, expect, it, vi } from 'vitest'
import type { ActionResult } from '@/core/actions/registry'
import { useWriteOnRelease } from './useWriteOnRelease'

/** What its target holds now, and what that value belongs to. */
type Props = { stored: number; over?: string }

/** The field as a host wires it. */
function field(stored: number, over?: string) {
  const write = vi.fn()
  const initialProps: Props = { stored, over }
  const view = renderHook((props: Props) => useWriteOnRelease(props.stored, write, props.over), {
    initialProps,
  })
  return { write, view }
}

describe('a field written once per drag', () => {
  it('shows a drag live and writes it once, as the gesture ends', () => {
    const { write, view } = field(6)
    act(() => view.result.current.onGestureStart())
    act(() => view.result.current.onChange(7))
    act(() => view.result.current.onChange(8))
    expect(view.result.current.value).toBe(8)
    expect(write).not.toHaveBeenCalled()
    act(() => view.result.current.onGestureEnd())
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith(8)
  })

  it('writes a value typed at once', () => {
    const { write, view } = field(6)
    act(() => view.result.current.onChange(9))
    expect(write).toHaveBeenCalledWith(9)
    expect(view.result.current.value).toBe(9)
  })

  it('writes nothing for a gesture that moved nothing', () => {
    const { write, view } = field(6)
    act(() => view.result.current.onGestureStart())
    act(() => view.result.current.onGestureEnd())
    expect(write).not.toHaveBeenCalled()
    expect(view.result.current.value).toBe(6)
  })

  it('keeps what was written shown until the target answers, then shows the target', () => {
    const { view } = field(6)
    act(() => view.result.current.onChange(9))
    // The write has not landed: the stored value is still the old one.
    view.rerender({ stored: 6 })
    expect(view.result.current.value).toBe(9)
    // It lands, and a later change of the target is what the field shows.
    view.rerender({ stored: 9 })
    expect(view.result.current.value).toBe(9)
    view.rerender({ stored: 4 })
    expect(view.result.current.value).toBe(4)
  })

  it('shows the target again when it comes back to the value the drag was written over', () => {
    const { view } = field(6)
    act(() => view.result.current.onGestureStart())
    act(() => view.result.current.onChange(8))
    act(() => view.result.current.onGestureEnd())
    // The write lands, then a reset puts the default back.
    view.rerender({ stored: 8 })
    view.rerender({ stored: 6 })
    expect(view.result.current.value).toBe(6)
  })

  const refused = (): Promise<ActionResult> => Promise.resolve({ ok: false, error: 'locked' })
  const failed = (): Promise<ActionResult> => Promise.reject(new Error('locked'))
  it.each([
    ['answers a refusal', refused],
    ['fails', failed],
  ])('shows the target again when the write %s, the value never written', async (_, refuse) => {
    const write = vi.fn(refuse)
    const initialProps: Props = { stored: 6 }
    const view = renderHook((props: Props) => useWriteOnRelease(props.stored, write), {
      initialProps,
    })
    act(() => view.result.current.onGestureStart())
    act(() => view.result.current.onChange(8))
    act(() => view.result.current.onGestureEnd())
    expect(view.result.current.value).toBe(8)
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))
    expect(write).toHaveBeenCalledWith(8)
    expect(view.result.current.value).toBe(6)
  })

  it('keeps a written value shown while the write answers that it landed', async () => {
    const write = vi.fn((): Promise<ActionResult> => Promise.resolve({ ok: true, data: null }))
    const initialProps: Props = { stored: 6 }
    const view = renderHook((props: Props) => useWriteOnRelease(props.stored, write), {
      initialProps,
    })
    act(() => view.result.current.onChange(8))
    await act(() => new Promise(resolve => setTimeout(resolve, 0)))
    expect(view.result.current.value).toBe(8)
  })

  it('lets go of what was written as soon as what it belongs to changes', () => {
    const { view } = field(50, 'a')
    act(() => view.result.current.onChange(70))
    view.rerender({ stored: 50, over: 'a' })
    expect(view.result.current.value).toBe(70)
    view.rerender({ stored: 50, over: 'b' })
    expect(view.result.current.value).toBe(50)
  })
})
