import { useEffect, useMemo, useState } from 'react'
import { nodePreview } from '@/engine/materialNodePreviews'
import {
  MaterialProperties,
  newMaterial,
  type GraphNodeDoc,
  type GraphPin,
  type MaterialAsset,
  type MaterialFile,
  type MaterialGraphDoc,
} from '@/model/materialAsset'
import { drawnNode } from '@/model/materialDrawn'
import { callsFunctions, flattenFunctions, functionPreview } from '@/model/materialFunctions'
import { resolveGraph } from '@/runtime/materialGraph'
import { previewed } from './materialGraphLayout'
import { materialDocuments } from './materialDocuments'

/** How long edits settle before the previews are drawn again. */
const SETTLE_MS = 300

/** A picture asked of the capture world (`nodePreview`), shared by every graph that asks it. */
type Shot = {
  picture: Promise<string | null>
  /** How many edits still wait for it: with none, a shot not yet drawn is let go. */
  wanted: number
  /** Takes it out of the capture queue before its turn; null once it has settled. */
  stop: AbortController | null
}

/**
 * The previews one settled edit asks for, let go together when the next edit comes: an edit
 * nudged five times queues one round of shots, not five, ahead of the Content Browser's
 * thumbnails waiting in the same queue.
 */
type Round = { live: boolean; shots: Shot[] }

/** The pictures drawn, by what was drawn: a node whose value did not change keeps its own. */
const drawn = new Map<string, Shot>()
/** How many pictures are kept: the oldest is let go, its image freed, past this many. */
const KEPT = 256

function keep(key: string, shot: Shot): void {
  drawn.set(key, shot)
  for (const [oldest, gone] of drawn) {
    if (drawn.size <= KEPT) break
    drawn.delete(oldest)
    void gone.picture.then(url => url && URL.revokeObjectURL(url))
  }
}

function want(round: Round, shot: Shot): Promise<string | null> {
  shot.wanted += 1
  round.shots.push(shot)
  return shot.picture
}

function letGo(round: Round): void {
  round.live = false
  for (const shot of round.shots) {
    shot.wanted -= 1
    if (shot.wanted === 0) shot.stop?.abort()
  }
}

/** A material whose glow is `pin`, unlit on black: the node's value as it is. */
const glowing = (nodes: GraphNodeDoc[], pin: GraphPin): MaterialFile => ({
  ...newMaterial({ kind: 'standard', color: '#000000', roughness: 1, metalness: 0 }),
  properties: MaterialProperties.parse({ shadingModel: 'unlit' }),
  graph: { nodes, outputs: { emissive: pin } },
})

/** Two numbers do not make a colour: a value of two is given a third, zero, to be seen. */
const widened = (nodes: GraphNodeDoc[], pin: GraphPin): MaterialFile =>
  glowing(
    [
      ...nodes,
      { id: '@zero', kind: 'constant', x: 0, y: 0, props: { value: [0] }, inputs: {} },
      {
        id: '@wide',
        kind: 'appendVector',
        x: 0,
        y: 0,
        props: {},
        inputs: { a: pin, b: { node: '@zero', output: 0 } },
      },
    ],
    { node: '@wide', output: 0 },
  )

/** The picture of `pin`'s value, kept under `key`; drawn widened where it has two numbers. */
function ask(key: string, nodes: GraphNodeDoc[], pin: GraphPin): Shot {
  const stop = new AbortController()
  const { signal } = stop
  const shot: Shot = {
    picture: nodePreview(glowing(nodes, pin), signal).then(plain =>
      plain !== null || signal.aborted ? plain : nodePreview(widened(nodes, pin), signal),
    ),
    wanted: 0,
    stop,
  }
  keep(key, shot)
  void shot.picture.then(url => {
    shot.stop = null
    if (drawn.get(key) !== shot) {
      if (url) URL.revokeObjectURL(url)
      return
    }
    // Let go before it was drawn: the next edit that shows this value asks for it again.
    if (signal.aborted && url === null) drawn.delete(key)
  })
  return shot
}

/** What a node's picture is drawn from: the nodes it reaches, as the engine reads them. */
const drawnKey = (reached: readonly GraphNodeDoc[], pin: GraphPin): string =>
  JSON.stringify([reached.map(drawnNode), pin])

async function previewOf(graph: MaterialGraphDoc, id: string, round: Round) {
  const asked: MaterialGraphDoc = {
    nodes: graph.nodes,
    outputs: { emissive: { node: id, output: 0 } },
  }
  const flat = callsFunctions(asked)
    ? (await flattenFunctions(asked, async path => (await materialDocuments.ensure(path)).value))
        .graph
    : asked
  const pin = flat.outputs.emissive
  if (!pin || !round.live) return null
  const key = drawnKey(resolveGraph(flat).nodes, pin)
  const held = drawn.get(key)
  // One let go before it was drawn is asked again, for this edit.
  return want(round, held && !held.stop?.signal.aborted ? held : ask(key, flat.nodes, pin))
}

/** The graph a document's previews read: a function's inputs stand for their own values. */
function graphOf(asset: MaterialAsset | null): MaterialGraphDoc | null {
  if (asset?.type === 'function') return functionPreview(asset).graph ?? null
  return asset?.type === 'material' ? (asset.graph ?? null) : null
}

/**
 * Each node's preview picture while the canvas shows them (`on`), drawn again a moment after an
 * edit; `undefined` for a node still being drawn, `null` for one with nothing to show.
 */
export function useNodePreviews(
  asset: MaterialAsset | null,
  on: boolean,
): ReadonlyMap<string, string | null> {
  const [pictures, setPictures] = useState<ReadonlyMap<string, string | null>>(new Map())
  // Made once per edit: a function's preview graph is a new object at every call.
  const graph = useMemo(() => (on ? graphOf(asset) : null), [asset, on])
  useEffect(() => {
    if (!graph) return
    const round: Round = { live: true, shots: [] }
    const timer = setTimeout(() => {
      for (const node of graph.nodes) {
        if (!previewed(node)) continue
        void previewOf(graph, node.id, round).then(picture => {
          if (!round.live) return
          // The picture it holds already draws nothing new: no render of the whole canvas.
          setPictures(held =>
            held.get(node.id) === picture ? held : new Map(held).set(node.id, picture),
          )
        })
      }
    }, SETTLE_MS)
    return () => {
      clearTimeout(timer)
      letGo(round)
    }
  }, [graph])
  return pictures
}
