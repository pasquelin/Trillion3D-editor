import type { Camera, ViewRect, World } from 'trillion3d'
import { currentScheme, flySpeedNow } from '@/stores/bindings'
import { useEditorStore } from '@/stores/editor'
import { add, scale, type V3 } from '@shared/vec3'
import { withinClick } from './marqueeSelection'
import {
  dollyTo,
  dragNotchesOf,
  gazeOf,
  gazeTargetOf,
  gestureOf,
  maskOf,
  notchesOf,
  orbitAround,
  panBy,
  rightOf,
  upOf,
  walkBy,
  DOLLY_RATE,
  cameraPoseOf,
  type CameraPose,
  type Gesture,
} from './navigationMath'
import { inRect } from './panes'

/**
 * The gestures of a view of the quad layout, as AI Desktop Studio gives its added panes: the
 * navigation scheme's own drags, on the camera that pane draws through.
 *
 * A side view's rotation is locked while panning and zooming stay — those move where one looks
 * from, never the direction (ADS's `placePane`). An orthographic view zooms by its box, since it
 * shows the same thing wherever it stands; a perspective one dollies.
 */

type PaneRig = {
  /** The camera the pane draws through now. */
  camera(): Camera
  /** What it looks at: what an orbit turns around and a pan carries along. */
  readonly target: V3
  /** Whether a drag may turn it: a free view and a camera do, a side never. */
  turns(): boolean
  /** Whether the pane takes gestures at all now. */
  live(): boolean
  /** The rectangle of the canvas the pane is drawn over, CSS pixels from its top left; the whole
   *  canvas when null. A press or a wheel outside it belongs to another view. */
  rect(): ViewRect | null
  /** A gesture let go: what moved is worth writing down (a camera of the level). */
  settled?(): void
}

type Drag = { kind: Gesture; pointerId: number; button: number; x: number; y: number }

/** How long the wheel rests before its notches count as one gesture done, as the main view's. */
const WHEEL_SETTLES_MS = 250

/** The smallest and largest magnification a side view's wheel reaches. */
const ZOOM = { min: 0.02, max: 200 }

