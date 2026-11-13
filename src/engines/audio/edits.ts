import { clamp, clampAtLeast } from '@shared/numeric'
import type { Us } from '@shared/domain/time'
import { replaceField, type Command } from '@/core/history'
import { applyFades, applyGain, crop, durationOf, rms, toDb, type AudioData } from './audioData'

/**
 * AI Desktop Studio's take chain (`engines/audio/edits.ts`), for a take that is a file of the
 * project rather than a block of a timeline: the bounds the studio keeps on the block are kept on
 * the take itself, beside its chain, under one history.
 */

/** Which end of a take a ramp is laid on. */
type TakeEdge = 'in' | 'out'

/**
 * One step of the chain. Kept as an instruction rather than as the samples it produces: a
 * three-minute take is seventy megabytes, and an undo stack of those would be gigabytes for
 * five clicks. The chain is replayed from the source instead, which is also what makes A/B a
 * boolean rather than a second copy.
 *
 * Nothing here moves the take's BOUNDS, and that is what keeps the chain replayable: a step that
 * cut would land on its own result again on every render. Cutting is written as a move of the
 * bounds instead — see `trimTo`.
 */
export type AudioEdit =
  | { kind: 'fade'; edge: TakeEdge; length: Us }
  | { kind: 'gain'; db: number }
  | { kind: 'normalize'; targetLufs: number }

export type Region = { from: Us; to: Us }

/** What a take has been asked for. */
export type TakeChain = {
  edits: AudioEdit[]
  /** The stretch the transport loops over and the tools act on. */
  region: Region | null
  /** A/B: hear the source rather than the chain, without undoing anything. */
  bypassed: boolean
}

export const EMPTY_TAKE_CHAIN: TakeChain = { edits: [], region: null, bypassed: false }

/**
 * What the chain comes to, in SOURCE coordinates: where the kept stretch starts in the file, how
 * long it runs, its two ramps and its level — what `audio.get` reports.
 */
export type TakeShape = {
  inPoint: Us
  duration: Us
  fadeIn: Us
  fadeOut: Us
  gain: number
}

/**
 * The stretch of the file a take keeps — where the chain is replayed FROM. Bounds only: the chain
 * PRODUCES the ramps and the level, and no step moves the bounds.
 */
export type TakeBounds = { inPoint: Us; duration: Us }

/**
 * The stretch `[from, to)` OF a slice, back in the file's own coordinates — what the two cutting
 * tools land on the take's bounds.
 */
export function cropBounds(slice: TakeBounds, from: Us, to: Us): TakeBounds {
  // Clamped as `crop` clamps, so this cannot describe a stretch the samples do not have.
  const start = clamp(from, 0, slice.duration)
  const end = clamp(to, start, slice.duration)

  return { inPoint: slice.inPoint + start, duration: end - start }
}

/** The samples a take keeps, without copying a file it keeps whole. */
function sliceOf(source: AudioData, slice: TakeBounds): AudioData {
  const covered = slice.inPoint <= 0 && slice.duration >= durationOf(source)
  return covered ? source : crop(source, slice.inPoint, slice.inPoint + slice.duration)
}

/**
 * The chain replayed over the kept slice, and the shape it comes to, in one pass.
 *
 * `normalize` cannot be projected from the instruction alone: it is a level measured on whatever
 * reaches it, so the shape is rejoined here without a second walk over the take.
 */
