// First: it doubles Pixi before the actions below pull the engine in.
import { mounted } from '@/engines/canvas/canvasEngineTest-fixtures'
import { afterEach, beforeAll, beforeEach } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { CanvasEngine } from '@/engines/canvas/CanvasEngine'
import type { CanvasTool } from '@/engines/canvas/canvasTool'
import { canvasEntryOf, forgetCanvas, markCanvasReady } from '@/stores/canvases'
import { useCanvasViews } from '@/stores/canvasViews'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { IMAGE_ACTIONS } from './actions'
import { picture } from './canvasHost-fixtures'
import { holdCanvasHost } from './canvasHosts'
import { ensurePicture } from './imageFiles'

/** The picture every such suite works on. */
export const WALL = 'Textures/Wall.png'

type Told = Partial<ConstructorParameters<typeof CanvasEngine>[0]>

/**
 * A picture of `size`² read from its file and held on a real engine — against the Pixi double —
 * around each case of the suite that calls it, with `tool` armed and `told` replacing what the
 * engine tells: the image actions run on it as an agent runs them.
 */
export function pictureOnEngine({
  size = 32,
  tool = 'move',
  told = {},
}: { size?: number; tool?: CanvasTool; told?: Told } = {}) {
  let engine: CanvasEngine | null = null
  let element: HTMLElement | null = null
  let release = (): void => undefined

  beforeAll(() => registerActions(IMAGE_ACTIONS))

  beforeEach(async () => {
    useProjectStore.setState({ fs: memoryFileSystem({ [WALL]: picture(size, size) }), roles: {} })
    await ensurePicture(WALL)
    const entry = canvasEntryOf(WALL)
    if (!entry) throw new Error('not held')
    const harness = await mounted(entry.state, tool, undefined, told)
    const held = harness.engine
    engine = held
    element = harness.host
    release = holdCanvasHost(entry.generation, held)
    markCanvasReady(entry.generation)
  })

  afterEach(() => {
    release()
    engine = null
    element?.remove()
    element = null
    forgetCanvas(WALL)
    useCanvasViews.getState().forget(WALL)
  })

  /** What the tab's hook does on every change of the stack: the engine draws the new one. */
  const drawn = (): void => {
    const state = canvasEntryOf(WALL)?.state
    if (state) engine?.apply(state)
  }

  /** An image action run on the picture as an agent runs it, its answer, then drawn. */
  const act = async (name: string, input: Record<string, unknown> = {}): Promise<unknown> => {
    const result = await runAction(name, { path: WALL, ...input }, 'mcp')
    if (!result.ok) throw new Error(result.error)
    drawn()
    return result.data
  }

  /** The tab's element, which a hand presses and drags on. */
  const tab = (): HTMLElement => {
    if (!element) throw new Error('no engine mounted')
    return element
  }

  return { act, drawn, tab }
}
