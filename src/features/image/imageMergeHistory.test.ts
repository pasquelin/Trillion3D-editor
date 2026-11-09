// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import {
  canvasGpu,
  flushMicrotasks,
  texturesFromHere,
} from '@/engines/canvas/canvasEngineTest-fixtures'
import { pictureOnEngine, WALL } from './pictureOnEngine-fixtures'
import type { Drawn, Placed } from '@/engines/canvas/canvasEngineState-fixtures'
import { describe, expect, it } from 'vitest'
import { canvasEntryOf, canvasSteps } from '@/stores/canvases'

/**
 * Structural edits replayed by the history — ⇧⌘Z, or a jump in the Undo History over several
 * steps — on a real engine, against the Pixi double. The store is written once at the end of a
 * jump, so the engine still draws the stack the jump left: each step brings it to its own first,
 * or it would keep, recut or lay the pixels of layers the engine does not hold yet.
 */

const { act, drawn } = pictureOnEngine()

/** Whether `node`, or a node inside it, draws the texture built `id`-th. */
const shows = (node: Drawn, id: number): boolean =>
  node.shows === id || node.inner.some(inner => shows(inner, id))

/** The textures a pass drew the texture built `id`-th into, from the last `texturesFromHere`. */
const drawnInto = (id: number): number[] =>
  canvasGpu()
    .passes.filter(pass => pass.target !== id && pass.drawn.some(node => shows(node, id)))
    .map(pass => pass.target)

const ids = () => canvasEntryOf(WALL)?.state.layers.map(layer => layer.id)
const history = () => {
  const held = canvasEntryOf(WALL)?.history
  return held && { past: held.past.map(one => one.id), future: held.future.map(one => one.id) }
}

describe('a merge the history replays', () => {
  /** Ink added over the wall and merged into it: Ink's texture, the wall's, the history. */
  async function inkMerged() {
    const textures = texturesFromHere()
    await act('image.addLayer', { name: 'Ink' })
    const ink = textures.find(texture => texture.width === 32 && texture.height === 32)
    if (!ink) throw new Error('no surface built for Ink')
    await act('image.mergeDown')
    const [wall, ...others] = drawnInto(ink.id)
    if (wall === undefined) throw new Error('Ink was not drawn into the wall')
    expect(others.every(one => one === wall)).toBe(true)
    return { ink, wall, steps: history() }
  }

  it('draws the upper layer into the lower one again, jumped back past both and forward', async () => {
    const { ink, wall, steps } = await inkMerged()
    const merged = ids()

    expect(canvasSteps.jump(WALL, 0)).toBe('moved')
    drawn()
    expect(ids()).toEqual(['layer-1'])

    texturesFromHere()
    expect(canvasSteps.jump(WALL, 2)).toBe('moved')
    drawn()
    await flushMicrotasks()

    expect(ids()).toEqual(merged)
    expect(drawnInto(ink.id)).toContain(wall)
    expect(history()).toEqual(steps)
    expect(ink.destroyed).toBe(false)
  })

  // A flatten composes the stack the same way: the engine brought to it before it is read.
  it('composes the picture again, a flatten jumped back past and forward', async () => {
    const textures = texturesFromHere()
    await act('image.addLayer', { name: 'Ink' })
    const ink = textures.find(texture => texture.width === 32 && texture.height === 32)
    if (!ink) throw new Error('no surface built for Ink')
    await act('image.flatten')
    const flat = ids()
    const steps = history()

    canvasSteps.jump(WALL, 0)
    drawn()
    texturesFromHere()
    canvasSteps.jump(WALL, 2)
    drawn()
    await flushMicrotasks()

    expect(ids()).toEqual(flat)
    expect(drawnInto(ink.id)).not.toEqual([])
    expect(history()).toEqual(steps)
  })

  it('draws it again at a plain ⌘Z then ⇧⌘Z, the history intact', async () => {
    const { ink, wall, steps } = await inkMerged()

    await act('image.undo')
    expect(ids()).toHaveLength(2)
    texturesFromHere()
    await act('image.redo')
    await flushMicrotasks()

    expect(ids()).toHaveLength(1)
    expect(drawnInto(ink.id)).toContain(wall)
    expect(history()).toEqual(steps)
  })

  // One step back lands between the two: Ink there, the wall as it was before the merge.
  it('gives the layers back, each its own pixels, jumped back over the merge alone', async () => {
    const { steps } = await inkMerged()

    expect(canvasSteps.jump(WALL, 1)).toBe('moved')
    drawn()
    await flushMicrotasks()

    expect(ids()).toHaveLength(2)
    expect(history()?.past).toEqual(steps?.past.slice(0, 1))
  })
})

