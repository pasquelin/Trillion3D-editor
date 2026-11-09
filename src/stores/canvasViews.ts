import { create } from 'zustand'
import { withoutKey } from '@shared/collections'
import { defined } from '@shared/guards'
import { DEFAULT_BRUSH, type BrushSettings } from '@/engines/canvas/brush'
import type { LayerThumbnails } from '@/engines/canvas/canvasEngineSupport1'
import type { CanvasSelection } from '@/engines/canvas/canvasSelection'
import {
  allLayers,
  DEFAULT_SHAPE_SIDES,
  layerById,
  pickedInOrder,
  WHITE,
  type CanvasState,
  type Layer,
  type Rect,
  type TextLayer,
} from '@/engines/canvas/canvasState'
import type { SelectionMode } from '@/engines/canvas/selectionOps'
import { DEFAULT_WAND } from '@/engines/canvas/wand'
import { DEFAULT_STRENGTH } from '@/engines/canvas/retouch'
import {
  DEFAULT_VIEW,
  sameViewport,
  type CanvasView,
  type Viewport,
} from '@/engines/canvas/viewport'
import { sameSize, type Size } from '@/engines/core/geometry'
import { DEFAULT_MODES, groupOf, type ImageToolId } from '@/features/image/imageTools'
import { samePicks } from '@/helpers/selection'

const NO_HOST: Size = { width: 0, height: 0 }

/**
 * What the hand holds over a picture: the armed tool, the mode each group of the column shows, and
 * the brush — ADS keeps them in its document's React state; here in the store, so an agent arms
 * the same tool a click does (`image.setTool`).
 */
type CanvasToolState = {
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
  /** How hard the blur and sharpen brushes work, 0 to 1. */
  strength: number
  /**
   * The background colour, beside the brush's (the foreground): the pair at the foot of the tool
   * column swaps and resets them, as every image editor's does.
   */
  background: number
  /**
   * Whether the brush, the pencil, the eraser, the clone stamp, the blur and sharpen brushes, the
   * bucket and the gradient paint the active layer's mask rather than its pixels — in greys, as a
   * mask holds. Read only while that layer has a mask.
   */
  paintsMask: boolean
}

/**
 * The pointer, not the brush: a picture opens on the tool that inspects rather than the one that
 * writes, so the first click on a freshly opened picture cannot leave a mark on it.
 */
const DEFAULT_TOOL: CanvasToolState = {
  armed: 'move',
  modes: DEFAULT_MODES,
  brush: DEFAULT_BRUSH,
  selectionMode: 'replace',
  sides: DEFAULT_SHAPE_SIDES,
  ...DEFAULT_WAND,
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
   * The vector path the pen draws on and the path operations act on — the row chosen in
   * Photoshop's Paths panel. A way of choosing too, out of the history.
   */
  path?: string
  /** The slice the slice tool pulls and Details sets. */
  slice?: string
}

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
        'selectionMode' | 'sides' | 'tolerance' | 'contiguous' | 'strength' | 'paintsMask'
      >
    >,
  ) => void
  /** The foreground (the brush's colour) or the background of the colour pair. */
  setColor: (path: string, which: 'foreground' | 'background', color: number) => void
  setView: (path: string, view: Partial<Omit<CanvasView, 'viewport'>>) => void
  /** The crop frame drawn, or null when none is. */
  setCropFrame: (path: string, frame: Rect | null) => void
  /** The caption typed into, or null when typing stops. */
  setTyping: (path: string, layerId: string | null) => void
  setThumbnails: (path: string, thumbnails: Readonly<Record<string, LayerThumbnails>>) => void
  /** The layers picked, the one to arm last. */
  setPickedLayers: (path: string, layerIds: readonly string[]) => void
  /** The active vector path, or null for none. */
  setActivePath: (path: string, pathId: string | null) => void
  /** The active slice, or null for none. */
  setActiveSlice: (path: string, sliceId: string | null) => void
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

    setActivePath: (path, pathId) => write(path, session => chosen(session, 'path', pathId)),

    setActiveSlice: (path, sliceId) => write(path, session => chosen(session, 'slice', sliceId)),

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
 * The vector path chosen in `path`'s session, as it holds it — what the engine is handed: one the
 * pen has just started is chosen a moment before the stack holds it.
 */
export const chosenPathOf = (state: Readable, path: string): string | null =>
  state.sessions[path]?.path ?? null

/** The slice chosen in `path`'s session, as it holds it — as `chosenPathOf`. */
export const chosenSliceOf = (state: Readable, path: string): string | null =>
  state.sessions[path]?.slice ?? null

/** The active vector path of `path`'s stack: the session's, while the stack still holds it. */
export function activePathOf(
  state: Readable,
  path: string,
  stack: Pick<CanvasState, 'paths'> | undefined,
): string | null {
  const held = chosenPathOf(state, path)
  return held !== null && stack?.paths.some(one => one.id === held) ? held : null
}

/** The active slice of `path`'s stack: the session's, while the stack still holds it. */
export function activeSliceOf(
  state: Readable,
  path: string,
  stack: Pick<CanvasState, 'slices'> | undefined,
): string | null {
  const held = chosenSliceOf(state, path)
  return held !== null && stack?.slices.some(one => one.id === held) ? held : null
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
