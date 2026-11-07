import { SECOND, type Us } from '@shared/domain/time'
import { clamp } from '@shared/numeric'
import type { SequenceAnimLane, SequenceAnimSection } from '@/model/sequence'
import { wrapClipTime, type ClipLengths, type ClipPose } from './animation/clipPlayer'

/**
 * What a model's Skeletal Animation track shows at one instant — ADS's `clipBlendAt`
 * (`engines/scene/clipBlend.ts`) on the Sequencer's sections: inside a lane the sections take
 * turns, crossing over their fades, and a lane holds its edge pose between and around them, as an
 * NLA strip does; the lanes then average, the engine having no bone mask to lay one over a part of
 * the body. Never the mixer's clock: the pose depends only on the head, so a scrub, a step and a
 * frame-by-frame render agree.
 *
 * On top, the ease of the whole track: before its first section and after
 * its last, the model plays its own animation again (Restore State), and the first section's
 * blend in and the last one's blend out cross from and to it. Pure, so the preview, play mode and
 * the exported game read it the same way.
 */

/** What the sequence asks of a model at the head: its track's lanes, on the sequence's clock. */
export type SequencedAnimation = { lanes: readonly SequenceAnimLane[]; time: Us }

/** The track's poses, summing to one, and how much they count over the model's own animation. */
export type SequencedPoses = { poses: ClipPose[]; weight: number }

type Block = { section: SequenceAnimSection; key: string; length: number }

/** A span of the clock with its blends: a section, or the whole track from first to last. */
type Eased = Pick<SequenceAnimSection, 'start' | 'duration' | 'fadeIn' | 'fadeOut'>

const endOf = (section: Eased): Us => section.start + section.duration

/** Where inside its clip a section stands at `time`: wrapped by a loop, else held at the end. */
export function sectionClipTime(section: SequenceAnimSection, length: number, time: Us): number {
  const into = (Math.max(0, time - section.start) / SECOND) * section.playRate
  return wrapClipTime(into + section.offset / SECOND, length, section.loop)
}

/** Rising over its blend in from its start, falling over its blend out into its end. */
function easeOf(section: Eased, time: Us): number {
  const rising = section.fadeIn > 0 ? (time - section.start) / section.fadeIn : 1
  const falling = section.fadeOut > 0 ? (endOf(section) - time) / section.fadeOut : 1
  return clamp(Math.min(rising, falling), 0, 1)
}

/** The blocks of a lane whose clip is read, earliest first — the order the hold reads. */
function placed(
  lane: SequenceAnimLane,
  keyOf: (clip: string) => string,
  lengths: ClipLengths,
): Block[] {
  const blocks: Block[] = []
  for (const section of lane.sections) {
    const key = keyOf(section.clip)
    const length = lengths[key]
    if (length !== undefined && length > 0) blocks.push({ section, key, length })
  }
  return blocks.sort((one, other) => one.section.start - other.section.start)
}

/** ADS's hold: the last block to have started, or the first of all before any has. */
const holdingAt = (blocks: readonly Block[], time: Us): Block =>
  blocks.reduce((held, block) => (block.section.start <= time ? block : held))

/**
 * The whole track's weight over the model's own animation: nothing before its first section or
 * after its last; the first one's blend in and the last one's blend out between.
 */
function trackWeight(lanes: readonly SequenceAnimLane[], time: Us): number {
  const sections = lanes.flatMap(lane => lane.sections)
  if (sections.length === 0) return 0
  const first = sections.reduce((one, other) => (other.start < one.start ? other : one))
  const last = sections.reduce((one, other) => (endOf(other) > endOf(one) ? other : one))
  // The last frame counts: a sequence that ends on its last section keeps that pose (Keep State).
  if (time < first.start || time > endOf(last)) return 0
  const span = endOf(last) - first.start
  return easeOf(
    { start: first.start, duration: span, fadeIn: first.fadeIn, fadeOut: last.fadeOut },
    time,
  )
}

/**
 * The poses the track shows at `time`, each clip by its key (`keyOf`), and their weight over the
 * model's own animation. A section whose clip is not read yet is left out, never a guessed width.
 */
export function sequencedPosesAt(
  lanes: readonly SequenceAnimLane[],
  keyOf: (clip: string) => string,
  lengths: ClipLengths,
  time: Us,
): SequencedPoses {
  const weight = trackWeight(lanes, time)
  if (weight <= 0) return { poses: [], weight: 0 }
  const heard: { block: Block; weight: number }[] = []
  for (const lane of lanes) {
    const blocks = placed(lane, keyOf, lengths)
    if (blocks.length === 0) continue
    const within = new Map<Block, number>()
    // Half-open, so two sections laid end to end never both answer for the instant they share.
    for (const block of blocks)
      if (time >= block.section.start && time < endOf(block.section))
        within.set(block, easeOf(block.section, time))
    const sum = [...within.values()].reduce((total, one) => total + one, 0)
    if (sum < 1) {
      const holder = holdingAt(blocks, time)
      within.set(holder, (within.get(holder) ?? 0) + 1 - sum)
    }
    for (const [block, share] of within) heard.push({ block, weight: share })
  }
  const total = heard.reduce((sum, one) => sum + one.weight, 0)
  const poses = heard
    .filter(one => one.weight > 0)
    .map(({ block, weight: share }) => ({
      key: block.key,
      time: sectionClipTime(block.section, block.length, Math.min(time, endOf(block.section))),
      weight: share / Math.max(1, total),
    }))
  return poses.length ? { poses, weight } : { poses: [], weight: 0 }
}

/** The sections of a track, all lanes, at the head: what an agent reads to check a cut. */
export function sectionsAt(lanes: readonly SequenceAnimLane[], time: Us): SequenceAnimSection[] {
  return lanes.flatMap(lane =>
    lane.sections.filter(section => time >= section.start && time < endOf(section)),
  )
}