/** The texture a node draws, by id: a built texture carries its own, a view of one its source's. */
function shownBy(node: Placed): number | null {
  // `as`: the double's sprites keep what they draw — a built texture, or a view of one.
  const texture = node.texture as { id?: number; source?: { id?: number } } | null | undefined
  return texture?.id ?? texture?.source?.id ?? null
}

/**
 * Every pass that drew the texture built `id`-th into another one, in order — handed alone, as a
 * copy or a recut is, or inside what the pass drew: which pass, into which texture, and where.
 */
const laidFrom = (id: number) =>
  canvasGpu().passes.flatMap((pass, at) => {
    if (pass.target === id) return []
    if (shownBy(pass.container) === id) return [{ at, into: pass.target, ...pass.at }]
    const found = (nodes: readonly Drawn[]): Drawn | undefined =>
      nodes.length === 0
        ? undefined
        : (nodes.find(node => node.shows === id) ?? found(nodes.flatMap(node => node.inner)))
    const node = found(pass.drawn)
    return node ? [{ at, into: pass.target, x: node.x, y: node.y }] : []
  })

/** A layer added over the wall, and the texture built for its pixels. */
async function added(name: string) {
  const textures = texturesFromHere()
  const { layerId } = (await act('image.addLayer', { name })) as { layerId: string }
  const texture = textures.find(one => one.width === 32 && one.height === 32)
  if (!texture) throw new Error(`no surface built for ${name}`)
  return { layerId, texture }
}

describe('the steps before a merge or a crop, replayed by a jump', () => {
  // Kept from an engine that did not hold the copy yet, the merge's undo had nothing to pour back:
  // Sky's pixels stayed in the copy while Sky came back.
  it('keeps the copy a merge goes into, and pours it back at ⌘Z', async () => {
    const sky = await added('Sky')
    await act('image.duplicateLayer', { layerId: 'layer-1' })
    await act('image.mergeDown', { layerId: sky.layerId })
    const steps = history()

    canvasSteps.jump(WALL, 1)
    drawn()
    texturesFromHere()
    canvasSteps.jump(WALL, 3)
    drawn()
    await flushMicrotasks()
    expect(history()).toEqual(steps)

    // Sky laid into the copy, which was kept just before.
    const [merged] = laidFrom(sky.texture.id)
    if (!merged) throw new Error('Sky was not merged')
    const kept = laidFrom(merged.into).find(one => one.at < merged.at)
    if (!kept) throw new Error('the copy was not kept before the merge')

    texturesFromHere()
    await act('image.undo')
    expect(laidFrom(kept.into).map(one => one.into)).toContain(merged.into)
  })

  // Recut by an engine that did not hold it yet, Ink came back uncropped, at the frame's corner.
  it('recuts a layer added just before a crop where the crop cut it', async () => {
    await act('image.addLayer', { name: 'Ink' })
    await act('image.crop', { x: 8, y: 4, width: 16, height: 16 })
    canvasSteps.jump(WALL, 0)
    drawn()

    texturesFromHere()
    canvasSteps.jump(WALL, 2)
    drawn()
    await flushMicrotasks()

    expect(canvasEntryOf(WALL)?.state.width).toBe(16)
    // The wall and Ink, each recut where the crop cut it — none at the frame's corner.
    const recuts = canvasGpu().passes.flatMap(({ container: { matrix } }) =>
      matrix ? [{ x: matrix.tx, y: matrix.ty }] : [],
    )
    expect(recuts).toEqual([
      { x: -8, y: -4 },
      { x: -8, y: -4 },
    ])
  })
})
