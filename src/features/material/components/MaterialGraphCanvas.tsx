import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { signatureOf } from '@shared/domain/shortcut'
import { isRecord } from '@shared/guards'
import { ContextMenu } from '@/components/ContextMenu'
import { PANE_TOOLBAR } from '@/components/styles'
import { Toolbar } from '@/components/Toolbar/Toolbar'
import { act, runAction, type ActionSource } from '@/core/actions/registry'
import { wasClick, type ScreenBox } from '@/engine/marqueeSelection'
import { mountedAssetPicker } from '@/features/shell/assetPicker'
import { documentId } from '@/features/shell/documents'
import { useFrontVerbs, type FrontVerbs } from '@/features/shell/frontVerbs'
import { ViewportMarquee } from '@/features/viewport/ViewportMarquee'
import { cn } from '@/helpers/cn'
import { IS_MAC } from '@/helpers/platform'
import { HINT_LEFT, HINT_TOP } from '@/helpers/tooltip'
import { toDocument, WHEEL_PER_DOUBLING, zoomCanvasAt } from '@/engines/canvas/viewport'
import { useLatest } from '@/hooks/useLatest'
import {
  FUNCTION_CALL,
  type GraphPin,
  type MaterialDomain,
  type MaterialProperties,
} from '@/model/materialAsset'
import type { GraphedMaterial } from '@/model/materialDrawn'
import type { MaterialDesc } from '@/model/level'
import { RESULT_NODE, type WireEnd } from '@/model/materialGraphEdits'
import { paletteKinds, specOf, type MaterialNodeTable } from '@/model/materialNodeTable'
import type { GraphFault } from '@/model/materialInspection'
import { basename } from '@/vfs/types'
import { outputWait, type OutputWait } from '../outputWait'
import { ALIGN_LEAST, alignOfKey, type AlignHow } from '../materialGraphAlign'
import {
  COMMENT_TITLE,
  graphBounds,
  HEADER,
  inside,
  nodeBox,
  pinPoint,
  previewed,
  resultBox,
  REROUTE_WIDTH,
  ROW,
  wirePath,
  type Frame,
  type NodeBox,
} from '../materialGraphLayout'
import { CALLABLE, useMaterialFiles } from '../useMaterialTypes'
import {
  frameBetween,
  marqueeBodies,
  marqueeModeOf,
  marqueePick,
  type MarqueeMode,
} from '../materialGraphMarquee'
import { useGraphClipboard } from '../materialClipboard'
import { faultNode } from '../materialReadout'
import { graphViewOf, patchGraphView, useMaterialViews } from '../materialView'
import { MaterialAlignMenu } from './MaterialAlignMenu'
import { MaterialCommentBox } from './MaterialCommentBox'
import {
  cutMark,
  cutUnder,
  InputPin,
  MaterialGraphNode,
  NODE_HEAD,
  NodeFrame,
  valueText,
  wireInk,
} from './MaterialGraphNode'
import { MaterialPalette, PALETTE_MIME } from './MaterialPalette'
import { graphTools } from './materialTools'

/** A node no wire leaves from, or none goes into. */
const NO_RANKS: ReadonlySet<number> = new Set()
const NO_INPUTS: ReadonlyMap<string, string> = new Map()

/** The input a dragged wire is over: a node's, or one of the material's own. */
type WireAim = { node: string; input: string } | { output: string }

/** The input dot under the pointer, never one of the node the wire leaves. */
function pinUnder(clientX: number, clientY: number, from: GraphPin): WireAim | null {
  const under = document.elementFromPoint(clientX, clientY)
  const pin = under instanceof HTMLElement ? under.closest<HTMLElement>('[data-pin-input]') : null
  const { pinInput: input, pinNode: node, pinOutput: output } = pin?.dataset ?? {}
  if (input && node) return node === from.node ? null : { node, input }
  return output ? { output } : null
}

/**
 * `data-cutting` on the graph while ⌥/Alt is held — let go, or the window left, it is not: the
 * scissors stand over what a click would cut (`editor.css`), so the cut is seen before it is made.
 * Written on the element, never as state: that key is also the level's orbit, and every graph open,
 * tabs behind included, would draw again at each press.
 */
function useCutCursor(surface: { readonly current: HTMLElement | null }) {
  useEffect(() => {
    const read = (event: KeyboardEvent) => {
      surface.current?.toggleAttribute('data-cutting', event.altKey)
    }
    const release = () => surface.current?.removeAttribute('data-cutting')
    window.addEventListener('keydown', read)
    window.addEventListener('keyup', read)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', read)
      window.removeEventListener('keyup', read)
      window.removeEventListener('blur', release)
    }
  }, [surface])
}

/**
 * Whether Space is held while the graph has the keys, for Space+drag to pan: a ref, since only a
 * press reads it. Let go, or the window left, it is not.
 */
function useSpaceHeld(surface: { readonly current: HTMLElement | null }) {
  const held = useRef(false)
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key === ' ' && event.target === surface.current) held.current = true
    }
    const lift = (event: KeyboardEvent) => {
      if (event.key === ' ') held.current = false
    }
    const release = () => {
      held.current = false
    }
    window.addEventListener('keydown', press)
    window.addEventListener('keyup', lift)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', press)
      window.removeEventListener('keyup', lift)
      window.removeEventListener('blur', release)
    }
  }, [surface])
  return held
}

/**
 * Whether a press or a key came from the canvas's own page, not from a menu it opened: React
 * bubbles a portal's events through the tree, so the palette's and the node menu's reach here.
 */
const fromCanvas = (event: { target: EventTarget | null; currentTarget: Element }): boolean =>
  event.target instanceof Node && event.currentTarget.contains(event.target)

const sameAim = (one: WireAim | null, other: WireAim | null): boolean =>
  JSON.stringify(one) === JSON.stringify(other)

/** A function's graph has no material node to wire into. */
const NO_OUTPUTS: readonly string[] = []

/** The room the graph's tool column takes over the canvas's left edge, its inset included. */
const TOOL_COLUMN = 48

/** One step of the zoom the corner's readout counts, and the bounds the zoom is held in. */
const ZOOM_STEP = 1.1
const ZOOM_MIN = 0.25
const ZOOM_MAX = 2

