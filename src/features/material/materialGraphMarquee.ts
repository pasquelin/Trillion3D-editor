import { boxBetween, idsTouching, type Point, type ScreenBox } from '@/engine/marqueeSelection'
import { COMMENT_TITLE, type Frame } from './materialGraphLayout'

/**
 * What a rectangle dragged over the ground of a material graph selects, in graph pixels: the
 * viewport's touching rule (`marqueeSelection.ts`, AI Desktop Studio's) on the boxes the canvas
 * draws, with the graph editors' three modes.
 */

/** A plain drag replaces the selection, Shift adds to it, ⌘/Ctrl takes away from it. */
export type MarqueeMode = 'replace' | 'add' | 'remove'

type Modifiers = { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }

/** ⌘/Ctrl read before Shift, as the graph editors read them: holding both takes away. */
export function marqueeModeOf(keys: Modifiers): MarqueeMode {
  if (keys.metaKey || keys.ctrlKey) return 'remove'
  return keys.shiftKey ? 'add' : 'replace'
}

/** Something a marquee can take, by the frame it is taken by. */
export type MarqueeBody = { id: string; frame: Frame }

/**
 * The nodes by their whole box, the comment boxes by their title strip alone: a rectangle drawn
 * inside a comment picks the nodes it frames without the comment, which a drag would carry.
 */
export function marqueeBodies(
  nodes: Iterable<readonly [string, Frame]>,
  comments: Iterable<MarqueeBody>,
): MarqueeBody[] {
  const bodies: MarqueeBody[] = []
  for (const [id, frame] of nodes) bodies.push({ id, frame })
  for (const { id, frame } of comments)
    bodies.push({ id, frame: { ...frame, height: Math.min(frame.height, COMMENT_TITLE) } })
  return bodies
}

/** The rectangle two dragged corners carve out, whichever way the hand went. */
export function frameBetween(from: Point, to: Point): Frame {
  const box = boxBetween(from, to)
  return { x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY }
}

const screenBoxOf = (frame: Frame): ScreenBox => ({
  minX: frame.x,
  minY: frame.y,
  maxX: frame.x + frame.width,
  maxY: frame.y + frame.height,
})

/** The selection the rectangle leaves: what it touches, in place of, added to or taken from it. */
export function marqueePick(
  rect: Frame,
  bodies: Iterable<MarqueeBody>,
  selected: readonly string[],
  mode: MarqueeMode,
): string[] {
  const touched = idsTouching(
    screenBoxOf(rect),
    [...bodies].map(body => ({ id: body.id, box: screenBoxOf(body.frame) })),
  )
  if (mode === 'replace') return touched
  if (mode === 'add') return [...new Set([...selected, ...touched])]
  const gone = new Set(touched)
  return selected.filter(id => !gone.has(id))
}
