import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { paneCount, type PaneRect } from '@/engine/panes'
import { cn } from '@/helpers/cn'
import { isolate } from '@/helpers/format'
import { HINT_TOP } from '@/helpers/tooltip'
import { useEditorStore } from '@/stores/editor'
import type { Quat, V3 } from '@shared/vec3'
import { axesSeenBy, cameraReading, VIEW_AXES, type ViewAxis } from './viewAxes'

/** A view's eye, as far as the readout reads it. */
type AxesEye = { getWorldPosition(): V3; getWorldQuaternion(): Quat }

/** What the readout follows: the views drawn now, and the frames that draw them (`Viewport`). */
export type AxesSource = {
  world: { onFrame(hook: () => void): () => void }
  panes(): readonly { index: number; rect: PaneRect | null; camera(): AxesEye }[]
}

/** As many readouts as the most views a layout draws: those with no view are hidden. */
const SLOTS = Array.from({ length: paneCount('quad') }, (_, index) => index)

/**
 * The tripod in its own pixels: its half side, the length of an arm to the centre of its ball,
 * the ball of a positive end (its letter inside), the dot of a negative end. Arms long enough
 * that two balls never overlap until two axes line up; the side leaves room for a whole ball.
 */
const HALF = 24
const ARM = 16
const BALL = 5.5
const DOT = 2.5
const LETTER_SIZE = 7

/** How faint a positive end pointing straight away from the eye is drawn: dimmed, never grey. */
const FAINTEST = 0.6
/** A negative end's dot, behind or before the eye alike: a hint of the axis's other side. */
const DOT_OPACITY = 0.55

const STROKE: Record<ViewAxis, string> = {
  x: 'stroke-axis-x',
  y: 'stroke-axis-y',
  z: 'stroke-axis-z',
}
const FILL: Record<ViewAxis, string> = { x: 'fill-axis-x', y: 'fill-axis-y', z: 'fill-axis-z' }

/**
 * The tripod over its one line of reading, in the view's corner, bare: discreet, the scene seen
 * through. A pick, an orbit or a marquee starting behind it reaches the canvas: only the line takes
 * the pointer, for its tooltip.
 */
const AXES_LOOK = cn(
  'text-mini absolute end-2 bottom-2 flex flex-col items-end',
  'text-white/90 tabular-nums',
)

/** One readout's elements, found once, and what was last written to them. */
type Slot = {
  box: HTMLElement
  tripod: SVGSVGElement
  arms: Record<ViewAxis, SVGGElement>
  backs: Record<ViewAxis, SVGCircleElement>
  position: HTMLElement
  heading: HTMLElement
  written: { frame: string; order: string; arms: string; position: string; heading: string }
  /** The eye's place and turn last drawn: a pane whose camera did not move is skipped whole. */
  pose: number[]
}

function slotOf(box: HTMLElement): Slot | null {
  const tripod = box.querySelector('svg')
  const position = box.querySelector<HTMLElement>('[data-reading="position"]')
  const heading = box.querySelector<HTMLElement>('[data-reading="heading"]')
  const arm = (axis: ViewAxis) => tripod?.querySelector<SVGGElement>(`[data-axis="${axis}"]`)
  const back = (axis: ViewAxis) => tripod?.querySelector<SVGCircleElement>(`[data-back="${axis}"]`)
  const [x, y, z] = VIEW_AXES.map(arm)
  const [backX, backY, backZ] = VIEW_AXES.map(back)
  if (!tripod || !position || !heading || !x || !y || !z || !backX || !backY || !backZ) return null
  const written = { frame: '', order: '', arms: '', position: '', heading: '' }
  const backs = { x: backX, y: backY, z: backZ }
  return { box, tripod, arms: { x, y, z }, backs, position, heading, written, pose: [] }
}

/** Over its view's rectangle, or the whole canvas for a single view. */
function place(slot: Slot, rect: PaneRect | null) {
  const frame = rect ? `${rect.x},${rect.y},${rect.width},${rect.height}` : 'whole'
  if (slot.written.frame === frame) return
  slot.written.frame = frame
  const { style } = slot.box
  style.left = rect ? `${rect.x}px` : '0'
  style.top = rect ? `${rect.y}px` : '0'
  style.width = rect ? `${rect.width}px` : '100%'
  style.height = rect ? `${rect.height}px` : '100%'
}

/** How opaque an end is drawn, by how far it points toward the eye (1) or away from it (−1). */
const nearness = (toward: number) => (toward >= 0 ? 1 : 1 + toward * (1 - FAINTEST))

/**
 * The three axes as the eye turned by `turn` sees them: each arm to the ball of its positive end,
 * the ball of its negative end across, every end drawn from the farthest to the nearest.
 */