type Point = { x: number; y: number }

type Drag =
  /**
   * The right or middle button, or Space with the left: the view follows once the pointer has
   * travelled past a click's slop. A right press that never did is a click: the menu of `node`,
   * the node it was over, or the palette over the ground.
   */
  | {
      kind: 'pan'
      x: number
      y: number
      from: Point
      button: number
      node: string | null
      moved: boolean
    }
  | { kind: 'move'; ids: readonly string[]; x: number; y: number; moved: boolean }
  | { kind: 'wire'; from: GraphPin }
  | { kind: 'resize'; id: string; x: number; y: number }
  /** The left button on the ground: `from`, `to` in graph pixels, `start`, `end` in window ones. */
  | { kind: 'marquee'; from: Point; to: Point; start: Point; end: Point; mode: MarqueeMode }

/** Where a new comment box stands around the picked nodes: this far beyond them, its title above. */
const COMMENT_MARGIN = 24

type MaterialGraphCanvasProps = {
  path: string
  file: GraphedMaterial
  table: MaterialNodeTable
  faults: readonly GraphFault[]
  /** A material function's own graph: no material node, its outputs are its output nodes. */
  inFunction?: boolean
  /** Each node's preview picture while the canvas shows previews (`useNodePreviews`). */
  previews?: ReadonlyMap<string, string | null>
}

/**
 * The material graph: the nodes the engine compiles, wired into the material's own node.
 * Drag a header to move (with the picked nodes), drag from an output dot onto an input to wire
 * (onto empty space to place a node wired to it), ⌥/Alt+click a linked pin or a wire to cut. Drag the
 * ground for a marquee that selects every node it touches (Shift adds, ⌘/Ctrl takes away); a click
 * there clears the selection. Right-drag, middle-drag or Space+drag pans; a right-click that stays
 * put opens the palette over the ground, a node's menu (« Alignment ») over a node; a double-click
 * on the ground opens the palette too. Two fingers or a plain wheel pan, a pinch or ⌘/Ctrl + wheel
 * zooms about the pointer, Delete removes the picked nodes, ⇧W ⇧S ⇧A ⇧D line their edges up and Q
 * straightens their wires (`material.alignNodes`). Every change is the action an agent calls;
 * Details shows the node picked.
 * Its bar (`graphTools`) stands over its left edge. A pointer move draws again only what it moves:
 * every node keeps its props, and so its render, unless it is the one dragged.
 */
