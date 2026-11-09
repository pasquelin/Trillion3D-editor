import { create } from 'zustand'
import { withoutKey } from '@shared/collections'
import { defined } from '@shared/guards'
import { DEFAULT_BRUSH, type BrushSettings } from '@/engines/canvas/brush'
import type { LayerThumbnails } from '@/engines/canvas/canvasEngineSupport1'
import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import {
  allLayers,
  DEFAULT_SHAPE_SIDES,
  adjustmentsOf,
  holdsPixels,
  layerById,
  pickedInOrder,
  WHITE,
  type CanvasState,
  type Layer,
  type LayerAdjustment,
  type LayerStyle,
  type LayerStyleKind,
  type Rect,
  type TextLayer,
} from '@/engines/canvas/canvasState'
import { ENTRY_WORD, type EntryField } from '@/engines/canvas/commands'
import type { SelectionMode } from '@/engines/canvas/selectionOps'
import { DEFAULT_WAND } from '@/engines/canvas/wand'
import { DEFAULT_GRADIENT, type GradientKind } from '@/engines/canvas/gradient'
import { DEFAULT_MODIFY } from '@/engines/canvas/selectionRefine'
import { DEFAULT_STRENGTH } from '@/engines/canvas/retouch'
import {
  DEFAULT_VIEW,
  sameViewport,
  type CanvasView,
  type Viewport,
} from '@/engines/canvas/viewport'
import { sameSize, type Size } from '@/engines/core/geometry'
import type { PendingFilter } from '@/features/image/filterSettings'
import { DEFAULT_MODES, groupOf, type ImageToolId } from '@/features/image/imageTools'
import { samePicks } from '@/helpers/selection'
import { useCanvases } from './canvases'

const NO_HOST: Size = { width: 0, height: 0 }

/**
 * What the hand holds over a picture: the armed tool, the mode each group of the column shows, and
 * the brush — ADS keeps them in its document's React state; here in the store, so an agent arms
 * the same tool a click does (`image.setTool`).
 */
export type CanvasToolState = {
  armed: ImageToolId
  modes: Readonly<Record<string, string>>
  brush: BrushSettings
  /** How a new selection meets the one already drawn; a modifier at the press overrides it. */
  selectionMode: SelectionMode
  /** The corners of the next polygon, the points of the next star. */
  sides: number
  /** How far a colour may stray, channel by channel, from the one the magic wand clicks. */
  tolerance: number
  /** Whether the wand takes only what touches the click, or every such colour of the layer. */
  contiguous: boolean
  /** Whether the wand's edge is softened a pixel wide. */
  antiAlias: boolean
  /** Whether the wand and the quick selection read the picture as seen, not the active layer. */
  sampleAll: boolean
  /** Which gradient the gradient tool lays. */
  gradient: GradientKind
  /** Whether the gradient runs from the background colour to the foreground. */
  reverse: boolean
  /**
   * How far Image › Modify the selection reaches, in picture pixels: the feather's radius, the
   * distance of an expansion or a contraction, the smoothing's radius, the border's width.
   */
  modifyBy: number
  /** How hard the blur and sharpen brushes work, 0 to 1. */
  strength: number
  /**
   * The background colour, beside the brush's (the foreground): the pair at the foot of the tool
   * column swaps and resets them, as every image editor's does.
   */
  background: number
  /**
   * Whether the brush, the pencil, the eraser, the clone stamp, the healing brushes, the blur and
   * sharpen brushes, the bucket and the gradient paint the active layer's mask rather than its
   * pixels — in greys, as a mask holds. Read only while that layer has a mask.
   */
  paintsMask: boolean
}

/**
 * The pointer, not the brush: a picture opens on the tool that inspects rather than the one that
 * writes, so the first click on a freshly opened picture cannot leave a mark on it.
 */
export const DEFAULT_TOOL: CanvasToolState = {
  armed: 'move',
  modes: DEFAULT_MODES,
  brush: DEFAULT_BRUSH,
  selectionMode: 'replace',
  sides: DEFAULT_SHAPE_SIDES,
  ...DEFAULT_WAND,
  gradient: DEFAULT_GRADIENT.kind,
  reverse: DEFAULT_GRADIENT.reverse,
  modifyBy: DEFAULT_MODIFY,
  strength: DEFAULT_STRENGTH,
  background: WHITE,
  paintsMask: false,
}