export function replayEdits(
  source: AudioData,
  edits: readonly AudioEdit[],
  start: TakeBounds,
): { data: AudioData; shape: TakeShape } {
  let shape: TakeShape = { ...start, fadeIn: 0, fadeOut: 0, gain: 0 }

  // A take keeping the whole file is handed the file: `crop` allocates even for the full range,
  // and that is seventy megabytes memcpy'd for nothing on every open of a document.
  // `handleRequest` is what keeps the source from being transferred away in that case.
  const slice = sliceOf(source, start)

  const data = edits.reduce((current, edit) => {
    switch (edit.kind) {
      case 'fade':
        // The last one wins, where the samples would carry both: a take holds one length per
        // edge, and two fades on the same edge is a gesture nobody makes twice on purpose.
        shape =
          edit.edge === 'in'
            ? { ...shape, fadeIn: edit.length }
            : { ...shape, fadeOut: edit.length }
        return current
      case 'gain':
        shape = { ...shape, gain: shape.gain + edit.db }
        return applyGain(current, edit.db)
      case 'normalize': {
        // The level is measured once and spent twice — on the shape and on the samples. Calling
        // `normalize` here would walk every sample a second time only to find it again, and this
        // runs on a take of eight million of them.
        const level = toDb(rms(current))
        if (!Number.isFinite(level)) return current

        const db = edit.targetLufs - level
        shape = { ...shape, gain: shape.gain + db }
        return applyGain(current, db)
      }
    }
  }, slice)

  // Both ramps laid once, at the end, from the lengths the shape came to: one length per edge.
  return { data: applyFades(data, shape.fadeIn, shape.fadeOut), shape }
}

/** A region clamped to the take it belongs to, or nothing when it has collapsed. */
export function clampRegion(region: Region, data: AudioData): Region | null {
  const total = durationOf(data)
  // `durationOf` divides by a sample rate, so a negative total is not ruled out by the expression
  // itself — hence the floor-first bound rather than `clamp`.
  const from = clampAtLeast(region.from, 0, total)
  const to = clampAtLeast(region.to, from, total)
  return to > from ? { from, to } : null
}

/**
 * One sound file as its tab edits it: the stretch of it that is kept — `null` while it is the
 * whole file, whose length is only known once decoded — and the chain over that stretch.
 */
export type TakeEdit = { bounds: TakeBounds | null; chain: TakeChain }

export const UNTOUCHED_TAKE: TakeEdit = { bounds: null, chain: EMPTY_TAKE_CHAIN }

/** The stretch a take shows: its bounds, or the whole of what was decoded. */
export function boundsOf(take: TakeEdit, source: AudioData): TakeBounds {
  return take.bounds ?? { inPoint: 0, duration: durationOf(source) }
}

/** The chain written back, out of the history — a region moved, an A/B pressed. */
export function withChain(take: TakeEdit, chain: TakeChain): TakeEdit {
  return { ...take, chain }
}

/**
 * Appends a step, and removes that same step on the way back.
 *
 * The index is captured as the command is applied rather than assumed to be the last one:
 * `history.ts` promises that `revert` undoes its own `apply`, and a blind `slice(0, -1)` would
 * hold only for as long as appending stays the only audio command there is.
 */
export function pushEdit(edit: AudioEdit): Command<TakeEdit> {
  let at = -1

  return {
    id: `audio:${edit.kind}`,
    apply: take => {
      at = take.chain.edits.length
      return withChain(take, { ...take.chain, edits: [...take.chain.edits, edit] })
    },
    revert: take => {
      if (at < 0) return take
      const edits = take.chain.edits.filter((_step, index) => index !== at)
      return withChain(take, { ...take.chain, edits })
    },
  }
}

/**
 * The two tools that CUT — crop and trim silence — as one step on the take's bounds, never on the
 * chain: a step that cut was replayed over the slice it had just produced. A region laid on the
 * stretch that is gone goes with it, its times being measured on the take before the cut.
 */
export function trimTo(bounds: TakeBounds): Command<TakeEdit> {
  const moved = replaceField<TakeEdit, 'bounds'>('audio:trim', 'bounds', () => bounds)
  return {
    id: 'audio:trim',
    apply: take => withChain(moved.apply(take), { ...take.chain, region: null }),
    revert: take => moved.revert(take),
    refuses: take =>
      take.bounds?.inPoint === bounds.inPoint && take.bounds.duration === bounds.duration,
  }
}