export const MaterialGraphCanvas = memo(function MaterialGraphCanvas({
  path,
  file,
  table,
  faults,
  inFunction = false,
  previews,
}: MaterialGraphCanvasProps) {
  const { t } = useTranslation()
  const surface = useRef<HTMLDivElement>(null)
  const view = useMaterialViews(state => graphViewOf(state, path))
  const [drag, setDrag] = useState<Drag | null>(null)
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 })
  const [pointer, setPointer] = useState<Point | null>(null)
  useCutCursor(surface)
  /** The input a dragged wire would join if let go now: its end snaps there. */
  const [aim, setAim] = useState<WireAim | null>(null)
  /** The node menu: `at` in window pixels (it is drawn over the page), `place` in graph pixels. */
  const [palette, setPalette] = useState<{ at: Point; place: Point; from?: GraphPin } | null>(null)
  const closePalette = useCallback(() => setPalette(null), [])
  /** The last place the pointer was over the canvas, in graph pixels: where ⌘V lays a clip. */
  const hover = useRef<Point | null>(null)
  /** A node's menu, in window pixels: it is drawn over the page. */
  const [nodeMenu, setNodeMenu] = useState<Point | null>(null)
  const closeNodeMenu = useCallback(() => setNodeMenu(null), [])
  /** A button is down on the canvas: a right one's menu waits for its release, not `contextmenu`. */
  const pressing = useRef(false)
  const spaceHeld = useSpaceHeld(surface)
  // What a new call may call, for the picker window: a function, never the file itself.
  const { files: functions } = useMaterialFiles(CALLABLE, { without: path })

  const { graph } = file
  const outputs = inFunction ? NO_OUTPUTS : (table.domains[file.domain] ?? NO_OUTPUTS)

  /** Where each node stands as the file says. */
  const placed = useMemo(
    () =>
      new Map<string, NodeBox>(
        graph.nodes.map(node => [node.id, nodeBox(table, node, view.previews)]),
      ),
    [graph.nodes, table, view.previews],
  )
  const moving = drag?.kind === 'move' ? drag.ids : null
  /** The nodes dragged, shifted by the pointer; every other one keeps its box as it was. */
  const boxes = useMemo(() => {
    if (!moving) return placed
    const shifted = new Map(placed)
    for (const id of moving) {
      const box = placed.get(id)
      if (box) shifted.set(id, { ...box, x: box.x + offset.x, y: box.y + offset.y })
    }
    return shifted
  }, [moving, offset, placed])
  const frames = useMemo(
    () =>
      (graph.comments ?? []).map(comment => {
        const moving = drag?.kind === 'move' && drag.ids.includes(comment.id)
        const sizing = drag?.kind === 'resize' && drag.id === comment.id
        return {
          comment,
          x: comment.x + (moving ? offset.x : 0),
          y: comment.y + (moving ? offset.y : 0),
          width: Math.max(80, comment.width + (sizing ? offset.x : 0)),
          height: Math.max(60, comment.height + (sizing ? offset.y : 0)),
        }
      }),
    [drag, graph.comments, offset],
  )
  const resultAt = useMemo(() => resultBox(graph, outputs), [graph, outputs])
  const result = useMemo(
    () =>
      moving?.includes(RESULT_NODE)
        ? { ...resultAt, x: resultAt.x + offset.x, y: resultAt.y + offset.y }
        : resultAt,
    [moving, offset, resultAt],
  )

  /** What a marquee can take: the nodes, the material's own among them, and the comments. */
  const bodies = useMemo(() => {
    const own: [string, Frame][] = inFunction ? [] : [[RESULT_NODE, result]]
    return marqueeBodies(
      [...boxes, ...own],
      frames.map(frame => ({ id: frame.comment.id, frame })),
    )
  }, [boxes, frames, inFunction, result])
  /** The marquee once it has travelled past a click: before, a click never flashes one. */
  const marquee = drag?.kind === 'marquee' && !wasClick(drag.start, drag.end) ? drag : null
  /** What letting go now would leave selected, shown on the nodes while the marquee is drawn. */
  const picking = useMemo(
    () =>
      marquee
        ? marqueePick(frameBetween(marquee.from, marquee.to), bodies, view.selected, marquee.mode)
        : null,
    [bodies, marquee, view.selected],
  )
  const selected = useMemo(() => new Set(picking ?? view.selected), [picking, view.selected])
  /** The picked nodes alignment moves: the material's own among them, never a comment. */
  const alignable = view.selected.filter(id => (id === RESULT_NODE ? !inFunction : placed.has(id)))
  /** The marquee on the surface, in its own pixels, as the level viewport's is drawn. */
  const marqueeBox: ScreenBox | null = marquee
    ? (() => {
        const rect = frameBetween(marquee.from, marquee.to)
        const minX = rect.x * view.zoom + view.x
        const minY = rect.y * view.zoom + view.y
        return {
          minX,
          minY,
          maxX: minX + rect.width * view.zoom,
          maxY: minY + rect.height * view.zoom,
        }
      })()
    : null

  const { faultOf, outputFaults } = useMemo(() => {
    const onNodes = new Map<string, string>()
    const onOutputs = new Map<string, string>()
    for (const fault of faults) {
      const node = faultNode(fault)
      if (node && !onNodes.has(node)) onNodes.set(node, fault.message)
      if (fault.output && !onOutputs.has(fault.output)) onOutputs.set(fault.output, fault.message)
    }
    return { faultOf: onNodes, outputFaults: onOutputs }
  }, [faults])

  /** A pointer's place on the canvas, in the graph's own pixels. */
  const toGraph = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = surface.current?.getBoundingClientRect()
      const left = rect?.left ?? 0
      const top = rect?.top ?? 0
      return { x: (clientX - left - view.x) / view.zoom, y: (clientY - top - view.y) / view.zoom }
    },
    [view],
  )

  const select = (ids: readonly string[]) => patchGraphView(path, { selected: ids })

  /**
   * Heard before the nodes: the right and middle buttons, and Space with the left, pan from
   * anywhere on the canvas — over a node as over the ground — so no node takes the press.
   */
  const onPanDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!fromCanvas(event)) return
    pressing.current = true
    const panning =
      event.button === 1 || event.button === 2 || (event.button === 0 && spaceHeld.current)
    if (!panning) return
    event.stopPropagation()
    surface.current?.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
    const over =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-node]') : null
    setDrag({
      kind: 'pan',
      x: event.clientX,
      y: event.clientY,
      from: { x: view.x, y: view.y },
      button: event.button,
      node: over?.dataset.node ?? null,
      moved: false,
    })
  }

  /**
   * The left button on the ground draws a marquee, and on a wire too — a dense graph is mostly
   * wires, each a wide unseen band — except with ⌥/Alt, which leaves that wire to its cut.
   */
  const onGroundDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!fromCanvas(event)) return
    surface.current?.focus()
    const onWire = event.target instanceof SVGElement && !event.altKey
    if (event.button !== 0 || (event.target !== event.currentTarget && !onWire)) return
    const at = toGraph(event.clientX, event.clientY)
    const start = { x: event.clientX, y: event.clientY }
    setDrag({ kind: 'marquee', from: at, to: at, start, end: start, mode: marqueeModeOf(event) })
  }

  /** A right-click that stayed put: a node's menu over a node (picking it first), else the palette. */
  const openMenuAt = (clientX: number, clientY: number, node: string | null) => {
    if (node === null) return openPalette(clientX, clientY)
    if (!selected.has(node)) select([node])
    setNodeMenu({ x: clientX, y: clientY })
  }

  const align = (how: AlignHow) =>
    act('material.alignNodes', { path, ids: view.selected, how }, 'ui')

  const onHeaderDown = (event: PointerEvent, id: string) => {
    if (event.button !== 0) return
    event.stopPropagation()
    surface.current?.focus()
    const additive = event.shiftKey || event.metaKey || event.ctrlKey
    const picked = selected.has(id) ? view.selected : additive ? [...view.selected, id] : [id]
    if (!selected.has(id) || !additive) select(picked)
    // A comment box carries the nodes it frames.
    const carried = frames
      .filter(frame => picked.includes(frame.comment.id))
      .flatMap(frame =>
        [...boxes].filter(([, box]) => inside(box, frame)).map(([nodeId]) => nodeId),
      )
    surface.current?.setPointerCapture(event.pointerId)
    setOffset({ x: 0, y: 0 })
    setDrag({
      kind: 'move',
      ids: [...new Set([...picked, ...carried])],
      x: event.clientX,
      y: event.clientY,
      moved: false,
    })
  }

  const onResizeDown = (event: PointerEvent, id: string) => {
    if (event.button !== 0) return
    event.stopPropagation()
    surface.current?.setPointerCapture(event.pointerId)
    setOffset({ x: 0, y: 0 })
    setDrag({ kind: 'resize', id, x: event.clientX, y: event.clientY })
  }

  const onOutputDown = (event: PointerEvent, node: string, output: number) => {
    if (event.button !== 0) return
    event.stopPropagation()
    // ⌥/Alt draws no wire: the press is a click to come, which cuts the wires leaving here.
    if (event.altKey) return
    surface.current?.setPointerCapture(event.pointerId)
    setPointer(toGraph(event.clientX, event.clientY))
    setDrag({ kind: 'wire', from: { node, output } })
  }

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    hover.current = toGraph(event.clientX, event.clientY)
    if (!drag) return
    if (drag.kind === 'pan') {
      // Still within a click's slop, the view stays: a right-click that shook is still a click.
      const at = { x: event.clientX, y: event.clientY }
      if (!drag.moved && wasClick({ x: drag.x, y: drag.y }, at)) return
      if (!drag.moved) setDrag({ ...drag, moved: true })
      patchGraphView(path, { x: drag.from.x + at.x - drag.x, y: drag.from.y + at.y - drag.y })
    } else if (drag.kind === 'marquee') {
      // `buttons` cannot lie: a release swallowed elsewhere would leave the rectangle hanging.
      if ((event.buttons & 1) === 0) return setDrag(null)
      const end = { x: event.clientX, y: event.clientY }
      // Captured once it travels, not at the press: a click stays the wire's, for its ⌥/Alt+click
      // and its double-click, which a capture would send to the canvas instead.
      if (wasClick(drag.start, drag.end) && !wasClick(drag.start, end))
        event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({
        ...drag,
        to: toGraph(event.clientX, event.clientY),
        end,
        mode: marqueeModeOf(event),
      })
    } else if (drag.kind === 'move' || drag.kind === 'resize') {
      setOffset({
        x: (event.clientX - drag.x) / view.zoom,
        y: (event.clientY - drag.y) / view.zoom,
      })
      if (drag.kind === 'move' && !drag.moved) setDrag({ ...drag, moved: true })
    } else {
      setPointer(toGraph(event.clientX, event.clientY))
      const next = pinUnder(event.clientX, event.clientY, drag.from)
      setAim(was => (sameAim(was, next) ? was : next))
    }
  }

  /** Where a wire was let go: an input's dot, an output of the material, or the ground. */
  const dropWire = (from: GraphPin, clientX: number, clientY: number) => {
    const target = pinUnder(clientX, clientY, from)
    if (target) act('material.connect', { path, from, to: target }, 'ui')
    else
      setPalette({
        at: { x: clientX, y: clientY },
        place: toGraph(clientX, clientY),
        from,
      })
  }

  const onUp = (event: PointerEvent<HTMLDivElement>) => {
    const ended = drag
    pressing.current = false
    setDrag(null)
    setPointer(null)
    setAim(null)
    if (!ended) return
    if (ended.kind === 'pan' && ended.button === 2 && !ended.moved)
      openMenuAt(event.clientX, event.clientY, ended.node)
    if (ended.kind === 'marquee') {
      const mode = marqueeModeOf(event)
      // A click on the ground clears the selection; with a key held it keeps it.
      if (wasClick(ended.start, { x: event.clientX, y: event.clientY })) {
        if (mode === 'replace') select([])
      } else {
        const rect = frameBetween(ended.from, toGraph(event.clientX, event.clientY))
        select(marqueePick(rect, bodies, view.selected, mode))
      }
    }
    if (ended.kind === 'move' && ended.moved) {
      const moves: Record<string, Point> = {}
      for (const id of ended.ids) {
        const box =
          id === RESULT_NODE
            ? result
            : (boxes.get(id) ?? frames.find(frame => frame.comment.id === id))
        if (box) moves[id] = { x: box.x, y: box.y }
      }
      setOffset({ x: 0, y: 0 })
      act('material.moveNodes', { path, moves }, 'ui')
    }
    if (ended.kind === 'resize') {
      const frame = frames.find(one => one.comment.id === ended.id)
      setOffset({ x: 0, y: 0 })
      if (frame)
        act(
          'material.setComment',
          { path, id: ended.id, width: frame.width, height: frame.height },
          'ui',
        )
    }
    if (ended.kind === 'wire') dropWire(ended.from, event.clientX, event.clientY)
  }

  // Not React's `onWheel`, which is passive: two fingers pan here, and a sideways swipe must not
  // send the page back. A pinch arrives as Ctrl + wheel, and zooms about the pointer.
  useEffect(() => {
    const node = surface.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const frame = node.getBoundingClientRect()
      const at = { x: event.clientX - frame.left, y: event.clientY - frame.top }
      // The store's view, not the render's: wheel events come faster than the canvas redraws.
      const now = graphViewOf(useMaterialViews.getState(), path)
      const held = { x: now.x, y: now.y, scale: now.zoom }
      const factor = Math.exp(-event.deltaY / WHEEL_PER_DOUBLING)
      const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, now.zoom * factor))
      const next =
        event.ctrlKey || event.metaKey
          ? zoomCanvasAt(held, zoom, at)
          : { ...held, x: now.x - event.deltaX, y: now.y - event.deltaY }
      patchGraphView(path, { x: next.x, y: next.y, zoom: next.scale })
      // The ground moved under a pointer that did not: ⌘V lays a clip where it now points.
      hover.current = toDocument(next, at)
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [path])

  const openPalette = (clientX: number, clientY: number) =>
    setPalette({ at: { x: clientX, y: clientY }, place: toGraph(clientX, clientY) })

  /** The function a new call calls, picked as any material file is; `null` when let go. */
  const pickFunction = async (): Promise<string | null> => {
    const picker = mountedAssetPicker()
    return picker
      ? picker({ accepts: ['material'], label: t('material.pickFunction'), paths: functions })
      : null
  }

  /** A node of `kind` at `at` (graph pixels), its title under the pointer; wired from `from`. */
  const addAt = async (kind: string, at: Point, from?: GraphPin) => {
    const called = kind === FUNCTION_CALL ? await pickFunction() : undefined
    if (called === null) return
    const added = await runAction(
      'material.addNode',
      { path, kind, x: at.x, y: at.y - HEADER / 2, ...(called ? { function: called } : {}) },
      'ui',
    )
    if (!added.ok || !from) return
    const id = isRecord(added.data) ? added.data.id : null
    const first = specOf(table, kind)?.inputs[0]
    if (typeof id === 'string' && first)
      act('material.connect', { path, from, to: { node: id, input: first } }, 'ui')
  }

  const place = async (kind: string) => {
    if (!palette) return
    setPalette(null)
    await addAt(kind, palette.place, palette.from)
  }

  /** The middle of what the canvas shows, in graph pixels: where a Palette double-click lands. */
  const middle = (): Point => {
    const rect = surface.current?.getBoundingClientRect()
    return toGraph(
      (rect?.left ?? 0) + (rect?.width ?? 0) / 2,
      (rect?.top ?? 0) + (rect?.height ?? 0) / 2,
    )
  }

  /** A comment box around the picked nodes, or under the pointer when none is picked. */
  const comment = () => {
    const picked = view.selected.flatMap(id => boxes.get(id) ?? [])
    const at = hover.current ?? { x: 0, y: 0 }
    const box =
      picked.length > 0
        ? (() => {
            const bounds = graphBounds(picked)
            return {
              x: bounds.left - COMMENT_MARGIN,
              y: bounds.top - COMMENT_MARGIN - COMMENT_TITLE,
              width: bounds.right - bounds.left + COMMENT_MARGIN * 2,
              height: bounds.bottom - bounds.top + COMMENT_MARGIN * 2 + COMMENT_TITLE,
            }
          })()
        : { x: at.x, y: at.y, width: 400, height: 240 }
    act('material.addComment', { path, text: t('material.commentText'), ...box }, 'ui')
  }

  /** The picked nodes and comments: the material's own node is neither copied nor removed. */
  const picked = () => view.selected.filter(id => id !== RESULT_NODE)

  /** ⌘C: the picked nodes and comments, kept for ⌘V. */
  const copy = () => {
    const ids = picked()
    if (ids.length) act('material.copyNodes', { path, ids }, 'menu')
  }

  /** Delete: the picked nodes and comments go. */
  const remove = (source: ActionSource) => {
    const ids = picked()
    select([])
    if (ids.length) act('material.removeNodes', { path, ids }, source)
  }

  /** ⌘V: what is copied laid under the pointer, and picked. */
  const paste = () => {
    const { clip } = useGraphClipboard.getState()
    const placed = clip ? [...clip.nodes, ...clip.comments] : []
    if (placed.length === 0) return
    const left = Math.min(...placed.map(one => one.x))
    const top = Math.min(...placed.map(one => one.y))
    const at = hover.current ?? { x: left + 40, y: top + 40 }
    act('material.pasteNodes', { path, dx: at.x - left, dy: at.y - top }, 'menu')
  }

  /** ⌘D: a copy of the picked nodes and comments beside them, and picked; what is copied stays. */
  const duplicate = () => {
    const ids = picked()
    if (ids.length) act('material.duplicateNodes', { path, ids }, 'menu')
  }

  /** The channel a wire leaving `pin` carries, as the file places it: a drag moves no ink. */
  const channelOf = useCallback(
    (pin: GraphPin): string => placed.get(pin.node)?.channels[pin.output] ?? '',
    [placed],
  )
  const wires = useMemo(() => {
    const drawn: {
      key: string
      d: string
      to: WireEnd
      cut: ReturnType<typeof cutMark>
      ink: string
    }[] = []
    const fromPoint = (pin: GraphPin) => {
      const box = boxes.get(pin.node)
      return box ? pinPoint(box, 'output', pin.output) : null
    }
    for (const node of graph.nodes) {
      const box = boxes.get(node.id)
      if (!box) continue
      for (const [input, pin] of Object.entries(node.inputs)) {
        const start = fromPoint(pin)
        const rank = box.inputs.indexOf(input)
        if (!start || rank < 0) continue
        const end = pinPoint(box, 'input', rank)
        const to = { node: node.id, input }
        drawn.push({
          key: `${node.id}.${input}`,
          d: wirePath(start.x, start.y, end.x, end.y),
          to,
          cut: cutMark({ to }),
          ink: wireInk(channelOf(pin)),
        })
      }
    }
    for (const [output, pin] of Object.entries(graph.outputs)) {
      const start = fromPoint(pin)
      const rank = outputs.indexOf(output)
      if (!start || rank < 0) continue
      const end = pinPoint(result, 'input', rank)
      drawn.push({
        key: `@${output}`,
        d: wirePath(start.x, start.y, end.x, end.y),
        to: { output },
        cut: cutMark({ to: { output } }),
        ink: wireInk(channelOf(pin)),
      })
    }
    return drawn
  }, [boxes, channelOf, graph.nodes, graph.outputs, outputs, result])

  /**
   * The wire being drawn: from its output's dot, in that channel's ink, to the input it is over —
   * snapped onto that dot — or to the pointer, where a small dot carries its end.
   */
  const pending =
    drag?.kind === 'wire' && pointer
      ? (() => {
          const box = boxes.get(drag.from.node)
          if (!box) return null
          const start = pinPoint(box, 'output', drag.from.output)
          const target = aim === null ? null : 'node' in aim ? boxes.get(aim.node) : result
          const rank =
            aim === null || !target
              ? -1
              : 'node' in aim
                ? target.inputs.indexOf(aim.input)
                : outputs.indexOf(aim.output)
          const end = target && rank >= 0 ? pinPoint(target, 'input', rank) : pointer
          return {
            d: wirePath(start.x, start.y, end.x, end.y),
            end,
            snapped: end !== pointer,
            ink: wireInk(channelOf(drag.from)),
          }
        })()
      : null

  /** Every node in sight, zoom held between its bounds: « Zoom to fit ». */
  const fit = () => {
    const rect = surface.current?.getBoundingClientRect()
    // A tab behind another has no size: fitted to nothing, it would open at the farthest zoom.
    if (!rect || rect.width < 1 || rect.height < 1) return
    const bounds = graphBounds([...boxes.values(), ...frames, ...(inFunction ? [] : [result])])
    const margin = 40
    // The graph's tool column stands over its left edge: nothing is fitted under it.
    const start = margin + TOOL_COLUMN
    const zoom = Math.min(
      ZOOM_MAX,
      Math.max(
        ZOOM_MIN,
        Math.min(
          (rect.width - margin - start) / (bounds.right - bounds.left),
          (rect.height - margin * 2) / (bounds.bottom - bounds.top),
        ),
      ),
    )
    patchGraphView(path, {
      zoom,
      x: start - bounds.left * zoom,
      y: margin - bounds.top * zoom,
    })
  }

  const onTool = (id: string) => {
    if (id === 'fitGraph') fit()
    if (id === 'nodePreviews') patchGraphView(path, { previews: !view.previews })
    if (id === 'addComment') comment()
    if (id === 'createInstance') act('material.create', { parent: path }, 'ui')
  }

  /** ⌥/Alt+click on what names a cut — a linked pin, a wire — cuts it (`cutMark`). */
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const cut = event.altKey ? cutUnder(event.target) : null
    if (cut) act('material.disconnect', { path, ...cut }, 'ui')
  }

  // Handed to every node as the same functions from one render to the next, each told the node's
  // id: a new arrow per node would draw every node again at every pointer move.
  const latest = useLatest({ onHeaderDown, onOutputDown, onTool })
  const handlers = useMemo(
    () => ({
      onHeaderDown: (event: PointerEvent, id: string) => latest.current.onHeaderDown(event, id),
      onOutputDown: (event: PointerEvent, id: string, rank: number) =>
        latest.current.onOutputDown(event, id, rank),
      onTool: (id: string) => latest.current.onTool(id),
    }),
    [latest],
  )

  // Édition's Copier, Coller, Dupliquer, Supprimer and Tout sélectionner, and their keys, on this
  // graph while its tab is in front (`frontVerbs.ts`), each the action an agent calls. Coller only
  // once something is copied: its row is greyed before, saying so.
  const verbs = useLatest({ copy, paste, duplicate, remove, select, graph })
  const frontVerbs = useMemo(
    (): FrontVerbs => ({
      copy: () => verbs.current.copy(),
      paste: () => verbs.current.paste(),
      refuses: {
        paste: () =>
          useGraphClipboard.getState().clip === null ? t('material.nothingToPaste') : null,
      },
      duplicate: () => verbs.current.duplicate(),
      delete: () => verbs.current.remove('menu'),
      selectAll: () => {
        const { nodes, comments = [] } = verbs.current.graph
        verbs.current.select([...nodes, ...comments].map(one => one.id))
      },
      deselect: () => verbs.current.select([]),
    }),
    [t, verbs],
  )
  useFrontVerbs(documentId('material', path), frontVerbs)

  // A graph seen for the first time this visit opens fitted.
  const fitted = useLatest(fit)
  const seen = useMaterialViews(state => path in state)
  useEffect(() => {
    if (!seen) fitted.current()
  }, [fitted, seen])
  // The Palette's double-click asks through the view: the middle is this canvas's to know. Taken
  // back once answered, so a canvas opened again later does not place it a second time.
  const placeAsked = view.place
  const answerPlace = useLatest(() => {
    if (!placeAsked) return
    patchGraphView(path, { place: null })
    void addAt(placeAsked.kind, middle())
  })
  useEffect(() => answerPlace.current(), [answerPlace, placeAsked])
  // A graph first drawn behind another tab is fitted once it is given a size.
  useEffect(() => {
    const element = surface.current
    if (!element || seen) return
    const observer = new ResizeObserver(() => fitted.current())
    observer.observe(element)
    return () => observer.disconnect()
  }, [fitted, seen])

  /** Each node's inputs that hold a wire, with the channel that wire carries. */
  const wiredInputs = useMemo(
    () =>
      new Map<string, ReadonlyMap<string, string>>(
        graph.nodes.map(node => [
          node.id,
          new Map(Object.entries(node.inputs).map(([input, pin]) => [input, channelOf(pin)])),
        ]),
      ),
    [graph.nodes, channelOf],
  )
  const wiredOutputs = useMemo(
    () => new Map(Object.entries(graph.outputs).map(([output, pin]) => [output, channelOf(pin)])),
    [graph.outputs, channelOf],
  )
  const kinds = useMemo(
    () => paletteKinds(table, file.domain, inFunction),
    [file.domain, inFunction, table],
  )
  /** Each node's outputs a wire leaves from, by rank. */
  const linkedOutputs = useMemo(() => {
    const found = new Map<string, Set<number>>()
    const pins = [
      ...graph.nodes.flatMap(node => Object.values(node.inputs)),
      ...Object.values(graph.outputs),
    ]
    for (const pin of pins) found.set(pin.node, (found.get(pin.node) ?? new Set()).add(pin.output))
    return found
  }, [graph.nodes, graph.outputs])
  /** The output a wire is being drawn from, shown linked while it is. */
  const drawnFrom = drag?.kind === 'wire' ? drag.from : null
  const sourceLinked = useMemo(
    () =>
      drawnFrom ? new Set([...(linkedOutputs.get(drawnFrom.node) ?? []), drawnFrom.output]) : null,
    [drawnFrom, linkedOutputs],
  )
  /** The input a wire would join, shown wired while the wire is over it. */
  const aimedInputs = useMemo(
    () =>
      aim && 'node' in aim && drawnFrom
        ? new Map([...(wiredInputs.get(aim.node) ?? []), [aim.input, channelOf(drawnFrom)]])
        : null,
    [aim, channelOf, drawnFrom, wiredInputs],
  )
  const aimedOutputs = useMemo(
    () =>
      aim && 'output' in aim && drawnFrom
        ? new Map([...wiredOutputs, [aim.output, channelOf(drawnFrom)]])
        : wiredOutputs,
    [aim, channelOf, drawnFrom, wiredOutputs],
  )
  /** The zoom as wheel steps from actual size: what the readout in the corner says. */
  const steps = Math.round(Math.log(view.zoom) / Math.log(ZOOM_STEP))

  return (
    <div className="relative size-full">
      {/* Left to right in every language: inputs on the left, as `pinPoint` and the pan's numbers
          say. Laid out from the right, Arabic put every node a whole canvas off to the side. */}
      <div
        ref={surface}
        dir="ltr"
        tabIndex={0}
        role="application"
        aria-label={t('material.graph')}
        className={cn(
          'bg-viewport relative size-full overflow-hidden outline-none select-none',
          drag?.kind === 'pan' && drag.moved && 'cursor-grabbing',
        )}
        style={gridStyle(view)}
        onDragOver={event => {
          if (!event.dataTransfer.types.includes(PALETTE_MIME)) return
          event.preventDefault()
          // Taken here: the centre's fallback behind would otherwise offer to open a file.
          event.stopPropagation()
          event.dataTransfer.dropEffect = 'copy'
        }}
        onDrop={event => {
          const kind = event.dataTransfer.getData(PALETTE_MIME)
          if (!kind) return
          event.preventDefault()
          event.stopPropagation()
          surface.current?.focus()
          void addAt(kind, toGraph(event.clientX, event.clientY))
        }}
        onPointerDownCapture={onPanDown}
        onPointerDown={onGroundDown}
        onClick={onClick}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          pressing.current = false
          setDrag(null)
          setPointer(null)
          setAim(null)
          setOffset({ x: 0, y: 0 })
        }}
        onDoubleClick={event => {
          if (event.target === event.currentTarget) openPalette(event.clientX, event.clientY)
        }}
        onContextMenu={event => {
          event.preventDefault()
          // A mouse's right button is answered on its release (`onUp`), which knows whether it
          // panned; the keyboard's menu key, which presses nothing, opens the palette here.
          if (pressing.current || event.button === 2) return
          openPalette(event.clientX, event.clientY)
        }}
        onKeyDown={event => {
          if (!fromCanvas(event)) return
          // Held for Space+drag, never typed: the page under the graph would scroll.
          if (event.key === ' ') event.preventDefault()
          const how = alignOfKey(signatureOf(event.nativeEvent, IS_MAC))
          if (how && alignable.length >= ALIGN_LEAST[how]) {
            // Taken here: ⇧S, ⇧W and the rest answer for the level otherwise.
            event.preventDefault()
            align(how)
          }
          // Backspace too, which Édition › Supprimer's key is not: the delete key of a Mac.
          if ((event.key === 'Delete' || event.key === 'Backspace') && view.selected.length) {
            event.preventDefault()
            remove('shortcut')
          }
          if (event.key === 'f' || event.key === 'F') fit()
          const command = event.metaKey || event.ctrlKey
          if ((event.key === 'c' || event.key === 'C') && !command) comment()
        }}
      >
        {/* What is being edited, faint on the ground: drawn first, so every node and wire covers it. */}
        <span
          aria-hidden
          className="text-text/5 pointer-events-none absolute end-6 bottom-3 text-6xl font-black tracking-widest uppercase"
        >
          {inFunction ? t('material.functionMark') : t('material.result')}
        </span>
        <div
          className="pointer-events-none absolute start-0 top-0 origin-top-left"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        >
          <div>
            {frames.map(frame => (
              <MaterialCommentBox
                key={frame.comment.id}
                frame={frame}
                text={frame.comment.text}
                color={frame.comment.color}
                selected={selected.has(frame.comment.id)}
                onHeaderDown={event => onHeaderDown(event, frame.comment.id)}
                onResizeDown={event => onResizeDown(event, frame.comment.id)}
              />
            ))}
          </div>
          <svg className="text-text/70 absolute overflow-visible" width={1} height={1}>
            {wires.map(wire => (
              <g key={wire.key}>
                <path d={wire.d} fill="none" stroke={wire.ink} strokeWidth={1.5} />
                {/* A wide unseen stroke to double-click on: it puts a reroute on the wire. */}
                <path
                  d={wire.d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={10}
                  className="cursor-copy"
                  {...wire.cut}
                  style={{ pointerEvents: 'stroke' }}
                  onDoubleClick={event => {
                    event.stopPropagation()
                    const at = toGraph(event.clientX, event.clientY)
                    act(
                      'material.insertReroute',
                      { path, to: wire.to, x: at.x - REROUTE_WIDTH / 2, y: at.y - ROW / 2 },
                      'ui',
                    )
                  }}
                >
                  <title>{t('material.wireHint')}</title>
                </path>
              </g>
            ))}
            {pending && (
              <g style={{ color: pending.ink }}>
                <path d={pending.d} fill="none" stroke="currentColor" strokeWidth={2} />
                {!pending.snapped && (
                  <circle cx={pending.end.x} cy={pending.end.y} r={4} fill="currentColor" />
                )}
              </g>
            )}
          </svg>
          <div className="pointer-events-auto">
            {graph.nodes.map(node => {
              const box = boxes.get(node.id)
              if (!box) return null
              return (
                <MaterialGraphNode
                  key={node.id}
                  node={node}
                  box={box}
                  selected={selected.has(node.id)}
                  fault={faultOf.get(node.id) ?? null}
                  wired={
                    (aim && 'node' in aim && aim.node === node.id ? aimedInputs : null) ??
                    wiredInputs.get(node.id) ??
                    NO_INPUTS
                  }
                  linked={
                    (drawnFrom?.node === node.id ? sourceLinked : null) ??
                    linkedOutputs.get(node.id) ??
                    NO_RANKS
                  }
                  preview={
                    view.previews && previewed(node) ? (previews?.get(node.id) ?? null) : undefined
                  }
                  onHeaderDown={handlers.onHeaderDown}
                  onOutputDown={handlers.onOutputDown}
                />
              )
            })}
            {!inFunction && (
              <MaterialResultNode
                box={result}
                outputs={outputs}
                properties={file.properties}
                domain={file.domain}
                surface={file.surface}
                wired={aimedOutputs}
                faults={outputFaults}
                selected={selected.has(RESULT_NODE)}
                onHeaderDown={handlers.onHeaderDown}
              />
            )}
          </div>
        </div>
        <ViewportMarquee box={marqueeBox} />
        {palette && (
          <MaterialPalette
            kinds={kinds}
            at={palette.at}
            onPick={kind => void place(kind)}
            onClose={closePalette}
          />
        )}
        {nodeMenu && (
          <ContextMenu at={nodeMenu} onClose={closeNodeMenu}>
            <MaterialAlignMenu count={alignable.length} onAlign={align} close={closeNodeMenu} />
          </ContextMenu>
        )}
        {graph.nodes.length === 0 && (
          <p className="text-muted pointer-events-none absolute inset-x-0 top-2 m-0 text-center text-xs">
            {t('material.graphEmpty')}
          </p>
        )}
        <span
          className="text-muted absolute end-3 top-2 text-xs"
          {...HINT_LEFT(t('material.zoomHint'))}
        >
          {steps === 0
            ? t('material.zoomActual')
            : t('material.zoomLevel', { level: steps > 0 ? `+${steps}` : String(steps) })}
        </span>
      </div>
      <GraphToolbar previews={view.previews} inFunction={inFunction} onTool={handlers.onTool} />
    </div>
  )
})

