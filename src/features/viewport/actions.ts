import { z } from 'zod'
import { bytesToBase64 } from '@shared/base64'
import { GIZMO_SIZE } from '@shared/domain/settings'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { requireViewport } from '@/engine/viewportRegistry'
import { PaneLayout } from '@/engine/panes'
import { isCameraView, PANE_VIEWS, type PaneView } from '@/engine/paneView'
import { Vec3 } from '@/model/level'
import { useSettings } from '@/stores/appearance'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { kindSnap, masterSnap, SNAP_KINDS, type SnapState } from './snapping'
import { DISPLAY_GAPS, DisplayMode } from './displayModes'
import { noViewport } from './viewActions'
import { modelModeKeeps } from './viewportToolFacts'
import { frontKind, isSequenceTab } from '@/features/shell/documents'
import { useEditedTab } from './frontDocument'

/** The level viewport: what an agent looks through and points with. */

/** What a view of the quad layout may show: a side, the free view, or a camera of the level. */
const PaneViewInput = z.union([
  z.enum(PANE_VIEWS),
  z.object({ kind: z.literal('camera'), nodeId: z.string().min(1) }),
])

/** Whether the view the actions reach is a sequence's tab's, drawn into a canvas of its own. */
const reachesSequenceView = () => isSequenceTab(useEditedTab.getState().id)

/** The layout and the four views, as `viewport.getCamera` reports them. */
const paneState = () => {
  const { quad, panes, play } = useEditorStore.getState()
  return {
    layout: quad ? 'quad' : 'single',
    panes,
    // A game is always played in one view, and a sequence's tab draws one, whatever the layout
    // says.
    drawn: quad && play !== 'playing' && !reachesSequenceView() ? 'quad' : 'single',
  }
}

/** Refuses a view no pane can take, saying why: the first pane, or a camera the level lacks. */
function checkedView(pane: number, view: PaneView): PaneView {
  if (!isCameraView(view)) return view
  if (pane === 0)
    throw new Error(
      'Pane 0 draws through the editor camera itself and cannot look through a level camera; use pane 1, 2 or 3',
    )
  const actor = useLevelStore.getState().level?.actors.find(one => one.id === view.nodeId)
  if (actor?.kind !== 'camera')
    throw new Error(`No camera actor with id ${view.nodeId} in the level`)
  return view
}

