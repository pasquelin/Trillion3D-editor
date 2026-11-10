import { useEffect, useRef, useState } from 'react'
import type { ActionResult } from '@/core/actions/registry'

/** What the field shows over its target: the value dragged or written, and what it was set over. */
type Draft = { value: number; over: string }

/**
 * A number field whose every write costs — a settings file, a project's manifest — wired to write
 * once per drag: what the hand drags to is shown at once, and written as the gesture ends; a value
 * typed or stepped is written at once. What was written stays shown until `over` changes — the
 * stored value by default, or the settings it belongs to — so the field never jumps back while
 * the write lands; from then on the field shows the target. A write that answers a refusal — a
 * rejected promise, an action's `ok: false` — lets the value go at once: the target kept its own,
 * and the field shows it again. Spread its answer on a `NumberField` or a `SliderField`.
 */
export function useWriteOnRelease(
  value: number,
  /** The action's answer, which tells a write refused; nothing for a write that cannot be. */
  write: (value: number) => Promise<ActionResult> | void,
  over: string = String(value),
): {
  value: number
  onChange: (value: number) => void
  onGestureStart: () => void
  onGestureEnd: () => void
} {
  const drag = useRef<{ last: number | null } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  // The target answered, or something else moved it: what was written is let go for good, or a
  // reset back to the value it was written over would show the written one again.
  useEffect(() => setDraft(null), [over])
  // Only the value that was refused goes: a drag begun since keeps its own.
  const letGo = (written: Draft) => setDraft(current => (current === written ? null : current))
  const commit = (next: number) => {
    const written = { value: next, over }
    setDraft(written)
    const answer = write(next)
    if (answer instanceof Promise)
      void answer.then(
        result => {
          if (!result.ok) letGo(written)
        },
        () => letGo(written),
      )
  }
  return {
    value: draft?.over === over ? draft.value : value,
    onChange: next => {
      if (!drag.current) return commit(next)
      drag.current.last = next
      setDraft({ value: next, over })
    },
    onGestureStart: () => {
      drag.current = { last: null }
    },
    onGestureEnd: () => {
      const last = drag.current?.last ?? null
      drag.current = null
      if (last !== null) commit(last)
    },
  }
}