/**
 * Everything held of one picture while its tab is open: how it is looked at (view, host), what is
 * carved out (selection, crop frame), what the hand holds (tool), the caption typed, and the small
 * pictures of its layers. One record per picture, so closing or moving it is one key.
 */
type PictureSession = {
  view?: CanvasView
  host?: Size
  /**
   * The region carved out. Here rather than in `CanvasState` for the same reason as the viewport:
   * a marquee is how one is looking at a picture, and ⌘Z must not give one back.
   */
  selection?: CanvasSelection
  tool?: CanvasToolState
  /**
   * The crop tool's frame, in picture pixels: what Apply crops to and Cancel takes off. Here, as
   * the marquee is, so it outlives the engine drawing it — a picture read again keeps its frame.
   */
  cropFrame?: Rect
  /**
   * The filter being set, its settings in Details and its result on the canvas until ✓ or ✕
   * (`filterSession.ts`). Here, as the crop frame is: its tab keeps it while another is in front.
   */
  filtering?: PendingFilter
  /** The caption being typed, its field laid over the canvas; absent, none. */
  typing?: string
  /** Each layer's small pictures, by layer id (`onThumbnails`). */
  thumbnails?: Readonly<Record<string, LayerThumbnails>>
  /**
   * The layers picked in the Layers panel, the active one last (`picksOf`). A way of choosing,
   * like the marquee: ⌘Z never gives one back.
   */
  layers?: readonly string[]
  /**
   * The row picked under the active layer in the Layers panel — one of its adjustments or of its
   * styles — which Details then shows (`pickedAdjustmentOf`, `pickedStyleOf`). Absent, the layer
   * itself is. Let go as soon as another layer is armed, however — even its own again by an undo —
   * or the part leaves it (`letGoOfStalePicks`).
   */
  part?: PartPick
  /**
   * The vector path the pen draws on and the path operations act on — the row chosen in
   * Photoshop's Paths panel. A way of choosing too, out of the history.
   */
  path?: string
  /** The slice the slice tool pulls and Details sets. */
  slice?: string
  /**
   * Of a float picture, the light the eyedropper took last: red, green, blue in linear light, past
   * 1 kept, and alpha (`pickAt`) — what its swatch, cut at white, cannot say.
   */
  light?: readonly number[]
}

/** A part of a layer its row in the Layers panel picks: an adjustment by its id, a style by kind. */
export type PartPick = { kind: 'adjustment'; id: string } | { kind: 'style'; id: LayerStyleKind }

/** Whether two picks name the same part; none and none are the same too. */
export const samePart = (one: PartPick | undefined, other: PartPick | null): boolean =>
  one && other ? one.kind === other.kind && one.id === other.id : (one ?? null) === other

