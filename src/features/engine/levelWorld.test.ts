import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { SceneViewport } from '@/engine/viewport'
import { setOwnedView, setViewportStatus } from '@/engine/viewportRegistry'
import { emptyLevel } from '@/model/factory'
import { Project } from '@/model/project'
import {
  closeLevel,
  holdLevelCommands,
  openLevel,
  SCENE_DOCUMENT,
  useLevelStore,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ENGINE_ACTIONS } from './actions'
import schemaText from '../../../public/engine/schema.json?raw'

/**
 * What the engine's reads and measures reach while a sequence's stage is the view in front: the
 * sky and the quality are the level's, on the world its own tab draws; a frame's metrics are the
 * view's in front.
 */

const project = () =>
  Project.parse({
    format: 't3d-project',
    version: 1,
    id: 'p',
    name: 'P',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 1,
    template: 'blank',
  })

/** A view of a world named `name`, as far as these actions read it. */
function viewNamed(name: string) {
  const quality = {
    preset: name,
    get: () => 'preset',
    resolution: { mode: 'native' },
    renderSize: null,
    hardware: null,
    levels: () => ({}),
    benchmark: vi.fn(async () => null),
  }
  const world = { quality, renderScale: 1, canvas: { width: 1, height: 1 } }
  // `as`: the members of a view and its world that the sky, quality and metrics reads touch.
  return {
    view: {
      world,
      skyState: () => ({ sky: name }),
      metrics: () => ({ of: name }),
      onRenderSize: () => () => undefined,
    } as unknown as SceneViewport,
    benchmark: quality.benchmark,
  }
}

const scene = viewNamed('scene')
const stage = viewNamed('stage')

beforeAll(() => {
  registerActions(ENGINE_ACTIONS)
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(schemaText)))
})

beforeEach(() => {
  useProjectStore.setState({ project: project(), fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
  // The scene's own tab stands; a sequence's stage, a world of its own, is in front.
  setOwnedView(SCENE_DOCUMENT, 'ready', scene.view)
  setViewportStatus('ready', stage.view)
})

afterEach(() => {
  holdLevelCommands(() => null)
  setOwnedView(SCENE_DOCUMENT, 'closed')
  setViewportStatus('closed')
  closeLevel()
})

describe('the engine’s reads while a sequence’s stage is in front', () => {
  it('reads the sky and the quality the open scene’s world resolved, not the stage’s', async () => {
    expect(await runAction('engine.skyState', {})).toEqual({ ok: true, data: { sky: 'scene' } })
    expect(await runAction('engine.quality', {})).toMatchObject({
      ok: true,
      data: { preset: 'scene' },
    })
  })

  it('measures the machine on the open scene’s world, whose levels the project then takes', async () => {
    await runAction('engine.benchmark', {})

    expect(scene.benchmark).toHaveBeenCalledOnce()
    expect(stage.benchmark).not.toHaveBeenCalled()
  })

  // The level's scope reaches no scene from a stage: refused before the GPU works for nothing, and
  // before the scene's world takes levels the scene's settings would not say.
  it('refuses the level’s scope before measuring anything', async () => {
    scene.benchmark.mockClear()
    holdLevelCommands(() => 'A Level Sequence’s stage is in front')

    expect(await runAction('engine.benchmark', { scope: 'level' })).toMatchObject({ ok: false })
    expect(scene.benchmark).not.toHaveBeenCalled()
  })

  // The stage brought forward during the seconds it measured: the scene's world drew the result
  // already, and its settings did not say auto — the action failed after the GPU's work.
  it('writes the level’s auto once measured, though a stage came to the front meanwhile', async () => {
    holdLevelCommands(() => null)
    scene.benchmark.mockImplementationOnce(async () => {
      holdLevelCommands(() => 'A Level Sequence’s stage is in front')
      return null
    })

    expect(await runAction('engine.benchmark', { scope: 'level' })).toMatchObject({ ok: true })
    expect(useLevelStore.getState().level?.settings.engine?.quality?.preset).toBe('auto')
  })

  // The measured tab closed during the seconds it measured: told done, and nothing was written.
  it('says the level’s auto was not written once the scene measured closed meanwhile', async () => {
    scene.benchmark.mockImplementationOnce(async () => {
      closeLevel()
      return null
    })

    expect(await runAction('engine.benchmark', { scope: 'level' })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/no longer open/),
    })
  })

  // Offered on the stage, they then failed on a view of the level no tab had open.
  it('are offered with the scene’s own view alone: none with no scene open', async () => {
    closeLevel()
    setOwnedView(SCENE_DOCUMENT, 'closed')

    for (const name of ['engine.quality', 'engine.skyState', 'engine.benchmark'])
      expect(await runAction(name, {}), name).toEqual({ ok: false, error: 'No scene is open' })
    expect(stage.benchmark).not.toHaveBeenCalled()
  })

  it('reads the last frame of the view in front', async () => {
    expect(await runAction('engine.metrics', {})).toEqual({ ok: true, data: { of: 'stage' } })
  })
})
