import { describe, expect, it } from 'vitest'
import { emptyHistory, redo, run, undo, type History } from '@/core/history'
import { durationOf, frameCount, rms, toDb, type AudioData } from './audioData'
import {
  boundsOf,
  clampRegion,
  cropBounds,
  pushEdit,
  replayEdits,
  trimTo,
  UNTOUCHED_TAKE,
  type AudioEdit,
  type TakeBounds,
  type TakeEdit,
  type TakeShape,
} from './edits'
import { encodeWav } from './wav'

const RATE = 100

const tone = (frames: number, level = 0.5): AudioData => ({
  sampleRate: RATE,
  channels: [new Float32Array(frames).fill(level)],
})

/** A take keeping the whole of what it was handed — what every file starts out as. */
const whole = (frames: number): TakeBounds => ({
  inPoint: 0,
  duration: Math.round((frames / RATE) * 1_000_000),
})

const render = (source: AudioData, edits: AudioEdit[], start = whole(frameCount(source))) =>
  replayEdits(source, edits, start).data

describe('the edit chain', () => {
  it('leaves the take alone when nothing has been done to it', () => {
    expect(render(tone(100), [])).toEqual(tone(100))
  })

  it('replays over the kept slice, never the whole file', () => {
    const { data, shape } = replayEdits(tone(200, 1), [{ kind: 'gain', db: -6.02 }], {
      inPoint: 500_000,
      duration: 1_000_000,
    })

    expect(frameCount(data)).toBe(100)
    expect(data.channels[0]?.[0]).toBeCloseTo(0.5, 2)
    expect(shape.inPoint).toBe(500_000)
    expect(shape.duration).toBe(1_000_000)
  })

  it('replays from the source, so the same chain always gives the same take', () => {
    const source = tone(200, 1)
    const chain: AudioEdit[] = [{ kind: 'normalize', targetLufs: -20 }]

    expect(render(source, chain).channels[0]?.[0]).toBe(render(source, chain).channels[0]?.[0])
  })

  it('fades from whichever end the step names', () => {
    const rendered = render(tone(100, 1), [{ kind: 'fade', edge: 'out', length: 200_000 }])
    expect(rendered.channels[0]?.[0]).toBe(1)
    expect(rendered.channels[0]?.[99]).toBeCloseTo(0, 1)
  })

  it('lays one ramp per edge, whatever the chain asked for twice', () => {
    const { data, shape } = replayEdits(
      tone(100, 1),
      [
        { kind: 'fade', edge: 'in', length: 500_000 },
        { kind: 'fade', edge: 'in', length: 200_000 },
      ],
      whole(100),
    )

    expect(shape.fadeIn).toBe(200_000)
    // Past the shorter ramp the take is untouched: the longer one is not burnt in underneath it.
    expect(data.channels[0]?.[30]).toBe(1)
  })
})

describe('undo', () => {
  const stepsOf = (take: TakeEdit) => take.chain.edits

  it('drops the last step and puts it back', () => {
    let take = UNTOUCHED_TAKE
    let history: History<TakeEdit> = emptyHistory()

    ;[take, history] = run(take, history, pushEdit({ kind: 'gain', db: -3 }))
    expect(stepsOf(take)).toHaveLength(1)
    ;[take, history] = undo(take, history)
    expect(stepsOf(take)).toHaveLength(0)
    ;[take] = redo(take, history)
    expect(stepsOf(take)).toHaveLength(1)
  })

  it('keeps the chain and not the samples, which is what makes it affordable', () => {
    const [take] = run(
      UNTOUCHED_TAKE,
      emptyHistory<TakeEdit>(),
      pushEdit({ kind: 'normalize', targetLufs: -14 }),
    )
    expect(stepsOf(take)[0]).toEqual({ kind: 'normalize', targetLufs: -14 })
  })
})

describe('cutting a take', () => {
  it('moves its bounds as one step, and gives the whole file back on undo', () => {
    let take = UNTOUCHED_TAKE
    let history: History<TakeEdit> = emptyHistory()

    ;[take, history] = run(take, history, trimTo({ inPoint: 500_000, duration: 1_000_000 }))
    expect(boundsOf(take, tone(300))).toEqual({ inPoint: 500_000, duration: 1_000_000 })
    ;[take] = undo(take, history)
    expect(boundsOf(take, tone(300))).toEqual(whole(300))
  })

  // Its times were measured on the take before the cut, and would land elsewhere after it.
  it('drops the region laid on the stretch it cut', () => {
    const selected: TakeEdit = {
      ...UNTOUCHED_TAKE,
      chain: { ...UNTOUCHED_TAKE.chain, region: { from: 0, to: 500_000 } },
    }
    const [take] = run(
      selected,
      emptyHistory<TakeEdit>(),
      trimTo({ inPoint: 0, duration: 500_000 }),
    )
    expect(take.chain.region).toBeNull()
  })

  it('pushes nothing when the take already keeps that stretch', () => {
    const kept: TakeEdit = { ...UNTOUCHED_TAKE, bounds: { inPoint: 0, duration: 500_000 } }
    const [, history] = run(
      kept,
      emptyHistory<TakeEdit>(),
      trimTo({ inPoint: 0, duration: 500_000 }),
    )
    expect(history.past).toHaveLength(0)
  })
})

