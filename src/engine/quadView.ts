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
import { sameValues } from '@/helpers/objects'

/**
 * The four views of a modelling package — top, front, left and the one being flown — as AI
 * Desktop Studio splits its viewport (`ViewportPaneLayout.ts`, `SceneRendererViews.ts`).
 *
 * As ADS, the four are drawn into one canvas: the world's own view over the first rectangle
 * (`world.viewport`), the three others over theirs (`world.addView({ viewport })`), laid out with
 * ADS's own arithmetic (`paneRects`). The handles, the rays and the gestures of each read the
 * pointer in its rectangle. Each view shares the world — scene, shadows, materials — and owns its
 * camera.
 */

/** One view of the layout as the viewport works in it: the rectangle of the canvas it is drawn
 *  over (the whole canvas when null), and the eye. */
export type PaneSurface = { index: number; rect: PaneRect | null; camera(): Camera }

type QuadHost = {
  /** How big everything the level holds is, or `null` for an empty level. */
  levelSize(): V3 | null
  /** A camera of the level by actor id — the object that stands for it, and its optics. */
  levelCamera(id: string): { object: Object3D; lens: Lens } | null
  /** A camera of the level was steered in its pane: where it now stands, to write down. */
  onCameraSteered(id: string, pose: CameraPose): void
  /** A pane was added or taken away: what binds to each canvas follows. */
  onPanes(): void
  /** What no view of the layout draws: a sequence's stand-ins, the sequence's own view's alone. */
  unseen: readonly Object3D[]
}

/** The near and far planes of a side view: it stands `SIDE_VIEW_DISTANCE` away, and sees past. */
const SIDE_NEAR = 0.1
const SIDE_FAR = 1000

type Pane = {
  index: number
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
  let layout: PaneLayout = 'single'
  let views: readonly PaneView[] = DEFAULT_PANE_VIEWS
  let panes: Pane[] = []
  let rects: PaneRect[] = []

  /** A pane's eye, drawing nothing the layout leaves out. */
  const unseeing = (camera: Camera): Camera => {
    if (host.unseen.length) camera.hidden = host.unseen
    return camera
  }
  const newFlat = () =>
    unseeing(engine.camera.orthographic({ near: SIDE_NEAR, far: SIDE_FAR, top: 3, bottom: -3 }))
  const newLens = () => unseeing(engine.camera.perspective({ fov: main.fov, near: main.near }))
  /** Whether an eye hides more than the layout does: a camera of the level's own body. */
  const hidesMore = (camera: Camera) => camera.hidden.length !== host.unseen.length

  const cameraOf = (pane: Pane): Camera =>
    pane.view ? pane.view.camera : pane.index === 0 && pane.shows !== 'free' ? pane.flat : main

  const steering = (pane: Pane) => pane.navigation.dragging

  /** Builds a pane: its view over its rectangle of the canvas, its two cameras, its gestures. */
  const createPane = (index: number): Pane => {
    const flat = newFlat()
    const pane: Pane = {
      index,
      view: null,
      flat,
      lens: newLens(),
      shows: 'free',
      target: { x: 0, y: 0, z: 0 },
      navigation: attachPaneNavigation(world, canvas, {
        camera: () => cameraOf(pane),
        get target() {
          return pane.target
        },
        turns: () => pane.shows === 'free' || isCameraView(pane.shows),
        // The first pane, free, is the main view's: its own navigation drives it.
        live: () => layout === 'quad' && (index > 0 || pane.shows !== 'free'),
        rect: () => rects[index] ?? null,
        settled: () => {
          const shown = pane.shows
          if (isCameraView(shown)) host.onCameraSteered(shown.nodeId, cameraPoseOf(cameraOf(pane)))
        },
      }),
    }
    if (index > 0) pane.view = world.addView({ viewport: rects[index], camera: flat })
    return pane
  }

  const disposePane = (pane: Pane) => {
    pane.navigation.dispose()
    pane.view?.dispose()
  }

  /** Where each view is drawn over the canvas, from ADS's arithmetic, in its CSS pixels. */
  const layOut = () => {
    rects = paneRects(layout, canvas.clientWidth, canvas.clientHeight)
    world.viewport = layout === 'single' ? undefined : rects[0]
    for (const pane of panes) if (pane.view) pane.view.viewport = rects[pane.index]
  }
  const resizing = new ResizeObserver(() => layOut())
  resizing.observe(canvas)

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
      if (hidesMore(pane.lens)) pane.lens.hidden = host.unseen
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
    if (hidesMore(flat)) flat.hidden = host.unseen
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
      if (lens.hidden[0] !== held.object) lens.hidden = [held.object, ...host.unseen]
      lens.position.set(position.x, position.y, position.z)
      lens.quaternion.set(turn.x, turn.y, turn.z, turn.w)
      // What the orbit of that pane turns around: a point ahead of the lens.
      pane.target = add(v3(position), scale(gazeOf(v3w(turn)), PIVOT_AHEAD))
    }
  }
  const unhookFollow = world.beforeFrame(() => followCameras())

  return {
    get layout(): PaneLayout {
      return layout
    },
    get views(): readonly PaneView[] {
      return views
    },
    /** Every pane, the first one first: its canvas and its eye. */
    surfaces(): PaneSurface[] {
      const all = layout === 'single' ? [] : panes
      if (all.length === 0) return [{ index: 0, rect: null, camera: () => world.camera }]
      return all.map(pane => ({
        index: pane.index,
        rect: rects[pane.index] ?? null,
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
      // The point stays the canvas's: the engine reads it in the pane's rectangle itself.
      return engine.canvasRay(cameraOf(pane), canvas, { x, y }, undefined, rect)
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
      world.camera = main
      // The rectangles first: each view is made over its own.
      layOut()
      if (next === 'quad') {
        panes = [0, 1, 2, 3].map(createPane)
        placePanes()
      }
      host.onPanes()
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
        if (!sameValues(view, before[pane.index] ?? 'free')) placePane(pane, view, target)
      }
      world.invalidate()
    },
    dispose() {
      unhookFollow()
      resizing.disconnect()
      for (const pane of panes) disposePane(pane)
      panes = []
      world.camera = main
      world.viewport = undefined
    },
  }
}

function v3w({ x, y, z, w }: { x: number; y: number; z: number; w: number }) {
  return { x, y, z, w }
}