type CanvasViewsState = {
  sessions: Record<string, PictureSession>
  setViewport: (path: string, viewport: Viewport) => void
  setHost: (path: string, size: Size) => void
  setSelection: (path: string, selection: CanvasSelection) => void
  /** Arms a tool, and shows it as its group's mode. */
  setTool: (path: string, armed: ImageToolId) => void
  setBrush: (path: string, brush: BrushSettings) => void
  /** What a call leaves out is kept: an option written `undefined` is not an option set. */
  setToolOptions: (
    path: string,
    options: Partial<
      Pick<
        CanvasToolState,
        | 'selectionMode'
        | 'sides'
        | 'tolerance'
        | 'contiguous'
        | 'antiAlias'
        | 'sampleAll'
        | 'gradient'
        | 'reverse'
        | 'modifyBy'
        | 'strength'
        | 'paintsMask'
      >
    >,
  ) => void
  /** The foreground (the brush's colour) or the background of the colour pair. */
  setColor: (path: string, which: 'foreground' | 'background', color: number) => void
  /** The light the eyedropper took on a float picture, or null on a picture of bytes. */
  setPickedLight: (path: string, light: readonly number[] | null) => void
  setView: (path: string, view: Partial<Omit<CanvasView, 'viewport'>>) => void
  /** The crop frame drawn, or null when none is. */
  setCropFrame: (path: string, frame: Rect | null) => void
  /** The filter being set, or null when none is. */
  setFiltering: (path: string, pending: PendingFilter | null) => void
  /** The caption typed into, or null when typing stops. */
  setTyping: (path: string, layerId: string | null) => void
  setThumbnails: (path: string, thumbnails: Readonly<Record<string, LayerThumbnails>>) => void
  /** The layers picked, the one to arm last. */
  setPickedLayers: (path: string, layerIds: readonly string[]) => void
  /** An adjustment or a style of the active layer picked, or none. */
  setPickedPart: (path: string, part: PartPick | null) => void
  /** The active entry of one of the picture's lists — its vector path, its slice —, or none. */
  setActive: (path: string, field: EntryField, id: string | null) => void
  /** The picture's tab closed: how it was looked at goes with it. */
  forget: (path: string) => void
  /** Its file moved: the view, the tool and the brush follow it. */
  move: (from: string, to: string) => void
}

/**
 * How each picture is being looked at — pan, zoom, rulers, guides — AI Desktop Studio's
 * `stores/canvasViews`, by path. Session state: it is not saved with the picture and ⌘Z never
 * touches it, which is why it is a store of its own rather than a corner of `CanvasState`.
 *
 * The host size is here too, because the zoom actions need it: zooming from ⌘= has to keep the
 * middle of the panel still, and an action has no view of the DOM.
 */
export const useCanvasViews = create<CanvasViewsState>()(set => {
  /** One picture's session rewritten — or the state as it was, when `change` hands it back. */
  const write = (path: string, change: (session: PictureSession) => PictureSession) =>
    set(state => {
      const session = state.sessions[path] ?? {}
      const next = change(session)
      return next === session ? state : { sessions: { ...state.sessions, [path]: next } }
    })
  const tool = (path: string, change: (held: CanvasToolState) => CanvasToolState) =>
    write(path, session => ({ ...session, tool: change(session.tool ?? DEFAULT_TOOL) }))

  return {
    sessions: {},

    // Both guard on the value first: a wheel notch with no delta, a pan frame with no motion and
    // a resize observer firing for an unchanged layout would otherwise wake every subscriber.
    setViewport: (path, viewport) =>
      write(path, session => {
        const view = session.view ?? DEFAULT_VIEW
        return sameViewport(view.viewport, viewport)
          ? session
          : { ...session, view: { ...view, viewport } }
      }),

    setHost: (path, size) =>
      write(path, session => {
        return sameSize(session.host ?? NO_HOST, size) ? session : { ...session, host: size }
      }),

    setSelection: (path, selection) => write(path, session => ({ ...session, selection })),

    setTool: (path, armed) =>
      tool(path, held => {
        const { group, mode } = groupOf(armed)
        const modes = mode ? { ...held.modes, [group]: mode } : held.modes
        return { ...held, armed, modes }
      }),

    setBrush: (path, brush) => tool(path, held => ({ ...held, brush })),

    setToolOptions: (path, options) => tool(path, held => ({ ...held, ...defined(options) })),

    setColor: (path, which, color) =>
      tool(path, held =>
        which === 'background'
          ? { ...held, background: color }
          : { ...held, brush: { ...held.brush, color } },
      ),

    setPickedLight: (path, light) =>
      write(path, session =>
        light === null ? withoutKey(session, 'light') : { ...session, light },
      ),

    setView: (path, view) =>
      write(path, session => ({
        ...session,
        view: { ...(session.view ?? DEFAULT_VIEW), ...defined(view) },
      })),

    setCropFrame: (path, frame) =>
      write(path, session =>
        (session.cropFrame ?? null) === frame
          ? session
          : frame === null
            ? withoutKey(session, 'cropFrame')
            : { ...session, cropFrame: frame },
      ),

    setFiltering: (path, pending) =>
      write(path, session =>
        (session.filtering ?? null) === pending
          ? session
          : pending === null
            ? withoutKey(session, 'filtering')
            : { ...session, filtering: pending },
      ),

    // Guarded like the viewport: the tab lets go of a caption whenever none is on screen.
    setTyping: (path, layerId) =>
      write(path, session =>
        (session.typing ?? null) === layerId
          ? session
          : layerId === null
            ? withoutKey(session, 'typing')
            : { ...session, typing: layerId },
      ),

    setThumbnails: (path, thumbnails) => write(path, session => ({ ...session, thumbnails })),

    setPickedLayers: (path, layerIds) =>
      write(path, session =>
        samePicks(session.layers ?? [], layerIds) ? session : { ...session, layers: layerIds },
      ),

    setPickedPart: (path, part) =>
      write(path, session =>
        samePart(session.part, part)
          ? session
          : part === null
            ? withoutKey(session, 'part')
            : { ...session, part },
      ),

    setActive: (path, field, id) => write(path, session => chosen(session, ENTRY_WORD[field], id)),

    forget: path => set(state => ({ sessions: withoutKey(state.sessions, path) })),

    move: (from, to) =>
      set(state => {
        const held = state.sessions[from]
        return held === undefined
          ? state
          : { sessions: { ...withoutKey(state.sessions, from), [to]: held } }
      }),
  }
})

