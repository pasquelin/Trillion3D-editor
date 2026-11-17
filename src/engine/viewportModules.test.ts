// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { PAINTED_SKIES } from '@/stores/livePictures'
import { useProjectStore } from '@/stores/project'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine } from '@/testing/engine-fixtures'
import { EFFECTS_MODULE, parsedProject } from '@/testing/project-fixtures'
import type { Engine } from './loadEngine'
import { createViewport, type SceneViewport, type ViewportEvents } from './viewport'

/**
 * The editing view while the project switches the effects off: the engine is asked to keep the
 * outline the view draws its selection with — the editor's instrument, never the project's — and
 * to draw none of the project's bloom, depth of field and motion blur. The engine's `effects`
 * module is named, with its parts, before the engine lists it.
 */

const EVENTS: ViewportEvents = {
  onPick: () => undefined,
  onMove: () => undefined,
  heldAxes: () => [],
  onMarquee: () => undefined,
  onMarqueeSelect: () => undefined,
  onDuplicateDrag: () => undefined,
  watchSky: () => () => undefined,
  paintedSkies: PAINTED_SKIES,
  watchFiles: () => () => undefined,
  avatar: false,
  model: false,
  document: 'level',
}

/**
 * The engine's own runtime, whose worlds list the effects beside their own modules: every editor's
 * word written on one of them heard (`words`), none of them reaching the engine.
 */
function effectsEngine() {
  const words: [string, unknown][] = []
  const createWorld = (...given: Parameters<Engine['createWorld']>) => {
    const world = testEngine.createWorld(...given)
    const listed = world.modules.list()
    // The pinned engine lists the effects module from its 10-module version on: added only where
    // it is not listed, so the view hears one module of that name.
    const effects = listed.some(module => module.name === EFFECTS_MODULE.name)
    vi.spyOn(world.modules, 'list').mockReturnValue(effects ? listed : [...listed, EFFECTS_MODULE])
    vi.spyOn(world.modules.editor, 'set').mockImplementation(
      (name, value) => void words.push([name, value]),
    )
    return world
  }
  // `as`: the engine's module with its worlds' modules heard; every other member read through it.
  const engine = Object.create(testEngine, { createWorld: { value: createWorld } }) as Engine
  return { engine, words }
}

/** The open project, holding `modules`. */
function open(modules: Record<string, boolean>): void {
  useProjectStore.setState({ project: parsedProject(modules) })
}

beforeAll(() => {
  // jsdom measures nothing: the quad layout watches its canvas all the same.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

let scene: SceneViewport | null = null

afterEach(() => {
  scene?.dispose()
  scene = null
  useProjectStore.setState({ project: null })
  document.body.replaceChildren()
})

describe('the editing view while the project switches the effects off', () => {
  it('keeps the outline of its selection, the project’s bloom, focus and motion blur off', () => {
    open({ effects: false })
    const { engine, words } = effectsEngine()
    // A canvas of the page, inside what holds it: what a tab's view mounts on.
    const holder = document.createElement('div')
    const canvas = document.createElement('canvas')
    holder.append(canvas)
    document.body.append(holder)

    scene = createViewport(engine, canvas, NO_ASSETS, EVENTS)

    expect(words).toEqual([['effects', { bloom: false, depthOfField: false, motionBlur: false }]])
  })
})

describe('the editing view while the project switches its guides and the machine measure off', () => {
  it('keeps both: the handles, the guides and the Auto quality are the editor’s own tools', () => {
    open({ guides: false, benchmark: false, effects: false })
    const { engine, words } = effectsEngine()
    const holder = document.createElement('div')
    const canvas = document.createElement('canvas')
    holder.append(canvas)
    document.body.append(holder)

    scene = createViewport(engine, canvas, NO_ASSETS, EVENTS)

    expect(words.map(([name]) => name)).toEqual(['effects'])
  })
})