/**
 * The graph's bar: « Zoom to fit », the nodes' previews, a comment box, « Create Material
 * Instance ». Beside the canvas rather than in it, so its keys, its wheel and its clicks are its
 * own; drawn again only when what it shows changes, never at a pan step.
 */
const GraphToolbar = memo(function GraphToolbar({
  previews,
  inFunction,
  onTool,
}: {
  previews: boolean
  inFunction: boolean
  onTool: (id: string) => void
}) {
  const { t } = useTranslation()
  return (
    <Toolbar
      className={PANE_TOOLBAR}
      label={t('material.graphToolbar')}
      tools={graphTools({ previews, inFunction })}
      onTool={onTool}
    />
  )
})

/** One cell of the graph's grid at actual size; every eighth line is drawn stronger. */
const GRID = 16
const GRID_MAJOR = GRID * 8
const GRID_LINE = 'color-mix(in oklab, var(--color-text) 4%, transparent)'
const GRID_LINE_MAJOR = 'color-mix(in oklab, var(--color-text) 9%, transparent)'

/** The grid under the nodes, following the pan and the zoom so it reads as the graph's ground. */
function gridStyle(view: { x: number; y: number; zoom: number }): CSSProperties {
  const lines = (colour: string) =>
    `linear-gradient(${colour} 1px, transparent 1px), linear-gradient(90deg, ${colour} 1px, transparent 1px)`
  const minor = GRID * view.zoom
  const major = GRID_MAJOR * view.zoom
  return {
    backgroundImage: `${lines(GRID_LINE_MAJOR)}, ${lines(GRID_LINE)}`,
    backgroundSize: `${major}px ${major}px, ${major}px ${major}px, ${minor}px ${minor}px, ${minor}px ${minor}px`,
    backgroundPosition: `${view.x}px ${view.y}px`,
  }
}