export const VIEWPORT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'viewport.setViewMode',
    title: 'actions.viewport.setViewMode',
    description:
      "Sets how the viewport draws its surfaces, as AI Desktop Studio's display modes: shaded (the scene's own materials and lights), wireframe (every triangle's edges, in each mesh's colour), both (surfaces with white edges over them), solid (plain grey clay), material (the materials with the scene's lights out), studio (the materials under a neutral studio light, the scene's lights and environment out), matcap (a lit-sphere picture: the relief, not the colour), density (green to red by triangles per square metre of each object), ghost (translucent surfaces). skeleton is not drawn yet. The engine's own debug views (lighting, shadows, clusters, lod…) are engine.debug { view }.",
    input: z.object({ mode: DisplayMode }),
    risk: 'read',
    run: ({ mode }) => {
      if (DISPLAY_GAPS[mode])
        throw new Error(`The ${mode} display mode is not drawn by the engine yet`)
      useEditorStore.setState({ displayMode: mode })
    },
  }),
  defineAction({
    name: 'viewport.screenshot',
    title: 'actions.viewport.screenshot',
    description:
      'Renders the scene viewport (without grid, handles or selection outline) and returns the picture. Use it to check what you built.',
    input: z.object({
      width: z.number().int().min(64).max(2048).default(1024),
      height: z.number().int().min(64).max(2048).default(576),
    }),
    risk: 'read',
    unavailable: noViewport,
    run: async ({ width, height }) => {
      const viewport = await requireViewport()
      const blob = await viewport.screenshot(width, height, 'image/jpeg')
      return {
        image: {
          data: bytesToBase64(new Uint8Array(await blob.arrayBuffer())),
          mimeType: 'image/jpeg',
        },
      }
    },
  }),
  defineAction({
    name: 'viewport.frame',
    title: 'actions.viewport.frame',
    description:
      'Points the editor camera at actors (ids), at the selection, or at the whole scene when nothing is given or selected.',
    input: z.object({ ids: z.array(z.string()).optional() }),
    risk: 'read',
    unavailable: noViewport,
    run: async ({ ids }) =>
      (await requireViewport()).frame(ids ?? useLevelStore.getState().selection),
  }),
  defineAction({
    name: 'viewport.setCamera',
    title: 'actions.viewport.setCamera',
    description: 'Places the editor camera at position, looking at target (metres).',
    input: z.object({ position: Vec3, target: Vec3 }),
    risk: 'read',
    unavailable: noViewport,
    run: async ({ position, target }) => (await requireViewport()).placeCamera(position, target),
  }),
  defineAction({
    name: 'viewport.getCamera',
    title: 'actions.viewport.getCamera',
    description:
      "Returns where the editor camera of the view in front stands and what it looks at, and how the scene's viewport is split: layout single or quad (viewport.setLayout), panes = what each of the four views shows, in reading order (top-left, top-right, bottom-left, bottom-right; viewport.setPaneView), and drawn = the layout on screen now in the view in front (single while a game is playing, and in a Level Sequence's tab, whose view is one).",
    input: z.object({}),
    risk: 'read',
    unavailable: noViewport,
    run: async () => ({ ...(await requireViewport()).cameraPose(), ...paneState() }),
  }),
  defineAction({
    name: 'viewport.setLayout',
    title: 'actions.viewport.setLayout',
    description:
      "Splits the level viewport into four views, as AI Desktop Studio's « Quatre vues » (layout quad), or gives it back one view (layout single). The four views are, in reading order, the editor camera (top-left, the one the other actions move), then top, front and left by default: orthographic side views aimed at what the editor camera looks at, sized to hold the whole level. Each pane can be changed with viewport.setPaneView. A click selects in the pane it lands in, the transform handles work in every pane, and a drag of the left button draws a selection rectangle in any pane. Kept for the visit, not saved in the level. A game is always played in one view. Refused while a Level Sequence's tab is the one edited: the four views split the scene's own canvas, and the sequence's view is drawn into a canvas of its own.",
    input: z.object({ layout: PaneLayout }),
    risk: 'read',
    run: ({ layout }) => {
      if (layout === 'quad' && reachesSequenceView())
        throw new Error(
          "The quad layout splits the scene's own canvas, and the view in front is a Level Sequence's, drawn into a canvas of its own: bring the scene's tab forward first (editor.showDocument)",
        )
      useEditorStore.setState({ quad: layout === 'quad' })
      return paneState()
    },
  }),
  defineAction({
    name: 'viewport.setPaneView',
    title: 'actions.viewport.setPaneView',
    description:
      'Chooses what one view of the quad layout shows. pane: 0 top-left (the editor camera), 1 top-right, 2 bottom-left, 3 bottom-right. view: free (a perspective view that orbits), or a side — front (from +Z), back, left (from −X), right, top, bottom — drawn orthographic, its rotation locked while pan and zoom stay; or { kind: "camera", nodeId } to look through a camera actor of the level (panes 1–3 only), where orbiting moves that camera itself, one undo step per gesture. Defaults: free, top, front, left. Can be set before viewport.setLayout { layout: quad }; returns the layout and the four views.',
    input: z.object({ pane: z.number().int().min(0).max(3), view: PaneViewInput }),
    risk: 'read',
    run: ({ pane, view }) => {
      const checked = checkedView(pane, view)
      useEditorStore.setState(state => ({
        panes: [0, 1, 2, 3].map(index =>
          index === pane ? checked : (state.panes[index] ?? 'free'),
        ),
      }))
      return paneState()
    },
  }),
  defineAction({
    name: 'viewport.setTool',
    title: 'actions.viewport.setTool',
    description:
      "Sets the transform handles: mode select (no handle) / translate / rotate / scale (a model's Animation and Sculpt modes refuse the handles their tool column hides), space world/local, grid on/off, and snapping. snapping is the master switch (off keeps which snaps were on; on with none on turns all four on); snaps turns the surface, translate, rotate and scale snaps on or off one by one (turning one on while the master is off makes it the only one) — surface lays what a move carries on the first surface below it (viewport.setSurfaceSnap sets how); snapSteps sets how coarse the three others are: metres, degrees, scale ratio.",
    input: z.object({
      mode: z.enum(['select', 'translate', 'rotate', 'scale']).optional(),
      space: z.enum(['world', 'local']).optional(),
      snapping: z.boolean().optional(),
      snaps: z
        .object({
          surface: z.boolean().optional(),
          translate: z.boolean().optional(),
          rotate: z.boolean().optional(),
          scale: z.boolean().optional(),
        })
        .optional(),
      snapSteps: z
        .object({
          translate: z.number().min(0.001).max(100).optional(),
          rotate: z.number().min(0.1).max(180).optional(),
          scale: z.number().min(0.001).max(1).optional(),
        })
        .optional(),
      grid: z.boolean().optional(),
    }),
    risk: 'read',
    run: ({ mode, space, snapping, snaps, snapSteps, grid }) => {
      const state = useEditorStore.getState()
      // A model's mode keeps the handles its column shows: no other is ever in hand. Select, no
      // handle, is where one it hides falls back to.
      const handle = mode !== undefined && mode !== 'select'
      if (handle && frontKind() === 'model' && !modelModeKeeps(state.mode, mode))
        throw new Error(
          `A model's ${state.mode} mode has no ${mode} handle: its Skeleton mode moves and turns bones`,
        )
      let snap: SnapState = snapping === undefined ? state : masterSnap(state, snapping)
      for (const kind of SNAP_KINDS) {
        const on = snaps?.[kind]
        if (on !== undefined) snap = kindSnap(snap, kind, on)
      }
      useEditorStore.setState({
        gizmoMode: mode ?? state.gizmoMode,
        gizmoSpace: space ?? state.gizmoSpace,
        snapping: snap.snapping,
        snaps: snap.snaps,
        snapSteps: { ...state.snapSteps, ...snapSteps },
        gridVisible: grid ?? state.gridVisible,
      })
    },
  }),
  defineAction({
    name: 'viewport.setHandleSize',
    title: 'actions.viewport.setHandleSize',
    description: `Sets how big the transform handles are drawn (Settings › 3D view › Handle size, as AI Desktop Studio's): the MOST room they take on screen, in AI Desktop Studio's units, from ${GIZMO_SIZE.min} (the default) to ${GIZMO_SIZE.max}. They never grow past the object they hold: on a small part they follow its size, and beyond that they keep this share of the view however far the camera stands; a light or a camera keeps this size. Kept in this browser for every project; returns the size now set.`,
    input: z.object({ size: z.number().min(GIZMO_SIZE.min).max(GIZMO_SIZE.max) }),
    risk: 'read',
    run: async ({ size }) => {
      await useSettings.getState().write({ three: { gizmoSize: size } })
      return { size: useSettings.getState().settings.three.gizmoSize }
    },
  }),
]
