import type { Camera, Object3D, World, WorldView } from 'trillion3d'
import { applyLens, BARE_LENS, type Lens } from '@/runtime/lens'
import { add, scale, type V3 } from '@shared/vec3'
import type { Engine } from './loadEngine'
import {
  gazeOf,
  gazeTargetOf,
  PIVOT_AHEAD,
  cameraPoseOf,
  SIDE_DIRECTION,
  type CameraPose,
} from './navigationMath'
import { attachPaneNavigation, type PaneNavigation } from './paneNavigation'
import { paneAt, paneRects, type PaneLayout, type PaneRect } from './panes'
import {
  DEFAULT_PANE_VIEWS,
  isCameraView,
  SIDE_VIEW_DISTANCE,
  sideViewHeight,
  type PaneView,
} from './paneView'

/**
 * The four views of a modelling package — top, front, left and the one being flown — as AI
 * Desktop Studio splits its viewport (`ViewportPaneLayout.ts`, `SceneRendererViews.ts`).
 *
 * ADS draws the four into one canvas with a scissor. The engine draws a view of the same world
 * into a canvas of its own (`world.addView`), and its transform handles, picking and navigation
 * read their pointer on a whole canvas: so the world's canvas takes the first quarter and three
 * canvases the other three, laid out with ADS's own arithmetic (`paneRects`). Each view shares
 * the world — scene, shadows, materials — and owns its camera.
 */

/** One view of the layout as the viewport works in it: where the pointer lands, and the eye. */
export type PaneSurface = { index: number; canvas: HTMLCanvasElement; camera(): Camera }

type QuadHost = {
  /** How big everything the level holds is, or `null` for an empty level. */
  levelSize(): V3 | null
  /** A camera of the level by actor id — the object that stands for it, and its optics. */
  levelCamera(id: string): { object: Object3D; lens: Lens } | null
  /** A camera of the level was steered in its pane: where it now stands, to write down. */
  onCameraSteered(id: string, pose: CameraPose): void
  /** A pane was added or taken away: what binds to each canvas follows. */
  onPanes(): void
  /** The pointer settled in another pane: the handles go to it. */
  onActivePane(index: number): void
  /** Whether the working pane must hold — a handle is being dragged. */
  frozen(): boolean
}

/** The near and far planes of a side view: it stands `SIDE_VIEW_DISTANCE` away, and sees past. */
const SIDE_NEAR = 0.1
const SIDE_FAR = 1000

type Pane = {
  index: number
  canvas: HTMLCanvasElement
  /** The engine's view; none for the first pane, which is the world's own. */
  view: WorldView | null
  /** The camera of a side: flat, its rotation locked. */
  flat: Camera
  /** The camera of a free pane, or the one that follows a camera of the level. */
  lens: Camera
  shows: PaneView
  target: V3
  navigation: PaneNavigation
}

const v3 = ({ x, y, z }: V3): V3 => ({ x, y, z })

/** A perspective eye's optics, as a lens. */
const lensOfEye = (eye: Camera): Lens => ({
  projection: 'perspective',
  fov: eye.fov,
  near: eye.near,
  far: eye.far,
  zoom: eye.zoom,
  halfHeight: eye.top,
  ...BARE_LENS,
})