/** A session with one of its choices set — taken away for null — or as it was when unchanged. */
function chosen(session: PictureSession, key: 'path' | 'slice', id: string | null): PictureSession {
  if ((session[key] ?? null) === id) return session
  return id === null ? withoutKey(session, key) : { ...session, [key]: id }
}

type Readable = Pick<CanvasViewsState, 'sessions'>

const NO_THUMBNAILS: Readonly<Record<string, LayerThumbnails>> = {}

/** Shared defaults, never a fresh object: a selector building one hands React a new snapshot. */
export function canvasViewOf(state: Readable, path: string): CanvasView {
  return state.sessions[path]?.view ?? DEFAULT_VIEW
}

/** The light the eyedropper took last on a float picture, or null. */
export function pickedLightOf(state: Readable, path: string): readonly number[] | null {
  return state.sessions[path]?.light ?? null
}

export function hostOf(state: Readable, path: string): Size {
  return state.sessions[path]?.host ?? NO_HOST
}

export function selectionOf(state: Readable, path: string): CanvasSelection {
  return state.sessions[path]?.selection ?? null
}

export function toolOf(state: Readable, path: string): CanvasToolState {
  return state.sessions[path]?.tool ?? DEFAULT_TOOL
}

export function cropFrameOf(state: Readable, path: string): Rect | null {
  return state.sessions[path]?.cropFrame ?? null
}

export function filteringOf(state: Readable, path: string): PendingFilter | null {
  return state.sessions[path]?.filtering ?? null
}

/**
 * The caption typed into in `path`: the one its session holds, while that layer still is a caption
 * of `stack` — deleted under its field (by an agent, by an undo), it is typed no more.
 */
export function typedCaptionOf(
  state: Readable,
  path: string,
  stack: Pick<CanvasState, 'layers'> | undefined,
): TextLayer | null {
  const held = state.sessions[path]?.typing
  const layer = held && stack ? layerById(stack, held) : null
  return layer?.kind === 'text' ? layer : null
}

/** Its id: what the engine steps aside for, and what a field ending its typing compares. */
export const typingOf = (
  state: Readable,
  path: string,
  stack: Pick<CanvasState, 'layers'> | undefined,
): string | null => typedCaptionOf(state, path, stack)?.id ?? null

export function thumbnailsOf(
  state: Readable,
  path: string,
): Readonly<Record<string, LayerThumbnails>> {
  return state.sessions[path]?.thumbnails ?? NO_THUMBNAILS
}

/**
 * The entry of a list — a vector path, a slice — chosen in `path`'s session, as it holds it: what
 * the engine is handed, as the pen has just started a path a moment before the stack holds it.
 */
export const chosenOf = (state: Readable, path: string, field: EntryField): string | null =>
  state.sessions[path]?.[ENTRY_WORD[field]] ?? null

