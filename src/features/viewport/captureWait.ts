import { drawsNode, type Isolation } from '@/engines/scene/isolation'
import { CUBE_CAPTURE_DEFAULTS } from '@/model/cubeCapture'
import type { Actor, ActorOf } from '@/model/level'

/** Why a Cube Capture is not captured: it gives no light, or it is hidden and holds no picture. */
export type CaptureWait = 'dark' | 'hidden'

/** Whether a capture gives no light: nothing it holds would be seen. */
export const isDark = (capture: ActorOf<'cubeCapture'>): boolean =>
  (capture.brightness ?? CUBE_CAPTURE_DEFAULTS.brightness) === 0

/**
 * What `capture` waits on, by the one rule the Capture button and `viewport.captureReflections`
 * share: it gives light, and it and every parent show, in the scene and in what the view hides.
 */
export function captureWait(
  capture: ActorOf<'cubeCapture'>,
  actors: ReadonlyMap<string, Actor>,
  isolation: Isolation,
): CaptureWait | null {
  if (isDark(capture)) return 'dark'
  let at: Actor | undefined = capture
  while (at) {
    if (!drawsNode(isolation, at.id, at.visible)) return 'hidden'
    at = at.parentId === null ? undefined : actors.get(at.parentId)
  }
  return null
}