describe('regions', () => {
  const data = tone(200)

  it('clamps a region to the take', () => {
    expect(clampRegion({ from: -500, to: 9_000_000 }, data)).toEqual({ from: 0, to: 2_000_000 })
  })

  it('answers nothing for a region that has collapsed', () => {
    expect(clampRegion({ from: 1_000_000, to: 1_000_000 }, data)).toBeNull()
  })
})

describe('writing a wav back', () => {
  it('writes a header a reader can find its way around', () => {
    const bytes = encodeWav(tone(10))
    const view = new DataView(bytes.buffer)
    const ascii = (at: number): string =>
      String.fromCharCode(...[0, 1, 2, 3].map(offset => view.getUint8(at + offset)))

    expect(ascii(0)).toBe('RIFF')
    expect(ascii(8)).toBe('WAVE')
    expect(ascii(36)).toBe('data')
    // Uncompressed PCM, one channel, at the rate it was decoded at.
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(RATE)
  })

  it('writes one 16-bit frame per channel per sample', () => {
    const stereo: AudioData = {
      sampleRate: RATE,
      channels: [new Float32Array(10).fill(0.5), new Float32Array(10).fill(-0.5)],
    }
    expect(encodeWav(stereo).byteLength).toBe(44 + 10 * 2 * 2)
  })

  it('keeps the level it was handed, within a quantisation step', () => {
    const bytes = encodeWav(tone(4, 0.5))
    const view = new DataView(bytes.buffer)
    expect(view.getInt16(44, true) / 0x7fff).toBeCloseTo(0.5, 3)
  })

  it('clamps rather than wrapping a sample past full scale', () => {
    const hot: AudioData = { sampleRate: RATE, channels: [Float32Array.from([2, -2])] }
    const view = new DataView(encodeWav(hot).buffer)
    expect(view.getInt16(44, true)).toBe(0x7fff)
    expect(view.getInt16(46, true)).toBe(-0x8000)
  })

  it('writes an empty take as a header and nothing else', () => {
    expect(encodeWav({ sampleRate: RATE, channels: [new Float32Array()] }).byteLength).toBe(44)
  })

  it('rounds the duration back to what it started as', () => {
    expect(durationOf(tone(150))).toBe(1_500_000)
    expect(toDb(rms(tone(150, 1)))).toBeCloseTo(0)
  })
})

// What `audio.get` reports of a take: the chain in the source file's own coordinates.
describe('the shape a chain comes to', () => {
  const shapeOf = (source: AudioData, edits: AudioEdit[], start = whole(frameCount(source))) =>
    replayEdits(source, edits, start).shape

  it('hands the slice back unchanged when nothing has been done to it', () => {
    const slice: TakeShape = {
      inPoint: 300_000,
      duration: 900_000,
      fadeIn: 0,
      fadeOut: 0,
      gain: 0,
    }

    expect(shapeOf(tone(200), [], slice)).toEqual(slice)
  })

  it('carries a fade to the edge it was laid on', () => {
    const shape = shapeOf(tone(200), [
      { kind: 'fade', edge: 'in', length: 300_000 },
      { kind: 'fade', edge: 'out', length: 100_000 },
    ])

    expect(shape.fadeIn).toBe(300_000)
    expect(shape.fadeOut).toBe(100_000)
  })

  it('adds up the decibels a chain of gains comes to', () => {
    expect(
      shapeOf(tone(100), [
        { kind: 'gain', db: -6 },
        { kind: 'gain', db: 2 },
      ]).gain,
    ).toBe(-4)
  })

  // The one step that cannot be read off its instruction: a level measured on what reaches it.
  it('reads a normalize as the level it actually applied', () => {
    expect(shapeOf(tone(100, 1), [{ kind: 'normalize', targetLufs: -14 }]).gain).toBeCloseTo(-14)
  })

  // No step moves the bounds, and that is what makes the chain replayable.
  it('never moves the bounds, whatever the chain holds', () => {
    const shape = shapeOf(tone(200, 1), [
      { kind: 'normalize', targetLufs: -14 },
      { kind: 'fade', edge: 'in', length: 300_000 },
      { kind: 'gain', db: -3 },
    ])

    expect(shape.inPoint).toBe(0)
    expect(shape.duration).toBe(2_000_000)
  })
})

/** What the two cutting tools land on the take's bounds: a region is measured on the slice. */
describe('cutting a slice down to a stretch of itself', () => {
  const slice: TakeBounds = { inPoint: 1_000_000, duration: 2_000_000 }

  it('moves the in point by where the stretch begins', () => {
    expect(cropBounds(slice, 200_000, 900_000)).toEqual({
      inPoint: 1_200_000,
      duration: 700_000,
    })
  })

  it('cannot describe a stretch the samples do not have', () => {
    expect(cropBounds(slice, 0, 9_000_000).duration).toBe(2_000_000)
  })
})
