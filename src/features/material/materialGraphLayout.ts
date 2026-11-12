import type { CSSProperties } from 'react'
import {
  FUNCTION_CALL,
  FUNCTION_OUTPUT,
  REROUTE,
  type GraphNodeDoc,
  type MaterialGraphDoc,
} from '@/model/materialAsset'
import { inputsOf, outputsOf, type MaterialNodeTable } from '@/model/materialNodeTable'

/**
 * Where each node and each pin of a material graph is drawn on its canvas, in canvas pixels —
 * computed from the document alone, so the wires are drawn without measuring the page, and a test
 * reads the same places a pointer finds.
 */

export const NODE_WIDTH = 176
const RESULT_WIDTH = 196
export const HEADER = 22
/** A pin's row: one line of text, so a node is as tall as what it says. */
export const ROW = 18
/**
 * The body's first line, under the title, that says what the node holds — a parameter's kind and
 * value, a constant's value, an image — as tall as a row: a node's lone output pin stands on it.
 */
export const SUBTITLE = ROW
/** The gap between a node's head, its rows and its preview. */
export const PAD = 4
/** Where a pin's dot is centred, inside the node's edge: the 12 px dot clears the edge by 4 px. A
 *  wire ends at the edge (`pinPoint`) and a stub drawn over the node joins it to the dot. */
export const PIN_INSET = 10
/** A node's frame: its rows are laid inside it, so a pin's row stands this much lower than `rowsTop`. */
export const NODE_BORDER = 1

/** Kinds whose title is followed by what they hold. */
const SUBTITLED = new Set([
  'constant',
  'scalarParameter',
  'vectorParameter',
  'textureParameter',
  'textureSample',
  'textureObject',
  'staticSwitch',
  'componentMask',
  'noise',
  'vectorNoise',
  'functionCall',
  'functionInput',
  'functionOutput',
])

export const hasSubtitle = (node: GraphNodeDoc): boolean => SUBTITLED.has(node.kind)

export type NodeBox = {
  x: number
  y: number
  width: number
  height: number
  inputs: readonly string[]
  outputs: readonly string[]
  /**
   * What each output carries, for its dot's and its wire's ink: a channel, or `''` for a whole
   * value — and for a call's outputs, which are names: one called `r` is no red channel.
   */
  channels: readonly string[]
  /** Where the pins' rows start below the node's top. */
  rowsTop: number
}

/** A reroute is a dot on its wire: one row, no title. */
export const REROUTE_WIDTH = 28

/** The node's preview square under its pins, while the canvas shows previews. */
export const PREVIEW_SIZE = 96

export function nodeBox(table: MaterialNodeTable, node: GraphNodeDoc, previews = false): NodeBox {
  if (node.kind === REROUTE)
    return {
      x: node.x,
      y: node.y,
      width: REROUTE_WIDTH,
      height: ROW,
      inputs: ['input'],
      outputs: [''],
      channels: [''],
      rowsTop: 0,
    }
  const inputs = inputsOf(table, node)
  const outputs = outputsOf(table, node.kind, node.props, node.pins)
  const preview = previews && previewed(node) ? PREVIEW_SIZE + PAD : 0
  // The head holds the title alone; what the node holds is the body's first line, so a wire
  // reaches a pin inside the block and a one-pin node is never a title over an empty strip.
  const subtitle = hasSubtitle(node) ? SUBTITLE : 0
  // A lone output and nothing to wire in: its pin stands on that first line.
  const inline = outputsInline(inputs, outputs)
  const rows = inline ? (subtitle ? 0 : 1) : Math.max(inputs.length, outputs.length, 1)
  const top = HEADER + PAD
  return {
    x: node.x,
    y: node.y,
    width: NODE_WIDTH,
    height: top + subtitle + rows * ROW + PAD + preview,
    inputs,
    outputs,
    channels: node.kind === FUNCTION_CALL ? outputs.map(() => '') : outputs,
    rowsTop: inline ? top : top + subtitle,
  }
}

/** Whether a node's one output is drawn on its head rather than in a body of rows. */
export const outputsInline = (inputs: readonly string[], outputs: readonly string[]): boolean =>
  inputs.length === 0 && outputs.length === 1

/** Whether a node has a value of its own to preview: a function's output and a reroute do not. */
export const previewed = (node: GraphNodeDoc): boolean =>
  node.kind !== FUNCTION_OUTPUT && node.kind !== REROUTE

/** A frame from its top-left corner and size. */
export type Frame = { x: number; y: number; width: number; height: number }

/** Where a frame stands on the canvas. */
export const frameStyle = ({ x, y, width, height }: Frame): CSSProperties => ({
  left: x,
  top: y,
  width,
  height,
})

/** A comment box's title strip, as `MaterialCommentBox` draws it: its handle, and what a
 *  marquee takes it by. */
export const COMMENT_TITLE = 28

/** Whether `box` lies whole inside `frame`: a comment box carries the nodes it frames. */
export const inside = (box: Frame, frame: Frame): boolean =>
  box.x >= frame.x &&
  box.y >= frame.y &&
  box.x + box.width <= frame.x + frame.width &&
  box.y + box.height <= frame.y + frame.height

/** Where the material's own node stands: where it was put, else right of the graph. */
export function resultPlace(graph: MaterialGraphDoc): { x: number; y: number } {
  if (graph.result) return graph.result
  const right = graph.nodes.reduce((most, node) => Math.max(most, node.x + NODE_WIDTH), 0)
  const top = graph.nodes.reduce((least, node) => Math.min(least, node.y), Infinity)
  return { x: right + 120, y: Number.isFinite(top) ? top : 40 }
}

export function resultBox(graph: MaterialGraphDoc, outputs: readonly string[]): NodeBox {
  const { x, y } = resultPlace(graph)
  return {
    x,
    y,
    width: RESULT_WIDTH,
    height: HEADER + PAD + Math.max(outputs.length, 1) * ROW + PAD,
    inputs: outputs,
    outputs: [],
    channels: [],
    rowsTop: HEADER + PAD,
  }
}

/** Where a pin's wire meets its node: the left edge for an input, the right for an output, at the
 *  pin's row. Wires are drawn under the nodes; the stub from the edge to the dot is the node's. */
export function pinPoint(box: NodeBox, side: 'input' | 'output', rank: number) {
  return {
    x: side === 'input' ? box.x : box.x + box.width,
    y: box.y + NODE_BORDER + box.rowsTop + rank * ROW + ROW / 2,
  }
}

/** A wire from (x1, y1) to (x2, y2), bent as a spline: out right, in from the left. */
export function wirePath(x1: number, y1: number, x2: number, y2: number): string {
  const bend = Math.max(40, Math.abs(x2 - x1) / 2)
  return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
}

/** The rectangle every node and the result fit in, for « fit the graph ». */
export function graphBounds(boxes: readonly Frame[]) {
  const left = Math.min(...boxes.map(box => box.x))
  const top = Math.min(...boxes.map(box => box.y))
  const right = Math.max(...boxes.map(box => box.x + box.width))
  const bottom = Math.max(...boxes.map(box => box.y + box.height))
  return { left, top, right, bottom }
}
