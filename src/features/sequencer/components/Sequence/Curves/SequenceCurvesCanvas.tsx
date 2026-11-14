import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import type { EngineSchema } from '@/engine/engineSchema'
import type { Size } from '@/engines/core/geometry'
import { keyRef } from '@/engines/timeline/sequenceBandRows'
import {
  channelScales,
  hitCurves,
  paintCurves,
  slopeOfHandle,
  valueOfY,
  type CurveKeyRef,
  type ValueScale,
  type ValueWords,
} from '@/engines/timeline/sequenceCurvePainter'
import { visibleRange, xToTime, type Viewport } from '@/engines/timeline/timelineGeometry'
import { clampScale, sameViewport } from '@/engines/timeline/viewport'
import { shownField } from '@/features/settings/schemaControl'
import { formatDecimal } from '@/helpers/format'
import { useEngineSchema } from '@/hooks/useEngineSchema'
import { useTimelineWheel } from '@/hooks/useTimelineWheel'
import { trackFacts, type Sequence, type SequenceTrack } from '@/model/sequence'
import { trackById } from '@/model/sequenceEdits'
import { patchSequencerView, sequencerViewOf, useSequencerView } from '@/stores/sequencer'
import { keyedSchema } from '../../../keyableFields'
import { scrubTo, seekTo } from '../../../sequencePlayback'
import { channelWords, optionWord } from '../../../trackWords'
import { pointIn } from '../sequenceCanvasInteractions'
import { SequenceLayers } from '../SequenceLayers'
import { useSequenceLayers } from '../useSequenceLayers'
import {
  commitCurveGrab,
  curveDragged,
  heldValue,
  keyDragged,
  type CurveGrab,
} from './sequenceCurvesInteractions'

const keyOf = (track: SequenceTrack | null, ref: CurveKeyRef) =>
  track?.channels[ref.channel]?.keys.find(key => key.time === ref.time)

/**
 * How the value axis reads `track`, as its field's row in Details and the key's form read it: an
 * option by its word, an angle the engine counts in radians in degrees (`shownField`), any other
 * number as it is.
 */
function wordsOf(
  t: TFunction,
  language: string,
  schema: EngineSchema | null,
  track: SequenceTrack | null,
): ValueWords {
  const number = (shown: number, digits: number) =>
    formatDecimal(shown, language, { digits, grouped: false })
  const plain: ValueWords = { factor: 1, format: number }
  if (track?.property !== 'field') return plain
  const { options } = track
  if (options) return { ...plain, options: options.map(option => optionWord(t, track, option)) }
  const field = schema ? keyedSchema(schema, track.target, track.field) : undefined
  const one = track.type === 'linearColor' ? field?.items : field
  const factor = one ? shownField(one, 1, true).value : 1
  if (typeof factor !== 'number' || factor === 1) return plain
  return {
    factor,
    format: (shown, digits) => t('snapBar.angleValue', { value: number(shown, digits) }),
  }
}

/**
 * One track's channels as the curves the game plays — the Curve Editor, in the view the bar chose
 * (`curveView`). A key square dragged moves in value and in time; a handle of the picked key sets
 * its slope (an auto key becomes a user one, a broken one keeps its other side) — each on its own
 * channel's scale, in its lane in the stacked view. One release, one undo step.
 */
