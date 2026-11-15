// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
import { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { createPhysicsPreview } from './physicsPreview'

/** The preview's world, as far as the tab's simulation reaches it. */
const stage = vi.hoisted(() => {
  const physics = { enabled: false, paused: true, step: (_frames: number) => {} }
  return {
    physics,
    world: {
      physics,
      scene: { add: () => {}, load: async () => ({}) },
      onFrame: () => () => {},
      invalidate: () => {},
    },
  }
})

vi.mock('@/engine/previewStage', () => ({
  MODEL_LIGHT: {},
  groundFor: () => null,
  previewFloor: () => ({}),
  createPreviewStage: () => ({
    world: stage.world,
    stand: () => {},
    frame: () => {},
    resize: () => {},
  }),
}))
vi.mock('@/runtime/modelLoadHook', () => ({ modelLoaded: () => {} }))

/** A model whose ragdoll the preview makes, and the engine's guides drawn over it. */
function opened() {
  const ragdoll = { mode: 'animated', setAsset: () => {} }
  stage.world.scene.load = async () => ({ ragdoll: async () => ragdoll, destroy: () => {} })
  const guides = { select: () => {}, update: () => {}, hover: () => {} }
  // `as`: the preview asks the engine for its ragdoll guides alone.
  const engine = { helper: { ragdoll: () => guides } } as unknown as Engine
  return createPhysicsPreview(
    engine,
    document.createElement('canvas'),
    'Models/Hero/native/full/manifest.json',
    NO_ASSETS,
    { problem: () => {} },
  )
}

describe('a physics asset’s simulation', () => {
  // The project's off is the editor's word on the world (`applyProjectModules`), over this one.
  it('is the page’s word on the physics, whatever the project says of it', async () => {
    useProjectStore.setState({
      project: Project.parse({
        format: 't3d-project',
        version: 1,
        id: 'ragdoll',
        name: 'Ragdoll',
        description: '',
        startLevel: 'Scenes/Main.scene.json',
        created: 1,
        template: 'blank',
        modules: { physics: false },
      }),
    })
    const preview = opened()
    await preview.ready

    preview.simulate(true)
    expect(stage.physics).toMatchObject({ enabled: true, paused: false })

    stage.physics.enabled = false
    preview.step()
    expect(stage.physics.enabled).toBe(true)
  })
})
