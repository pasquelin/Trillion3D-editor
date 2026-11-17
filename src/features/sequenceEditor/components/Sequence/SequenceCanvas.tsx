import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Size } from '@/engines/core/geometry'
import { rowsHeight } from '@/engines/timeline/band'
import { paintSequence } from '@/engines/timeline/sequenceBandPainter'
import type { SequenceRow } from '@/engines/timeline/sequenceBandRows'
import type { Viewport } from '@/engines/timeline/timelineGeometry'
import { clampViewport, sameViewport } from '@/engines/timeline/viewport'
import { useTimelineWheel } from '@/hooks/useTimelineWheel'
import type { Sequence } from '@/model/sequence'
import { patchSequenceEditorView, useSequenceEditorView } from '@/stores/sequenceEditor'
import {
  sequenceCanvasCloseGesture,
  sequenceCanvasDoubleClick,
  sequenceCanvasPointerDown,
  sequenceCanvasPointerMove,
  type SequenceCanvasGrab,
  type SequenceCanvasInteraction,
  type SequenceCanvasSnapshot,
} from './sequenceCanvasInteractions'
import { useBandPicks } from '../../bandPicks'
import { SequenceLayers } from './SequenceLayers'
import { useSequenceLayers } from './useSequenceLayers'

export type SequenceCanvasProps = {
  path: string
  sequence: Sequence
  rows: readonly SequenceRow[]
  /** The rows of another state of the sequence: a drag paints its draft's. */
  rowsOf: (sequence: Sequence) => readonly SequenceRow[]
}

/**
 * The Sequence editor's band: the ruler, the rows, the keys and the cuts, painted — ADS's
 * `AnimationCanvas`, and the same split: this canvas draws, `SequenceHeaders` beside it holds the
 * controls. A drag paints a draft and commits one action when it is let go; a sub-sequence's
 * section double-clicked is gone down into.
 */
export function SequenceCanvas({ path, sequence, rows, rowsOf }: SequenceCanvasProps) {
  const grabbed = useRef<SequenceCanvasGrab | null>(null)
  const [draft, setDraft] = useState<Sequence | null>(null)
  const viewport = useSequenceEditorView(path, view => view.viewport)
  const picked = useBandPicks(path, sequence)

  const selected = useMemo(() => new Set(picked), [picked])
  // The draft's own rows while a drag is under way: the same heights, its keys where they go.
  const painted = useMemo(() => (draft ? rowsOf(draft) : rows), [draft, rowsOf, rows])
  const shown = draft ?? sequence

  const snapshot: SequenceCanvasSnapshot = { path, sequence, rows, viewport }
  const latest = useRef(snapshot)
  const paintState = useRef({ rows: painted, shown, viewport, selected })
  const size = useRef<Size>({ width: 0, height: 0 })

  const paintBand = useCallback((context: CanvasRenderingContext2D, box: Size): void => {
    size.current = box
    const current = paintState.current
    paintSequence(
      context,
      {
        rows: current.rows,
        viewport: current.viewport,
        fps: current.shown.fps,
        start: current.shown.start,
        end: current.shown.end,
        selected: current.selected,
      },
      box,
    )
  }, [])

  const { under, head, frame, paint } = useSequenceLayers(path, paintBand)

  useEffect(() => {
    latest.current = snapshot
    paintState.current = { rows: painted, shown, viewport, selected }
  })
  // The band waits for what it draws to change; the head has its own layer.
  useEffect(paint, [painted, shown, viewport, selected, paint])

  const setViewport = useCallback(
    (next: Viewport): void => {
      const current = latest.current
      const height = rowsHeight(current.rows)
      const kept = clampViewport(next, current.sequence.end, height, size.current)
      if (!sameViewport(kept, current.viewport)) patchSequenceEditorView(path, { viewport: kept })
    },
    [path],
  )

  useTimelineWheel(under, () => latest.current.viewport, setViewport)
  const interaction: SequenceCanvasInteraction = { latest, grabbed, frame, setDraft }

  return (
    <SequenceLayers
      under={under}
      head={head}
      data-testid="sequence-canvas"
      onPointerDown={event => sequenceCanvasPointerDown(interaction, event)}
      onDoubleClick={event => sequenceCanvasDoubleClick(interaction, event)}
      onPointerMove={event => sequenceCanvasPointerMove(interaction, event)}
      // Or a pointer that leaves mid-hover writes the resize cursor on the element for good.
      onPointerLeave={event => (event.currentTarget.style.cursor = '')}
      onPointerUp={event => sequenceCanvasCloseGesture(interaction, event)}
      onPointerCancel={event => sequenceCanvasCloseGesture(interaction, event)}
      onLostPointerCapture={event => sequenceCanvasCloseGesture(interaction, event)}
    />
  )
}