export function SequenceCurvesCanvas({
  path,
  sequence,
  trackId,
}: {
  path: string
  sequence: Sequence
  trackId: string
}) {
  const grab = useRef<CurveGrab | null>(null)
  const held = useRef<ValueScale[] | null>(null)
  const size = useRef<Size>({ width: 0, height: 0 })
  /** Whether the drag under way has moved what its release commits. */
  const dragged = useRef(false)
  const [draft, setDraft] = useState<Sequence | null>(null)
  const [picked, setPicked] = useState<CurveKeyRef | null>(null)
  const viewport = useSequencerView(path, view => view.viewport)
  const curveView = useSequencerView(path, view => view.curveView)
  const committed = trackById(sequence, trackId)?.track ?? null
  const shown = trackById(draft ?? sequence, trackId)?.track ?? null
  const { t, i18n } = useTranslation()
  const schema = useEngineSchema()
  const words = useMemo(
    () => wordsOf(t, i18n.language, schema, committed),
    [t, i18n.language, schema, committed],
  )
  const labels = useMemo(
    () =>
      committed
        ? trackFacts(committed).channels.map(name => channelWords(t, committed, name).label)
        : [],
    [t, committed],
  )
  const latest = useRef({ shown, viewport, fps: sequence.fps, picked, words, labels })

  /** Each channel's scale over what the band shows, in the view the bar chose. */
  const scalesOf = useCallback(
    (track: SequenceTrack | null, viewport: Viewport) => {
      const [from, to] = visibleRange(viewport, size.current.width)
      const { curveView } = sequencerViewOf(path)
      return track ? channelScales(track, from, to, curveView, size.current.height) : []
    },
    [path],
  )

  const paintCurvesOn = useCallback(
    (context: CanvasRenderingContext2D, box: Size) => {
      size.current = box
      const current = latest.current
      if (!current.shown) return
      const moving = grab.current?.kind === 'key' ? grab.current : null
      paintCurves(
        context,
        {
          track: current.shown,
          viewport: current.viewport,
          fps: current.fps,
          view: sequencerViewOf(path).curveView,
          scales: held.current ?? scalesOf(current.shown, current.viewport),
          picked: moving ? { channel: moving.ref.channel, time: moving.at } : current.picked,
          words: current.words,
          labels: current.labels,
        },
        box,
      )
    },
    [path, scalesOf],
  )
  const { under, head, frame, paint } = useSequenceLayers(path, paintCurvesOn)

  useEffect(() => {
    latest.current = { shown, viewport, fps: sequence.fps, picked, words, labels }
  })
  // What the curves draw changed; a head moving alone paints its own layer.
  useEffect(paint, [shown, viewport, curveView, picked, sequence.fps, words, labels, paint])
  useTimelineWheel(
    under,
    () => sequencerViewOf(path).viewport,
    next => {
      const kept = { ...next, scale: clampScale(next.scale) }
      if (!sameViewport(kept, sequencerViewOf(path).viewport))
        patchSequencerView(path, { viewport: kept })
    },
    { rows: false },
  )

  const onDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!committed) return
    const scales = scalesOf(committed, viewport)
    const track = committed
    const point = pointIn(event)
    const hit = hitCurves({ track, viewport, scales, picked }, point)
    if (!hit) return setPicked(null)
    event.currentTarget.setPointerCapture(event.pointerId)
    dragged.current = false
    if (hit.kind === 'ruler') {
      grab.current = { kind: 'scrub' }
      scrubTo(path, hit.time)
      return
    }
    // The scales hold still under a drag: a view refitting to the key it moves runs away from it,
    // and a key dragged out of its lane keeps reading its value on its lane's scale.
    held.current = scales
    const ref = { channel: hit.channel, time: hit.time }
    const key = keyOf(track, ref)
    if (!key) return
    if (hit.kind === 'handle') {
      grab.current = { kind: 'handle', ref, side: hit.side, slope: key[hit.side] }
      return
    }
    setPicked(ref)
    grab.current = {
      kind: 'key',
      ref,
      at: hit.time,
      value: key.value,
      from: xToTime(point.x, viewport),
    }
    patchSequencerView(path, { selected: [keyRef(trackId, hit.time)] })
  }

  const onMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const current = grab.current
    if (!current || event.buttons === 0 || !committed) return
    const point = pointIn(event)
    if (current.kind === 'scrub')
      return frame.current.schedule(xToTime(point.x, viewport), time => seekTo(path, time))
    const scale = held.current?.[current.ref.channel]
    const key = keyOf(committed, current.ref)
    if (!scale || !key) return
    const next: CurveGrab =
      current.kind === 'handle'
        ? { ...current, slope: slopeOfHandle(key, point, current.side, scale, viewport) }
        : keyDragged(
            current,
            xToTime(point.x, viewport),
            // A held track's key takes the option or the state under the pointer, no value between.
            heldValue(committed, valueOfY(point.y, scale)),
            sequence.fps,
          )
    grab.current = next
    dragged.current = true
    frame.current.schedule(next, moved => setDraft(curveDragged(sequence, trackId, moved)))
  }

  const commit = async (current: CurveGrab) => {
    const moved = await commitCurveGrab(path, trackId, current)
    if (moved) setPicked(moved)
  }

  const onUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const current = grab.current
    grab.current = null
    held.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
    // A scrub keeps the head it ended on; a draft still waiting for its frame would outlive the drag.
    if (current?.kind === 'scrub') return frame.current.flush()
    frame.current.cancel()
    setDraft(null)
    if (current && dragged.current) void commit(current)
  }

  return (
    <SequenceLayers
      under={under}
      head={head}
      data-testid="sequence-curves"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    />
  )
}
