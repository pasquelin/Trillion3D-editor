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
  channelScales,
  handlesOf,
  hitCurves,
  slopeOfHandle,
  valueMarks,
  valueOfY,
  valueRange,
  type ValueRange,
  type ValueScale,
} from './sequenceCurvePainter'
import { RULER_HEIGHT } from './timelineGeometry'

const track: SequenceTrack = {
  id: 't',
  ...LIGHT_INTENSITY,
  channels: [{ keys: settledKeys([newKey(0, 2, 'cubic'), newKey(SECOND, 10, 'cubic')]) }],
}
const viewport = { scale: 100 / SECOND, offset: 0, scrollTop: 0 }
const size = { width: 400, height: RULER_HEIGHT + 232 }
/** A range over the whole height under the ruler, as the absolute and normalized views draw it. */
const whole = (range: ValueRange): ValueScale => ({
  ...range,
  top: RULER_HEIGHT,
  bottom: size.height,
  pad: 16,
})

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

  // Red, green and blue of a colour: two keyed far apart in size, the third without a key.
  const two: SequenceTrack = {
    id: 'c',
    ...LIGHT_COLOR,
    channels: [
      { keys: [newKey(0, 0, 'linear'), newKey(SECOND, 1, 'linear')] },
      { keys: [newKey(0, 0, 'linear'), newKey(SECOND, 100, 'linear')] },
      { keys: [] },
    ],
  }

  it('gives each channel its own scale in the normalized view, one shared otherwise', () => {
    const shared = channelScales(two, 0, SECOND, 'absolute', size.height)
    expect(shared[0]).toEqual(whole({ low: 0, high: 100 }))
    const own = channelScales(two, 0, SECOND, 'normalized', size.height)
    expect([own[0], own[1]]).toEqual([whole({ low: 0, high: 1 }), whole({ low: 0, high: 100 })])
  })

  // The stacked view: a lane per channel shown, top to bottom — a channel without a key takes
  // none —, each curve filling its own lane on its own scale.
  it('stacks a lane per channel shown, each curve on its own scale within its lane', () => {
    const [red, green] = channelScales(two, 0, SECOND, 'stacked', size.height)
    if (!red || !green) throw new Error('a lane per channel')
    const middle = RULER_HEIGHT + 116
    expect(red).toMatchObject({ low: 0, high: 1, top: RULER_HEIGHT, bottom: middle })
    expect(green).toMatchObject({ low: 0, high: 100, top: middle, bottom: size.height })
    // Each lane's top and bottom read as its own channel's highest and lowest values.
    expect(valueOfY(RULER_HEIGHT + red.pad, red)).toBeCloseTo(1)
    expect(valueOfY(middle - red.pad, red)).toBeCloseTo(0)
    expect(valueOfY(middle + green.pad, green)).toBeCloseTo(100)
  })

  it('takes a key in its own lane, and a handle dragged there on its lane’s scale', () => {
    const scales = channelScales(two, 0, SECOND, 'stacked', size.height)
    const paint = { track: two, viewport, scales, picked: null }
    // Both keys at 1 s stand at the top of their lanes: the press takes the lane it lands in.
    const red = scales[0]
    const green = scales[1]
    if (!red || !green) throw new Error('a lane per channel')
    expect(hitCurves(paint, { x: 100, y: red.top + red.pad })).toEqual({
      kind: 'key',
      channel: 0,
      time: SECOND,
    })
    expect(hitCurves(paint, { x: 100, y: green.top + green.pad })).toEqual({
      kind: 'key',
      channel: 1,
      time: SECOND,
    })
    const key: SequenceKey = {
      ...newKey(SECOND, 50, 'cubic'),
      tangentMode: 'user',
      arrive: 30,
      leave: 30,
    }
    const handles = handlesOf(key, green, viewport)
    expect(handles.key.y).toBeGreaterThan(green.top)
    expect(handles.key.y).toBeLessThan(green.bottom)
    expect(slopeOfHandle(key, handles.leave, 'leave', green, viewport)).toBeCloseTo(30)
  })

  it('reads a height back as the value a key dragged there takes', () => {
    const range = whole({ low: 0, high: 10 })
    expect(valueOfY(RULER_HEIGHT + 16, range)).toBeCloseTo(10)
    expect(valueOfY(size.height - 16, range)).toBeCloseTo(0)
  })

  it('takes the key square under the pointer, the ruler above the curves', () => {
    const scales = [whole(valueRange(track, 0, 4 * SECOND))]
    const paint = { track, viewport, scales, picked: null }
    const point = { x: 100, y: RULER_HEIGHT + 16 }
    expect(hitCurves(paint, point)).toEqual({ kind: 'key', channel: 0, time: SECOND })
    expect(hitCurves(paint, { x: 50, y: 4 })).toMatchObject({ kind: 'ruler' })
    expect(hitCurves(paint, { x: 300, y: 120 })).toBeNull()
  })

  it('draws the slope as a handle and reads a dragged handle back as that slope', () => {
    const range = whole({ low: 0, high: 10 })
    const key: SequenceKey = {
      ...newKey(SECOND, 5, 'cubic'),
      tangentMode: 'user',
      arrive: 4,
      leave: 4,
    }
    const handles = handlesOf(key, range, viewport)
    expect(slopeOfHandle(key, handles.leave, 'leave', range, viewport)).toBeCloseTo(4)
    expect(slopeOfHandle(key, handles.arrive, 'arrive', range, viewport)).toBeCloseTo(4)
    const paint = { track, viewport, scales: [range], picked: { channel: 0, time: SECOND } }
    const picked: SequenceTrack = { ...track, channels: [{ keys: [key] }] }
    expect(hitCurves({ ...paint, track: picked }, handles.leave)).toMatchObject({
      kind: 'handle',
      side: 'leave',
    })
  })

  // The value axis reads as Details reads the field: an option by its word, an angle the engine
  // counts in radians in degrees — never a rank, never radians.
  it('marks the value axis in the words Details shows the field with', () => {
    const labels = (marks: { label: string }[]) => marks.map(mark => mark.label)
    const options = ['static', 'stationary', 'movable']
    const ranks = valueMarks(whole({ low: -0.25, high: 2.25 }), {
      options,
      factor: 1,
      format: String,
    })
    expect(labels(ranks)).toEqual(options)
    const range = whole({ low: 0, high: Math.PI / 2 })
    const degrees = valueMarks(range, {
      factor: 180 / Math.PI,
      format: (shown, digits) => `${shown.toFixed(digits)}°`,
    })
    expect(labels(degrees)).toEqual(['0°', '20°', '40°', '60°', '80°'])
    // Each mark at the height of the value it names.
    expect(valueOfY(degrees[1]?.y ?? 0, range)).toBeCloseTo(Math.PI / 9)
    const plain = valueMarks(whole({ low: 0, high: 1 }), {
      factor: 1,
      format: (v, d) => v.toFixed(d),
    })
    expect(labels(plain)).toEqual(['0.0', '0.2', '0.4', '0.6', '0.8', '1.0'])
  })

  // Seen in a review: keys near 5e9 a few ulps apart, their span just wide enough to be drawn, gave
  // steps a count of whole marks so large that adding one moved nothing — the tab froze.
  it('marks nothing where a step no longer tells two marks apart, never more than the height holds', () => {
    let written = 0
    const words = {
      factor: 1,
      format: (shown: number, digits: number) => {
        // More marks than any height holds: the loop ran away.
        if ((written += 1) > 100) throw new Error('marks without end')
        return shown.toFixed(digits)
      },
    }
    const ulp = 2 ** -20
    expect(valueMarks(whole({ low: 5e9, high: 5e9 + 2 * ulp }), words)).toEqual([])
    expect(written).toBe(0)
    expect(valueMarks(whole({ low: 0, high: 1 }), words)).toHaveLength(6)
  })
})
