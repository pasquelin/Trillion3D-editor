import type { ScreenBox } from '@/engine/marqueeSelection'

export type ViewportMarqueeProps = {
  /** In CSS pixels from the canvas' top-left corner, or `null` while nothing is being dragged. */
  box: ScreenBox | null
}

/**
 * The rectangle being dragged, over the canvas (AI Desktop Studio's `SceneDocumentMarquee`). In
 * the DOM rather than in the scene: an outline drawn by the engine costs a pass a frame, and
 * answers to no camera and no light.
 */
export function ViewportMarquee({ box }: ViewportMarqueeProps) {
  if (!box) return null

  const width = box.maxX - box.minX
  const height = box.maxY - box.minY
  // Marching ants, as every image and 3D tool draws a selection: grey dashes running over a dark
  // hairline, readable on a bright sky and a dark floor alike, and no fill over what is picked.
  return (
    <svg
      aria-hidden
      data-sc="section:scene.marquee"
      className="pointer-events-none absolute overflow-visible"
      style={{ left: box.minX, top: box.minY, width, height }}
    >
      <rect
        x={0.5}
        y={0.5}
        width={Math.max(0, width - 1)}
        height={Math.max(0, height - 1)}
        className="fill-none stroke-(--color-chassis)"
      />
      <rect
        x={0.5}
        y={0.5}
        width={Math.max(0, width - 1)}
        height={Math.max(0, height - 1)}
        className="marching-ants fill-none stroke-(--color-muted)"
      />
    </svg>
  )
}
