// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import {
  mounted,
  readsAndWrites,
  texturesFromHere,
} from '@/engines/canvas/canvasEngineTest-fixtures'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { encodePng } from '@shared/domain/png'
import { registerActions, runAction } from '@/core/actions/registry'
import { canvasEntryOf, forgetCanvas, markCanvasReady } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { IMAGE_ACTIONS } from './actions'
import { holdCanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'

/**
 * The transparency lock as an agent meets it: the actions drive a real engine — against the Pixi
 * double — and every write they ask for on a locked layer has its alpha put back.
 */

const WALL = 'Textures/Wall.png'

/** A picture of `width` × `height`, every pixel red. */
function picture(width: number, height: number): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let at = 0; at < pixels.length; at += 4) pixels.set([255, 0, 0, 255], at)
  return new Uint8Array(encodePng({ width, height, pixels }))
}

let engine: Awaited<ReturnType<typeof mounted>>['engine'] | null = null
let releases: (() => void)[] = []

async function act(name: string, input: Record<string, unknown> = {}) {
  const result = await runAction(name, { path: WALL, ...input }, 'mcp')
  if (!result.ok) throw new Error(result.error)
  // What the tab's hook does on every change of the stack: the engine draws the new one.
  const state = canvasEntryOf(WALL)?.state
  if (state) engine?.apply(state)
  return result.data
}

beforeAll(() => registerActions(IMAGE_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem({ [WALL]: picture(64, 64) }), roles: {} })
  await ensurePicture(WALL)
  const entry = canvasEntryOf(WALL)
  if (!entry) throw new Error('not held')
  engine = (await mounted(entry.state, 'move')).engine
  releases.push(holdCanvasHost(entry.generation, engine))
  markCanvasReady(entry.generation)
})

afterEach(() => {
  for (const release of releases) release()
  releases = []
  engine = null
  forgetCanvas(WALL)
  useCanvasViews.getState().forget(WALL)
})

describe('an agent painting a layer whose transparency is locked', () => {
  it('keeps each pixel’s alpha through a stroke, a fill, a blur and a filter', async () => {
    await act('image.setLayer', { locked: { alpha: true } })
    const asks: [string, Record<string, unknown>][] = [
      ['image.paintStroke', { points: [{ x: 20, y: 20 }] }],
      ['image.fill', { color: '#00ff00' }],
      ['image.blurStroke', { points: [{ x: 20, y: 20 }] }],
      ['image.applyFilter', { filter: 'offset', horizontal: 8 }],
    ]

    for (const [name, input] of asks) {
      texturesFromHere()
      await act(name, input)
      const order = readsAndWrites()
      expect(order.filter(kind => kind === 'write').length).toBeGreaterThan(0)
      expect(order.filter(kind => kind === 'alpha').length).toBe(
        order.filter(kind => kind === 'write').length,
      )
    }
  })
})