/** What a greyed output says, by what kills it (`outputWait`). */
const OUTPUT_WAIT_WORDS: Record<OutputWait, string> = {
  blend: 'material.outputInactive',
  unlit: 'material.outputInactiveUnlit',
  translucent: 'material.outputInactiveTranslucent',
  model: 'material.outputInactiveModel',
  shadow: 'material.outputInactiveShadow',
}

/** A base attribute as the material's node draws it beside an output nothing is wired into. */
type Fallback = { colour: string } | { text: string }

/**
 * What a surface output reads while no wire feeds it: the base attribute it stands for, from the
 * material's own settings — drawn beside the output, since it is what the material shows there.
 */
function fallbackOf(output: string, surface: MaterialDesc): Fallback | null {
  const number = (value: number | undefined) =>
    value === undefined ? null : { text: valueText(value) }
  const image = (path: string | undefined) => (path ? { text: basename(path) } : null)
  const colour = (value: string | undefined) => (value ? { colour: value } : null)
  if (output === 'baseColor') return image(surface.map) ?? colour(surface.color)
  if (output === 'metallic') return number(surface.metalness)
  if (output === 'roughness') return number(surface.roughness)
  if (output === 'specular') return number(surface.specularIntensity)
  if (output === 'emissive') return colour(surface.emissive)
  if (output === 'opacity') return number(surface.opacity)
  if (output === 'normal') return image(surface.normalMap)
  if (output === 'ambientOcclusion') return image(surface.aoMap)
  if (output === 'subsurfaceColor') return colour(surface.subsurfaceColor)
  if (output === 'clearCoat') return number(surface.clearcoat)
  if (output === 'clearCoatRoughness') return number(surface.clearcoatRoughness)
  return null
}