function drawTripod(slot: Slot, turn: Quat) {
  const seen = axesSeenBy(turn)
  const arms = seen
    .map(one => `${one.axis}${one.x.toFixed(3)},${one.y.toFixed(3)},${one.toward.toFixed(2)}`)
    .join(' ')
  if (slot.written.arms === arms) return
  slot.written.arms = arms
  for (const { axis, x, y, toward } of seen) {
    const [ex, ey] = [(x * ARM).toFixed(2), (y * ARM).toFixed(2)]
    const arm = slot.arms[axis]
    const [line, ball, letter] = arm.children
    line?.setAttribute('x2', ex)
    line?.setAttribute('y2', ey)
    ball?.setAttribute('cx', ex)
    ball?.setAttribute('cy', ey)
    letter?.setAttribute('x', ex)
    letter?.setAttribute('y', ey)
    arm.setAttribute('opacity', nearness(toward).toFixed(2))
    const back = slot.backs[axis]
    back.setAttribute('cx', (-x * ARM).toFixed(2))
    back.setAttribute('cy', (-y * ARM).toFixed(2))
  }
  const ends = [
    ...seen.map(one => ({ node: slot.arms[one.axis], toward: one.toward, key: one.axis })),
    ...seen.map(one => ({ node: slot.backs[one.axis], toward: -one.toward, key: `-${one.axis}` })),
  ].sort((a, b) => a.toward - b.toward)
  const order = ends.map(end => end.key).join(' ')
  if (slot.written.order === order) return
  slot.written.order = order
  for (const { node } of ends) slot.tripod.appendChild(node)
}

/** One line of the reading, written only when it reads differently. */
function writeLine(slot: Slot, line: 'position' | 'heading', text: string) {
  if (slot.written[line] === text) return
  slot.written[line] = text
  slot[line].textContent = text
}

/**
 * In the bottom corner of each view, small: the world's axes turning with that view's camera, and
 * where that camera stands and looks. A person never wonders which way is up; an agent reads its
 * camera off a capture. Hidden while a game plays, the game owning the view, and by the Axes show
 * flag. Written at each frame the view draws, never through React: the editor draws on demand, so
 * a still view costs nothing.
 */
export function ViewportAxes({ viewport }: { viewport: AxesSource }) {
  const { t, i18n } = useTranslation()
  const shown = useEditorStore(state => state.showFlags.axes && state.play !== 'playing')
  const holder = useRef<HTMLDivElement | null>(null)
  const language = i18n.language

  // Before the browser paints, so a readout never shows a frame empty or in the wrong place.
  useLayoutEffect(() => {
    const boxes = holder.current?.children
    if (!shown || !boxes) return
    const slots = Array.from(boxes, box => (box instanceof HTMLElement ? slotOf(box) : null))
    const paint = () => {
      const drawn = new Set<number>()
      for (const pane of viewport.panes()) {
        const slot = slots[pane.index]
        if (!slot) continue
        drawn.add(pane.index)
        if (slot.box.hidden) slot.box.hidden = false
        place(slot, pane.rect)
        const eye = pane.camera()
        const turn = eye.getWorldQuaternion()
        const at = eye.getWorldPosition()
        // Another view moving, or the world animating, redraws this one's frame: its camera still.
        const pose = [at.x, at.y, at.z, turn.x, turn.y, turn.z, turn.w]
        if (pose.every((value, index) => value === slot.pose[index])) continue
        slot.pose = pose
        drawTripod(slot, turn)
        const { x, y, z, yaw, pitch } = cameraReading(at, turn, language)
        writeLine(
          slot,
          'position',
          t('viewAxes.position', { x: isolate(x), y: isolate(y), z: isolate(z) }),
        )
        writeLine(
          slot,
          'heading',
          t('viewAxes.heading', { yaw: isolate(yaw), pitch: isolate(pitch) }),
        )
      }
      slots.forEach((slot, index) => {
        if (slot && !drawn.has(index) && !slot.box.hidden) slot.box.hidden = true
      })
    }
    paint()
    return viewport.world.onFrame(paint)
  }, [viewport, shown, t, language])

  if (!shown) return null

  return (
    <div ref={holder} className="pointer-events-none absolute inset-0">
      {SLOTS.map(index => (
        <div key={index} data-pane={index} className="absolute">
          <div className={AXES_LOOK}>
            <svg
              aria-hidden="true"
              className="size-16 shrink-0"
              viewBox={`${-HALF} ${-HALF} ${HALF * 2} ${HALF * 2}`}
            >
              {VIEW_AXES.map(axis => (
                <circle
                  key={`back-${axis}`}
                  data-back={axis}
                  className={FILL[axis]}
                  r={DOT}
                  opacity={DOT_OPACITY}
                />
              ))}
              {VIEW_AXES.map(axis => (
                <g key={axis} data-axis={axis}>
                  <line
                    className={STROKE[axis]}
                    x1={0}
                    y1={0}
                    x2={0}
                    y2={0}
                    strokeWidth={2}
                    strokeLinecap="round"
                  />
                  <circle className={FILL[axis]} r={BALL} />
                  <text
                    className="fill-white font-bold"
                    fontSize={LETTER_SIZE}
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {axis.toUpperCase()}
                  </text>
                </g>
              ))}
            </svg>
            <span
              className="pointer-events-auto flex gap-2 whitespace-nowrap"
              {...HINT_TOP(t('viewAxes.hint'))}
            >
              <span data-reading="position" />
              <span data-reading="heading" />
            </span>
          </div>
        </div>
      ))}
    </div>
  )
}