export function attachPaneNavigation(world: World, canvas: HTMLCanvasElement, rig: PaneRig) {
  let drag: Drag | null = null
  let moved = false
  /** A burst of wheel notches is one gesture: it settles once the wheel rests. */
  let wheelResting: ReturnType<typeof setTimeout> | null = null

  const area = (): ViewRect =>
    rig.rect() ?? { x: 0, y: 0, width: canvas.clientWidth, height: canvas.clientHeight }
  const width = () => area().width || 1
  const height = () => area().height || 1
  /** Whether a pointer is over this pane, not over another view of the canvas. */
  const over = (event: MouseEvent): boolean => inRect(area(), event.offsetX, event.offsetY)
  // Read at each use: the pane re-aims its target whenever its view changes.
  const target = (): V3 => rig.target

  const write = (camera: Camera, { position, quaternion }: CameraPose) => {
    camera.position.set(position.x, position.y, position.z)
    camera.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w)
    camera.updateMatrixWorld()
    camera.setViewTarget(target())
    world.invalidate()
  }
  const setTarget = (point: V3) => {
    const held = target()
    held.x = point.x
    held.y = point.y
    held.z = point.z
  }

  /** World metres one CSS pixel spans across an orthographic box. */
  const boxPixel = (camera: Camera) => (camera.top - camera.bottom) / camera.zoom / height()

  const zoomBox = (camera: Camera, notches: number, at?: { x: number; y: number }) => {
    const before = camera.zoom
    const after = Math.min(ZOOM.max, Math.max(ZOOM.min, before * (1 + DOLLY_RATE) ** notches))
    if (after === before) return
    // Anchored at the pointer: the point under it stays under it, as a map zooms.
    if (at) {
      const { quaternion, position } = cameraPoseOf(camera)
      const half = (camera.top - camera.bottom) / 2
      const aspect = width() / height()
      const ndcX = (at.x / width()) * 2 - 1
      const ndcY = 1 - (at.y / height()) * 2
      const shrink = 1 / before - 1 / after
      const step = add(
        scale(rightOf(quaternion), ndcX * half * aspect * shrink),
        scale(upOf(quaternion), ndcY * half * shrink),
      )
      write(camera, { position: add(position, step), quaternion })
      setTarget(add(target(), step))
    }
    camera.zoom = after
    world.invalidate()
  }

  const apply = (kind: Gesture, deltaX: number, deltaY: number) => {
    const camera = rig.camera()
    const now = cameraPoseOf(camera)
    const flat = camera.projection === 'orthographic'
    if (kind === 'orbit') {
      // A side view refuses through `turns`; a flat view that may turn orbits like any other.
      if (rig.turns()) write(camera, orbitAround(now, target(), deltaX, deltaY, height()))
      return
    }
    if (kind === 'pan') {
      if (flat) {
        const metres = boxPixel(camera)
        const step = add(
          scale(rightOf(now.quaternion), -deltaX * metres),
          scale(upOf(now.quaternion), deltaY * metres),
        )
        write(camera, { position: add(now.position, step), quaternion: now.quaternion })
        return setTarget(add(target(), step))
      }
      const slid = panBy(now, target(), deltaX, deltaY, height(), camera.fov)
      write(camera, { position: slid.position, quaternion: now.quaternion })
      return setTarget(slid.pivot)
    }
    if (kind === 'walk') {
      const walked = walkBy(now, target(), deltaX, deltaY, flySpeedNow())
      setTarget(walked.pivot)
      return write(camera, walked.pose)
    }
    const notches = dragNotchesOf(deltaX, deltaY)
    if (flat) return zoomBox(camera, notches)
    const gaze = gazeOf(now.quaternion)
    const step = dollyTo(now.position, gaze, target(), notches)
    write(camera, { position: step.position, quaternion: now.quaternion })
    setTarget(gazeTargetOf(step.position, gaze, step.pivot ?? target()))
  }

  const end = () => {
    const ended = drag
    drag = null
    if (ended && moved) rig.settled?.()
    moved = false
  }

  const onPointerDown = (event: PointerEvent) => {
    if (!rig.live() || !over(event) || event.pointerType === 'touch') return
    if (useEditorStore.getState().play === 'playing') return
    const flat = rig.camera().projection === 'orthographic'
    const kind = gestureOf(event, currentScheme(), flat)
    // The rectangle is the viewport's to draw — a side view's walk chord too, flat as it is.
    if (!kind || kind === 'marquee' || (kind === 'orbit' && !rig.turns())) return
    // The middle button would start the browser's autoscroll.
    if (event.button === 1) event.preventDefault()
    end()
    drag = {
      kind,
      pointerId: event.pointerId,
      button: event.button,
      x: event.clientX,
      y: event.clientY,
    }
    try {
      canvas.setPointerCapture(event.pointerId)
    } catch {
      // A pointer already gone: the window's listeners still end the drag.
    }
  }

  const onPointerMove = (event: PointerEvent) => {
    const held = drag
    if (!held || event.pointerId !== held.pointerId) return
    // `buttons` is the reading that cannot lie: a release swallowed elsewhere ends it here.
    if ((event.buttons & maskOf(held.button)) === 0) return end()
    const deltaX = event.clientX - held.x
    const deltaY = event.clientY - held.y
    // A walk waits for the pointer to leave a click's reach, as the main view's.
    if (held.kind === 'walk' && !moved && withinClick(deltaX, deltaY)) return
    held.x = event.clientX
    held.y = event.clientY
    if (deltaX === 0 && deltaY === 0) return
    moved = true
    apply(held.kind, deltaX, deltaY)
  }

  const onPointerUp = (event: PointerEvent) => {
    if (drag && event.pointerId === drag.pointerId) end()
  }

  const onWheel = (event: WheelEvent) => {
    if (!rig.live() || !over(event) || useEditorStore.getState().play === 'playing') return
    event.preventDefault()
    const camera = rig.camera()
    const notches = notchesOf(event.deltaY, event.deltaMode)
    if (camera.projection === 'orthographic')
      return zoomBox(camera, notches, { x: event.offsetX - area().x, y: event.offsetY - area().y })
    const now = cameraPoseOf(camera)
    const gaze = gazeOf(now.quaternion)
    const step = dollyTo(now.position, gaze, target(), notches)
    write(camera, { position: step.position, quaternion: now.quaternion })
    setTarget(gazeTargetOf(step.position, gaze, step.pivot ?? target()))
    if (wheelResting !== null) clearTimeout(wheelResting)
    wheelResting = setTimeout(() => {
      wheelResting = null
      rig.settled?.()
    }, WHEEL_SETTLES_MS)
  }

  // No menu drawn over the view, as over the main one.
  const onContextMenu = (event: Event) => {
    if (rig.live()) event.preventDefault()
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('contextmenu', onContextMenu)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', end)

  return {
    /** Whether a drag of this pane is under way: the working view must not change mid-gesture. */
    get dragging() {
      return drag !== null || wheelResting !== null
    },
    dispose() {
      end()
      if (wheelResting !== null) clearTimeout(wheelResting)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', end)
    },
  }
}

export type PaneNavigation = ReturnType<typeof attachPaneNavigation>