/** The active entry of a list of `path`'s stack: the session's, while the stack still holds it. */
export function activeOf(
  state: Readable,
  path: string,
  field: EntryField,
  stack: Pick<CanvasState, EntryField> | undefined,
): string | null {
  const held = chosenOf(state, path, field)
  const list: readonly { id: string }[] = stack?.[field] ?? []
  return held !== null && list.some(one => one.id === held) ? held : null
}

type PickedStack = Pick<CanvasState, 'layers' | 'activeLayerId'>

/**
 * The layers picked in `path`'s stack, the active one last: those its session holds, while the
 * last of them still is the active layer — else the active one alone. A layer added or deleted
 * arms another, and a pick left behind would act on layers nobody sees chosen.
 */
export function picksOf(state: Readable, path: string, stack: PickedStack): readonly string[] {
  const held = state.sessions[path]?.layers
  const active = stack.activeLayerId
  if (active === null) return []
  if (!held || held.length < 2 || held.at(-1) !== active) return [active]
  const there = new Set(allLayers(stack.layers).map(layer => layer.id))
  return held.filter(id => there.has(id))
}

/**
 * The same layers bottom first, as they are drawn, one inside a group picked with it left to the
 * group (`pickedInOrder`): what a drag of the move tool carries.
 */
export const pickedInOrderOf = (state: Readable, path: string, stack: PickedStack): Layer[] =>
  pickedInOrder(stack, picksOf(state, path, stack))

/** An adjustment picked, with the layer that carries it. */
type PickedAdjustment = { layer: Layer; adjustment: LayerAdjustment }

/**
 * The adjustment picked in `path`'s Layers panel, with its layer: one of the active layer's, while
 * that layer still carries it. A pick its layer no longer backs was let go already
 * (`letGoOfStalePicks`): the layer or the adjustment coming back does not bring it back.
 */
export function pickedAdjustmentOf(
  state: Readable,
  path: string,
  stack: PickedStack,
): PickedAdjustment | null {
  const held = state.sessions[path]?.part
  if (held?.kind !== 'adjustment') return null
  const layer = layerById(stack, stack.activeLayerId)
  const adjustment = layer && adjustmentsOf(layer).find(one => one.id === held.id)
  return layer && adjustment ? { layer, adjustment } : null
}

/** A style picked, with its kind and the layer that wears it. */
type PickedStyle = { layer: Layer; kind: LayerStyleKind; style: LayerStyle }

/**
 * The style picked in `path`'s Layers panel, with its layer: one of the active layer's, while that
 * layer still wears it — as `pickedAdjustmentOf` reads an adjustment.
 */
export function pickedStyleOf(
  state: Readable,
  path: string,
  stack: PickedStack,
): PickedStyle | null {
  const held = state.sessions[path]?.part
  if (held?.kind !== 'style') return null
  const layer = layerById(stack, stack.activeLayerId)
  const style = layer && holdsPixels(layer) ? layer.styles?.[held.id] : undefined
  return layer && style ? { layer, kind: held.id, style } : null
}

/**
 * Lets go of the part picked in a picture as soon as the stack stops backing it, by whatever
 * route: another layer armed — a click, an agent, an undo of the layer added over it — or the
 * adjustment or style gone — deleted, or its adding undone. Read back from the stack alone, the
 * layer armed again or a redo would bring the old pick back with it: Details showing it, and
 * Delete taking it instead of the layer.
 */
function letGoOfStalePicks(): void {
  useCanvases.subscribe((now, before) => {
    const views = useCanvasViews.getState()
    for (const [path, entry] of Object.entries(now.entries)) {
      const was = before.entries[path]
      if (!was || was.state === entry.state || views.sessions[path]?.part === undefined) continue
      const armed = was.state.activeLayerId !== entry.state.activeLayerId
      const backed =
        pickedAdjustmentOf(views, path, entry.state) ?? pickedStyleOf(views, path, entry.state)
      if (armed || !backed) views.setPickedPart(path, null)
    }
  })
}

letGoOfStalePicks()