export function createQuadView(
  engine: Engine,
  world: World,
  canvas: HTMLCanvasElement,
  host: QuadHost,
) {
  /** The editor's own eye: what the first pane draws through while it is free. */
  const main = world.camera
  const surface = canvas.parentElement ?? canvas
  let layout: PaneLayout = 'single'
  let views: readonly PaneView[] = DEFAULT_PANE_VIEWS
  let panes: Pane[] = []
  let rects: PaneRect[] = []
  let active = 0

  const newFlat = () =>
    engine.camera.orthographic({ near: SIDE_NEAR, far: SIDE_FAR, top: 3, bottom: -3 })
  const newLens = () => engine.camera.perspective({ fov: main.fov, near: main.near })

  const cameraOf = (pane: Pane): Camera =>
    pane.view ? pane.view.camera : pane.index === 0 && pane.shows !== 'free' ? pane.flat : main

  const steering = (pane: Pane) => pane.navigation.dragging

  /** Builds a pane: its canvas beside the world's, its view, its two cameras, its gestures. */
  const createPane = (index: number): Pane => {
    const own = index === 0 ? canvas : document.createElement('canvas')
    if (index > 0) {
      own.className = 'absolute block outline-none'
      own.style.touchAction = 'none'
      surface.append(own)
    }
    const flat = newFlat()
    const pane: Pane = {
      index,
      canvas: own,
      view: null,
      flat,
      lens: newLens(),
      shows: 'free',
      target: { x: 0, y: 0, z: 0 },
      navigation: attachPaneNavigation(world, own, {
        camera: () => cameraOf(pane),
        get target() {
          return pane.target
        },
        turns: () => pane.shows === 'free' || isCameraView(pane.shows),
        // The first pane, free, is the main view's: its own navigation drives it.
        live: () => layout === 'quad' && (index > 0 || pane.shows !== 'free'),
        settled: () => {
          const shown = pane.shows
          if (isCameraView(shown)) host.onCameraSteered(shown.nodeId, cameraPoseOf(cameraOf(pane)))
        },
      }),
    }
    if (index > 0) pane.view = world.addView({ canvas: own, camera: flat })
    return pane
  }

  const disposePane = (pane: Pane) => {
    pane.navigation.dispose()
    pane.view?.dispose()
    if (pane.index > 0) pane.canvas.remove()
  }

  /** Where each canvas sits, from ADS's arithmetic, in CSS pixels of the viewport. */
  const layOut = () => {
    rects = paneRects(layout, surface.clientWidth, surface.clientHeight)
    if (layout === 'single') return place(canvas, null)
    for (const pane of panes) place(pane.canvas, rects[pane.index] ?? null)
  }
  const resizing = new ResizeObserver(() => layOut())
  resizing.observe(surface)

  /** What the main view looks at, never the raw pivot: a pane opens centred on what one sees. */
  const lookedAt = (): V3 => {
    const position = v3(main.position)
    return gazeTargetOf(position, gazeOf(main.quaternion), v3(world.controls.target))
  }

  /** One pane: a camera of the level looks through itself, a side view is aimed at `target`. */
  const placePane = (pane: Pane, view: PaneView, target: V3) => {
    const previous = cameraOf(pane)
    // The first pane draws with the editor's own camera, which can be lent none (ADS's menu).
    pane.shows = pane.index === 0 && isCameraView(view) ? 'free' : view
    if (isCameraView(pane.shows)) {
      if (pane.view) pane.view.camera = pane.lens
      followCameras()
      return
    }
    if (pane.shows === 'free') {
      // A lens that looked through a camera of the level shows its marker again.
      if (pane.lens.hidden.length) pane.lens.hidden = []
      // ...and the editor's optics, a camera of the level having lent it its own.
      applyLens(pane.lens, { ...lensOfEye(main), zoom: 1 })
      if (pane.index === 0) world.camera = main
      else if (pane.view && previous !== pane.lens) {
        // A side turned free keeps where it stood, now with depth: the target stays ahead.
        pane.lens.position.copy(previous.position)
        pane.lens.quaternion.copy(previous.quaternion)
        pane.view.camera = pane.lens
      }
      return
    }
    const half = sideViewHeight(host.levelSize()) / 2
    const flat = pane.flat
    const from = add(target, scale(SIDE_DIRECTION[pane.shows], SIDE_VIEW_DISTANCE))
    // The flat eye may have looked through an orthographic camera of the level, its bars, its
    // overscan and its look with it: a side again, bare.
    if (flat.hidden.length) flat.hidden = []
    applyLens(flat, {
      projection: 'orthographic',
      fov: flat.fov,
      near: SIDE_NEAR,
      far: SIDE_FAR,
      zoom: 1,
      halfHeight: half,
      ...BARE_LENS,
    })
    flat.position.set(from.x, from.y, from.z)
    flat.lookAt(target.x, target.y, target.z)
    flat.setViewTarget(target)
    pane.target = v3(target)
    if (pane.view) pane.view.camera = flat
    else world.camera = flat
  }

  const placePanes = () => {
    const target = lookedAt()
    for (const pane of panes) placePane(pane, views[pane.index] ?? 'free', target)
    world.invalidate()
  }

  /** A pane through a camera of the level draws where that camera stands, unless steered. */
  const followCameras = () => {
    for (const pane of panes) {
      const shown = pane.shows
      if (!isCameraView(shown) || steering(pane)) continue
      const held = host.levelCamera(shown.nodeId)
      if (!held) continue
      const position = held.object.getWorldPosition()
      const turn = held.object.getWorldQuaternion()
      // An orthographic camera of the level is looked through the pane's flat eye.
      const lens = held.lens.projection === 'orthographic' ? pane.flat : pane.lens
      if (pane.view && pane.view.camera !== lens) pane.view.camera = lens
      applyLens(lens, held.lens)
      // The camera's own marker stands around the lens: seen from inside, it hides the view.
      if (lens.hidden[0] !== held.object) lens.hidden = [held.object]
      lens.position.set(position.x, position.y, position.z)
      lens.quaternion.set(turn.x, turn.y, turn.z, turn.w)
      // What the orbit of that pane turns around: a point ahead of the lens.
      pane.target = add(v3(position), scale(gazeOf(v3w(turn)), PIVOT_AHEAD))
    }
  }
  const unhookFollow = world.beforeFrame(() => followCameras())

  /** The pane under the pointer, settled on each move; held while a gesture works in one. */
  const armPane = (event: PointerEvent) => {
    if (layout === 'single') return
    if (host.frozen() || panes.some(steering)) return
    const box = surface.getBoundingClientRect()
    const found = paneAt(rects, event.clientX - box.left, event.clientY - box.top)
    if (found === null || found === active) return
    active = found
    host.onActivePane(found)
  }
  // In the capture phase, ahead of every canvas: the handles must be the pane's before its press.
  surface.addEventListener('pointermove', armPane, true)
  surface.addEventListener('pointerdown', armPane, true)

  return {
    get layout(): PaneLayout {
      return layout
    },
    get views(): readonly PaneView[] {
      return views
    },
    /** The pane the pointer last settled in: the one the handles work in. */
    get active(): number {
      return active
    },
    /** Every pane, the first one first: its canvas and its eye. */
    surfaces(): PaneSurface[] {
      const all = layout === 'single' ? [] : panes
      if (all.length === 0) return [{ index: 0, canvas, camera: () => world.camera }]
      return all.map(pane => ({
        index: pane.index,
        canvas: pane.canvas,
        camera: () => cameraOf(pane),
      }))
    },
    /**
     * The world ray through a point of the viewport, in CSS pixels from its top-left corner, as
     * the pane under it draws it: what a drop lands on, whichever view it fell in.
     */
    rayAt(x: number, y: number) {
      const index = layout === 'single' ? 0 : (paneAt(rects, x, y) ?? 0)
      const pane = panes[index]
      const rect = rects[index]
      if (layout === 'single' || !pane || !rect)
        return engine.canvasRay(world.camera, canvas, { x, y })
      return engine.canvasRay(cameraOf(pane), pane.canvas, { x: x - rect.x, y: y - rect.y })
    },
    /**
     * Four views or one. The added views arrive aimed at what the main view looks at; the first
     * pane gives the editor's camera back when the layout goes back to one.
     */
    setLayout(next: PaneLayout) {
      if (next === layout) return
      layout = next
      for (const pane of panes) disposePane(pane)
      panes = []
      active = 0
      world.camera = main
      if (next === 'quad') {
        panes = [0, 1, 2, 3].map(createPane)
        placePanes()
      }
      layOut()
      host.onPanes()
      host.onActivePane(0)
      world.invalidate()
    },
    /**
     * What each view shows: a side, or a camera free to turn. Only a free view orbits — a side
     * view exists BECAUSE it does not turn — while panning and zooming stay (ADS's `setPaneViews`).
     */
    setPaneViews(next: readonly PaneView[]) {
      const before = views
      views = [...next]
      if (layout !== 'quad') return
      const target = lookedAt()
      for (const pane of panes) {
        const view = views[pane.index] ?? 'free'
        if (JSON.stringify(view) !== JSON.stringify(before[pane.index] ?? 'free'))
          placePane(pane, view, target)
      }
      world.invalidate()
    },
    dispose() {
      unhookFollow()
      resizing.disconnect()
      surface.removeEventListener('pointermove', armPane, true)
      surface.removeEventListener('pointerdown', armPane, true)
      for (const pane of panes) disposePane(pane)
      panes = []
      world.camera = main
    },
  }
}

/** A canvas on its rectangle of the viewport, or back to the stylesheet's whole box. */
function place(canvas: HTMLCanvasElement, rect: PaneRect | null) {
  const style = canvas.style
  style.position = rect ? 'absolute' : ''
  style.left = rect ? `${rect.x}px` : ''
  style.top = rect ? `${rect.y}px` : ''
  style.width = rect ? `${rect.width}px` : ''
  style.height = rect ? `${rect.height}px` : ''
}

function v3w({ x, y, z, w }: { x: number; y: number; z: number; w: number }) {
  return { x, y, z, w }
}
