import { z } from 'zod'
import type { Signature } from '@shared/domain/shortcut'
import type { MaterialGraphDoc } from '@/model/materialAsset'
import { RESULT_NODE } from '@/model/materialGraphEdits'
import type { MaterialNodeTable } from '@/model/materialNodeTable'
import { nodeBox, pinPoint, resultBox, type NodeBox } from './materialGraphLayout'

/**
 * Lining the picked nodes of a material graph up, as the graph editors' « Alignment » menu does:
 * pure arithmetic on the boxes the canvas draws, handed to `moveNodes` as one step.
 */

export const AlignHow = z.enum([
  'top',
  'middle',
  'bottom',
  'left',
  'center',
  'right',
  'distributeH',
  'distributeV',
  'straighten',
])
export type AlignHow = z.infer<typeof AlignHow>
export const ALIGN_HOWS = AlignHow.options

/** How many nodes each needs: two to line up, three to spread (the ends stay, one moves). */
export const ALIGN_LEAST: Record<AlignHow, number> = {
  top: 2,
  middle: 2,
  bottom: 2,
  left: 2,
  center: 2,
  right: 2,
  distributeH: 3,
  distributeV: 3,
  straighten: 2,
}

/**
 * The keys a focused graph answers with, the graph editors' own: ⇧W ⇧S ⇧A ⇧D for the four edges,
 * Q to straighten. Middle, centre and the two spreads have none, there as here.
 */
export const ALIGN_SHORTCUTS: Partial<Record<AlignHow, Signature>> = {
  top: 'Shift+KeyW',
  bottom: 'Shift+KeyS',
  left: 'Shift+KeyA',
  right: 'Shift+KeyD',
  straighten: 'KeyQ',
}

/** The « how » a keypress asks for, or `null`. */
export function alignOfKey(signature: Signature): AlignHow | null {
  return ALIGN_HOWS.find(how => ALIGN_SHORTCUTS[how] === signature) ?? null
}

type Point = { x: number; y: number }

/**
 * Every node's box as the canvas draws it — previews included when it shows them, since they make
 * a node taller — and the material's own node under `RESULT_NODE`; `outputs` null for a function,
 * which has none.
 */
export function drawnBoxes(
  graph: MaterialGraphDoc,
  table: MaterialNodeTable,
  outputs: readonly string[] | null,
  previews: boolean,
): Map<string, NodeBox> {
  const boxes = new Map(graph.nodes.map(node => [node.id, nodeBox(table, node, previews)]))
  if (outputs) boxes.set(RESULT_NODE, resultBox(graph, outputs))
  return boxes
}

const sum = (values: readonly number[]) => values.reduce((total, one) => total + one, 0)

/**
 * Along one axis: the edges on the outermost one, the middles and centres on their average — the
 * graph editors' rule, so aligning a middle leaves the group about where it stood.
 */
function lineUp(
  picked: readonly [string, NodeBox][],
  how: 'top' | 'middle' | 'bottom' | 'left' | 'center' | 'right',
): [string, Point][] {
  const all = picked.map(([, box]) => box)
  const average = (of: (box: NodeBox) => number) => sum(all.map(of)) / all.length
  const top = Math.min(...all.map(box => box.y))
  const left = Math.min(...all.map(box => box.x))
  const bottom = Math.max(...all.map(box => box.y + box.height))
  const right = Math.max(...all.map(box => box.x + box.width))
  const middle = average(box => box.y + box.height / 2)
  const centre = average(box => box.x + box.width / 2)
  const place: Record<typeof how, (box: NodeBox) => Point> = {
    top: box => ({ x: box.x, y: top }),
    middle: box => ({ x: box.x, y: middle - box.height / 2 }),
    bottom: box => ({ x: box.x, y: bottom - box.height }),
    left: box => ({ x: left, y: box.y }),
    center: box => ({ x: centre - box.width / 2, y: box.y }),
    right: box => ({ x: right - box.width, y: box.y }),
  }
  return picked.map(([id, box]) => [id, place[how](box)])
}

/**
 * The first and the last along an axis stay; those between are laid so the gaps between the
 * nodes are equal — the gaps, not the starts, so nodes of different sizes still read as even.
 */
function spread(picked: readonly [string, NodeBox][], across: boolean): [string, Point][] {
  const start = (box: NodeBox) => (across ? box.x : box.y)
  const size = (box: NodeBox) => (across ? box.width : box.height)
  const sorted = [...picked].sort(([, one], [, other]) => start(one) - start(other))
  const first = sorted[0]?.[1]
  const last = sorted.at(-1)?.[1]
  if (!first || !last) return []
  const span = start(last) + size(last) - start(first)
  const gap = (span - sum(sorted.map(([, box]) => size(box)))) / (sorted.length - 1)
  let at = start(first)
  return sorted.map(([id, box]) => {
    const placed: [string, Point] = [id, across ? { x: at, y: box.y } : { x: box.x, y: at }]
    at += size(box) + gap
    return placed
  })
}

