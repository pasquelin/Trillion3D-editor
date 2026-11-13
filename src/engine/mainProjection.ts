import type { Camera, Object3D } from 'trillion3d'
import type { Engine } from './loadEngine'
import type { Sight } from './sight'
import { attachPaneNavigation } from './paneNavigation'
import { add, length, scale, sub, type V3 } from '@shared/vec3'
import { gazeOf, gazeTargetOf } from './navigationMath'

/** The two ways the main view draws (ADS's `ProjectionKind`). */
export type Projection = 'perspective' | 'orthographic'

/** ADS's `frustumHeight`: how tall a perspective view is at `distance`, in metres. */
export function frustumHeight(fieldOfView: number, distance: number): number {
  return 2 * distance * Math.tan((fieldOfView * Math.PI) / 360)
}

/**
 * Where the perspective camera stands once a flat view's zoom is spent as distance — ADS's
 * `setProjection`: an orthographic camera zooms by scaling its box, never by moving, so what the
 * wheel left on it becomes distance on the way back rather than being dropped.
 */
export function spentZoom(
  position: V3,
  target: V3,
  zoom: number,
  /** The perspective camera's planes: the distance stays half a plane inside either. */
  planes: { near: number; far: number },
): V3 {
  if (!(zoom > 0) || zoom === 1) return position
  const away = scale(sub(position, target), 1 / zoom)
  const reach = length(away) || 1
  return add(
    target,
    scale(away, Math.min(planes.far / 2, Math.max(planes.near * 2, reach)) / reach),
  )
}

const v3 = ({ x, y, z }: V3): V3 => ({ x, y, z })

/**
 * AI Desktop Studio's projection of the main view (`ViewportState.setProjection`): a flat eye that
 * stands in for the perspective one, swapped in keeping the view still — the same placement, its
 * box as tall at the orbit target as the field of view made it there — and orbited, panned and
 * zoomed by the gestures the quad layout's views use. The engine fixes a camera's projection at
 * its making, hence two cameras rather than one switched. Of one view of the world (`sight`): the
 * world's own, or one drawn into another canvas; the flat eye draws nothing the view's own eye
 * leaves out (`unseen`).
 */
export function createMainProjection(
  engine: Engine,
  sight: Sight,
  canvas: HTMLCanvasElement,
  unseen: readonly Object3D[] = [],
) {
  const main = sight.camera
  const flat: Camera = engine.camera.orthographic({
    near: main.near,
    far: main.far,
    top: 1,
    bottom: -1,
  })
  if (unseen.length) flat.hidden = unseen
  const target: V3 = { x: 0, y: 0, z: 0 }
  let kind: Projection = 'perspective'
  /** Whether the main view is the whole surface rather than the quad layout's first pane. */
  let alone = true
  /** The eye the main view drew through last: a hand-over carries the view from it. */
  let drawing: Camera = main

  const navigation = attachPaneNavigation(sight, canvas, {
    camera: () => flat,
    get target() {
      return target
    },
    turns: () => true,
    live: () => drawing === flat,
    // The main view's own rectangle: the whole canvas, or the first pane of the quad layout.
    rect: () => sight.viewport ?? null,
  })

  /** ADS's `fitProjection`: the box as tall at the target as the field of view makes it there. */
  const size = () => {
    const distance = Math.hypot(
      flat.position.x - target.x,
      flat.position.y - target.y,
      flat.position.z - target.z,
    )
    const half = frustumHeight(main.fov, distance) / 2
    flat.top = half
    flat.bottom = -half
    // ADS's two cameras share their planes: the flat eye clips where the perspective one does.
    flat.near = main.near
    flat.far = main.far
  }

  /** The flat eye takes the perspective one's placement, its pivot straight ahead of it, and its
   *  zoom let go: framing anew shows what it frames. */
  const takeMain = () => {
    const looked = sight.target
    flat.position.set(main.position.x, main.position.y, main.position.z)
    flat.quaternion.set(main.quaternion.x, main.quaternion.y, main.quaternion.z, main.quaternion.w)
    Object.assign(target, gazeTargetOf(v3(main.position), gazeOf(main.quaternion), v3(looked)))
    flat.updateMatrixWorld()
    flat.setViewTarget(target)
    size()
    flat.zoom = 1
  }

  /** The perspective eye takes the flat one's placement back, its zoom spent as distance. */
  const giveBack = () => {
    const at = spentZoom(v3(flat.position), target, flat.zoom, main)
    main.position.set(at.x, at.y, at.z)
    main.quaternion.set(flat.quaternion.x, flat.quaternion.y, flat.quaternion.z, flat.quaternion.w)
    sight.target.set(target.x, target.y, target.z)
    main.updateMatrixWorld()
  }

  /** The camera the main view draws through: the flat eye only while it is on screen. */
  const eye = () => (kind === 'orthographic' && alone ? flat : main)

  /** Hands the main view to the eye it should draw through, keeping the view where it was. */
  const show = () => {
    const wanted = eye()
    if (wanted === drawing) return
    if (wanted === main) giveBack()
    else takeMain()
    // Only the view's own eye is swapped: a side the quad layout's first pane shows stays, and so
    // does a sequence's camera cut.
    if (sight.camera === drawing) sight.camera = wanted
    drawing = wanted
    sight.invalidate()
  }

  return {
    get kind(): Projection {
      return kind
    },
    set(next: Projection) {
      kind = next
      show()
    },
    /**
     * Whether the main view is the whole surface. The quad layout aims its views from the
     * perspective camera and draws its first one through it, so the flat eye steps aside first.
     */
    alone(whole: boolean) {
      alone = whole
      show()
    },
    /** The perspective camera was placed (framed, a bookmark, an agent): the flat eye follows. */
    followMain() {
      if (drawing === flat) takeMain()
      sight.invalidate()
    },
    /** The lens changed: the box and the planes it gives the flat eye (ADS's `setFieldOfView`). */
    refit() {
      if (drawing === flat) size()
      sight.invalidate()
    },
    eye,
    /** The view as a perspective camera would stand to show it: what bookmarks and agents read. */
    pose(): { position: V3; target: V3 } {
      if (drawing === main) return { position: v3(main.position), target: v3(sight.target) }
      return {
        position: spentZoom(v3(flat.position), target, flat.zoom, main),
        target: v3(target),
      }
    },
    /** Moves what draws and what it looks at together (ADS's frame follow). */
    shift(dx: number, dy: number, dz: number) {
      drawing.position.set(
        drawing.position.x + dx,
        drawing.position.y + dy,
        drawing.position.z + dz,
      )
      if (drawing === flat) {
        Object.assign(target, { x: target.x + dx, y: target.y + dy, z: target.z + dz })
        flat.setViewTarget(target)
      } else {
        const looked = sight.target
        looked.set(looked.x + dx, looked.y + dy, looked.z + dz)
      }
      sight.invalidate()
    },
    dispose() {
      navigation.dispose()
      if (sight.camera === flat) sight.camera = main
    },
  }
}