type MaterialResultNodeProps = {
  box: NodeBox
  outputs: readonly string[]
  properties: MaterialProperties
  domain: MaterialDomain
  /** The base attributes, drawn beside the outputs nothing is wired into. */
  surface: MaterialDesc
  /** The material's inputs that hold a wire, with the channel it carries. */
  wired: ReadonlyMap<string, string>
  faults: ReadonlyMap<string, string>
  selected: boolean
  /** Told `RESULT_NODE`, as a node is told its id. */
  onHeaderDown: (event: PointerEvent, id: string) => void
}

/** The material's own node: one input per output its domain reads. */
const MaterialResultNode = memo(function MaterialResultNode({
  box,
  outputs,
  properties,
  domain,
  surface,
  wired,
  faults,
  selected,
  onHeaderDown,
}: MaterialResultNodeProps) {
  const { t } = useTranslation()
  return (
    <NodeFrame id={RESULT_NODE} box={box} border={selected ? 'border-accent' : 'border-border'}>
      <div
        className={cn(NODE_HEAD, 'bg-domain-materials/30 flex items-center font-medium')}
        style={{ height: HEADER }}
        onPointerDown={event => onHeaderDown(event, RESULT_NODE)}
        {...HINT_TOP(t('material.resultHint'))}
      >
        {t('material.result')}
      </div>
      {outputs.map((output, rank) => {
        const fault = faults.get(output)
        const linked = wired.has(output)
        const inactive = outputWait(output, {
          properties,
          domain,
          surface,
          wired: new Set(wired.keys()),
        })
        const fallback = linked || domain !== 'surface' ? null : fallbackOf(output, surface)
        return (
          <div
            key={output}
            className={cn(
              'absolute inset-x-0 flex items-center gap-1.5 pe-2',
              fault
                ? 'text-error'
                : inactive
                  ? 'text-muted/50'
                  : linked
                    ? 'text-text'
                    : 'text-muted',
            )}
            style={{ top: box.rowsTop + rank * ROW, height: ROW }}
          >
            <InputPin
              end={{ output }}
              channel={wired.get(output) ?? ''}
              linked={linked}
              label={t(`material.outputs.${output}`)}
              hint={
                fault
                  ? t('material.nodeFaultHint', { message: fault })
                  : inactive
                    ? t(OUTPUT_WAIT_WORDS[inactive], { hint: t(`material.outputHints.${output}`) })
                    : t(`material.outputHints.${output}`)
              }
              className="shrink-0"
            />
            <span className="min-w-0 flex-1 truncate">{t(`material.outputs.${output}`)}</span>
            {fallback &&
              ('colour' in fallback ? (
                <span
                  role="img"
                  aria-label={t('material.swatch')}
                  className="border-border h-2.5 w-5 shrink-0 rounded-(--radius-sc-sm) border"
                  style={{ background: fallback.colour }}
                  {...HINT_TOP(t('material.fallbackHint'))}
                />
              ) : (
                <span
                  className="text-tiny max-w-20 shrink-0 truncate"
                  {...HINT_TOP(t('material.fallbackHint'))}
                >
                  {fallback.text}
                </span>
              ))}
          </div>
        )
      })}
    </NodeFrame>
  )
})
