import { describe, expect, it } from 'vitest'
import { SECOND } from '@shared/domain/time'
import {
  LIGHT_COLOR,
  LIGHT_INTENSITY,
  type SequenceChannel,
  type SequenceKey,
  type SequenceTrack,
} from '@/model/sequence'
import { newKey, settledKeys } from '@/runtime/sequenceCurve'
import {
  channelRanges,
  handlesOf,
  hitCurves,
  slopeOfHandle,
  valueMarks,
  valueOfY,
  valueRange,
} from './sequenceCurvePainter'
import { RULER_HEIGHT } from './timelineGeometry'

const track: SequenceTrack = {
  id: 't',
  ...LIGHT_INTENSITY,
  channels: [{ keys: settledKeys([newKey(0, 2, 'cubic'), newKey(SECOND, 10, 'cubic')]) }],
}
const viewport = { scale: 100 / SECOND, offset: 0, scrollTop: 0 }
const size = { width: 400, height: RULER_HEIGHT + 232 }

describe('the curve editor', () => {
  it('spans every key and the curve between them, never a flat zero span', () => {
    expect(valueRange(track, 0, 2 * SECOND)).toEqual({ low: 2, high: 10 })
    const flat = { ...track, channels: [{ keys: [newKey(0, 3, 'cubic')] }] }
    expect(valueRange(flat, 0, SECOND)).toEqual({ low: 2.5, high: 3.5 })
  })

  it('spans the curve as it is drawn past its keys: a line goes on, a gap spans nothing', () => {
    const keys = settledKeys([newKey(0, 0, 'linear'), newKey(SECOND, 10, 'linear')])
    const ending = (postInfinity: SequenceChannel['postInfinity']): SequenceTrack => ({
      ...track,
      channels: [{ keys, postInfinity }],
    })
    const going = ending('linear')
    const gap = ending('none')
    expect(valueRange(going, 0, 3 * SECOND).high).toBeGreaterThan(10)
    expect(valueRange(gap, 0, 3 * SECOND)).toEqual({ low: 0, high: 10 })
  })

  it('gives each channel its own scale in the normalized view, one shared otherwise', () => {
    const two: SequenceTrack = {
      id: 'c',
      ...LIGHT_COLOR,
      channels: [
        { keys: [newKey(0, 0, 'linear'), newKey(SECOND, 1, 'linear')] },
        { keys: [newKey(0, 0, 'linear'), newKey(SECOND, 100, 'linear')] },
        { keys: [] },
      ],
    }
    const shared = channelRanges(two, 0, SECOND, false)
    expect(shared[0]).toEqual({ low: 0, high: 100 })
    const own = channelRanges(two, 0, SECOND, true)
    expect([own[0], own[1]]).toEqual([
      { low: 0, high: 1 },
      { low: 0, high: 100 },
    ])
  })

  it('reads a height back as the value a key dragged there takes', () => {
    const range = { low: 0, high: 10 }
    expect(valueOfY(RULER_HEIGHT + 16, range, size)).toBeCloseTo(10)
    expect(valueOfY(size.height - 16, range, size)).toBeCloseTo(0)
  })

  it('takes the key square under the pointer, the ruler above the curves', () => {
    const ranges = [valueRange(track, 0, 4 * SECOND)]
    const paint = { track, viewport, ranges, picked: null }
    const point = { x: 100, y: RULER_HEIGHT + 16 }
    expect(hitCurves(paint, size, point)).toEqual({ kind: 'key', channel: 0, time: SECOND })
    expect(hitCurves(paint, size, { x: 50, y: 4 })).toMatchObject({ kind: 'ruler' })
    expect(hitCurves(paint, size, { x: 300, y: 120 })).toBeNull()
  })

  it('draws the slope as a handle and reads a dragged handle back as that slope', () => {
    const range = { low: 0, high: 10 }
    const key: SequenceKey = {
      ...newKey(SECOND, 5, 'cubic'),
      tangentMode: 'user',
      arrive: 4,
      leave: 4,
    }
    const handles = handlesOf(key, range, viewport, size)
    expect(slopeOfHandle(key, handles.leave, 'leave', range, viewport, size)).toBeCloseTo(4)
    expect(slopeOfHandle(key, handles.arrive, 'arrive', range, viewport, size)).toBeCloseTo(4)
    const paint = { track, viewport, ranges: [range], picked: { channel: 0, time: SECOND } }
    const picked: SequenceTrack = { ...track, channels: [{ keys: [key] }] }
    expect(hitCurves({ ...paint, track: picked }, size, handles.leave)).toMatchObject({
      kind: 'handle',
      side: 'leave',
    })
  })

  // The value axis reads as Details reads the field: an option by its word, an angle the engine
  // counts in radians in degrees — never a rank, never radians.
  it('marks the value axis in the words Details shows the field with', () => {
    const labels = (marks: { label: string }[]) => marks.map(mark => mark.label)
    const options = ['static', 'stationary', 'movable']
    const ranks = valueMarks({ low: -0.25, high: 2.25 }, size, {
      options,
      factor: 1,
      format: String,
    })
    expect(labels(ranks)).toEqual(options)
    const range = { low: 0, high: Math.PI / 2 }
    const degrees = valueMarks(range, size, {
      factor: 180 / Math.PI,
      format: (shown, digits) => `${shown.toFixed(digits)}°`,
    })
    expect(labels(degrees)).toEqual(['0°', '20°', '40°', '60°', '80°'])
    // Each mark at the height of the value it names.
    expect(valueOfY(degrees[1]?.y ?? 0, range, size)).toBeCloseTo(Math.PI / 9)
    const plain = valueMarks({ low: 0, high: 1 }, size, {
      factor: 1,
      format: (v, d) => v.toFixed(d),
    })
    expect(labels(plain)).toEqual(['0.0', '0.2', '0.4', '0.6', '0.8', '1.0'])
  })
})