/** A wire between two picked nodes: the output's node and rank, the input's node and row. */
type Wire = { from: string; output: number; to: string; input: number }

function wiresBetween(
  graph: MaterialGraphDoc,
  boxes: ReadonlyMap<string, NodeBox>,
  picked: ReadonlySet<string>,
): Wire[] {
  const wires: Wire[] = []
  const add = (from: string, output: number, to: string, input: number) => {
    if (picked.has(from) && picked.has(to) && input >= 0) wires.push({ from, output, to, input })
  }
  for (const node of graph.nodes) {
    const rows = boxes.get(node.id)?.inputs ?? []
    for (const [input, pin] of Object.entries(node.inputs))
      add(pin.node, pin.output, node.id, rows.indexOf(input))
  }
  const results = boxes.get(RESULT_NODE)?.inputs ?? []
  for (const [output, pin] of Object.entries(graph.outputs))
    add(pin.node, pin.output, RESULT_NODE, results.indexOf(output))
  return wires
}

/**
 * Straighten Connections, as the graph editors do it: only the wires joining two picked nodes
 * count. The picked node with the most of them stays where it is (ties: the one furthest right,
 * downstream, the graph flowing into the material's node); from it the wires are walked outwards,
 * and each node reached for the first time moves vertically by the average, over the wires
 * joining it to the node it was reached from, of what lines those pins up. A node moves once.
 * A picked node no wire joins to another stays.
 */
function straighten(
  graph: MaterialGraphDoc,
  boxes: ReadonlyMap<string, NodeBox>,
  ids: readonly string[],
): [string, Point][] {
  const wires = wiresBetween(graph, boxes, new Set(ids))
  const placed = new Map<string, NodeBox>()
  const boxOf = (id: string) => placed.get(id) ?? boxes.get(id)
  const degree = (id: string) => wires.filter(wire => wire.from === id || wire.to === id).length
  const order = ids
    .filter(id => degree(id) > 0)
    .sort(
      (one, other) => degree(other) - degree(one) || (boxOf(other)?.x ?? 0) - (boxOf(one)?.x ?? 0),
    )
  const seen = new Set<string>()
  for (const root of order) {
    if (seen.has(root)) continue
    seen.add(root)
    const queue = [root]
    for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
      const here = boxOf(current)
      if (!here) continue
      const joined = new Map<string, number[]>()
      for (const wire of wires) {
        const other = wire.from === current ? wire.to : wire.to === current ? wire.from : null
        const box = other === null ? undefined : boxOf(other)
        if (other === null || !box || seen.has(other)) continue
        // How far the other node goes so its end of this wire is level with this node's end.
        const shift =
          wire.from === current
            ? pinPoint(here, 'output', wire.output).y - pinPoint(box, 'input', wire.input).y
            : pinPoint(here, 'input', wire.input).y - pinPoint(box, 'output', wire.output).y
        joined.set(other, [...(joined.get(other) ?? []), shift])
      }
      for (const [other, shifts] of joined) {
        const box = boxOf(other)
        if (!box) continue
        placed.set(other, { ...box, y: box.y + sum(shifts) / shifts.length })
        seen.add(other)
        queue.push(other)
      }
    }
  }
  return [...placed].map(([id, box]) => [id, { x: box.x, y: box.y }])
}

/**
 * Where `how` puts the picked nodes, the material's own node among them under `RESULT_NODE`: only
 * those that move. Comment boxes are left where they stand and count for none — a comment aligned
 * with its nodes would no longer frame them. Fewer nodes than `how` needs are refused.
 */
export function alignMoves(
  graph: MaterialGraphDoc,
  boxes: ReadonlyMap<string, NodeBox>,
  ids: readonly string[],
  how: AlignHow,
): Record<string, Point> {
  const unique = [...new Set(ids)].filter(id => boxes.has(id))
  const picked = unique.flatMap((id): [string, NodeBox][] => {
    const box = boxes.get(id)
    return box ? [[id, box]] : []
  })
  const least = ALIGN_LEAST[how]
  if (picked.length < least)
    throw new Error(`${how} needs at least ${least} nodes; ${picked.length} given`)
  const placed: [string, Point][] =
    how === 'straighten'
      ? straighten(graph, boxes, unique)
      : how === 'distributeH' || how === 'distributeV'
        ? spread(picked, how === 'distributeH')
        : lineUp(picked, how)
  const moves: Record<string, Point> = {}
  for (const [id, at] of placed) {
    const box = boxes.get(id)
    if (box && (Math.abs(at.x - box.x) >= 0.5 || Math.abs(at.y - box.y) >= 0.5)) moves[id] = at
  }
  return moves
}
