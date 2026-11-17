// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import { listeners } from '@/helpers/listeners'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, Level } from '@/model/level'
import { createModelAnimator } from '@/runtime/animation/modelAnimator'
import {
  closeLevelDocuments,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  SCENE_DOCUMENT,
  showLevelDocument,
} from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { projectOfModules } from '@/testing/project-fixtures'
import { attachViewportAnimation, sequenceViewportModel } from './viewportAnimation'

// No avatar stands at a start: each level is drawn as it is.
vi.mock('@/features/avatar/avatarPreview', () => ({
  previewedLevel: (level: Level) => level,
  onAvatarPreview: () => () => undefined,
}))
// An animator per node, told apart by the source a sequence's track plays on.
vi.mock('@/runtime/animation/modelAnimator', () => ({
  loadedIn: () => null,
  createModelAnimator: vi.fn(() => ({
    update: vi.fn(),
    reload: vi.fn(),
    dispose: vi.fn(),
    step: vi.fn(),
    rest: vi.fn(),
    clips: () => null,
    sequenceModel: { tracks: () => null, onBound: () => () => undefined },
  })),
}))

/** The scene's view of one model, `node()` its object, as far as its models' animation reads it. */
function sceneView(statue: { id: string }, node: () => object) {
  const landed = listeners()
  const fake = {
    engine: {},
    world: { onFrame: () => () => undefined, invalidate: () => undefined },
    objectOf: (id: string) => (id === statue.id ? node() : null),
    onLanded: landed.on,
    document: SCENE_DOCUMENT,
  }
  // `as`: the members of a viewport its models' animation reads.
  return { viewport: fake as unknown as Viewport, landed }
}

afterEach(() => closeLevelDocuments())

describe("the viewport's models animated", () => {
  // A manifest compiled again builds a model's node anew, the level unchanged: its animator stepped
  // the model of the old node, destroyed with it, and a sequence's track posed it, not the new one.
  it('start over on a node built in place of theirs, the level unchanged', async () => {
    const statue = createActor('model', { name: 'Statue' })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Test'), actors: [statue] })
    let node = {}
    const { viewport, landed } = sceneView(statue, () => node)
    const detach = attachViewportAnimation(viewport)
    await Promise.resolve()
    const before = sequenceViewportModel(viewport, statue.id)
    expect(before).not.toBeNull()

    node = {}
    landed.emit()
    await Promise.resolve()
    expect(sequenceViewportModel(viewport, statue.id)).not.toBe(before)
    expect(createModelAnimator).toHaveBeenLastCalledWith(statue, node, expect.anything())
    detach()
  })

  // A sequence's tab showing the scene in one group, a model edited in the other: the scene's
  // models were looked for in the model's level, and its Skeletal Animation tracks stopped.
  it('are the view’s own scene’s, parked behind a model edited', async () => {
    const statue = createActor('model', { name: 'Statue' })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [statue] })
    const model = modelDocumentKey('Models/Crate.glb')
    parkLevelDocument(model, 'Models/Crate.glb', emptyLevel('Crate'))
    showLevelDocument(model)
    const node = {}
    const { viewport } = sceneView(statue, () => node)

    const detach = attachViewportAnimation(viewport)
    await Promise.resolve()

    expect(sequenceViewportModel(viewport, statue.id)).not.toBeNull()
    detach()
  })

  // The project's word switched off: no model asks the engine for a mixer — the one made is let
  // go —, and one is made again once the animation is back, the scene kept.
  it('make no animator while the project switches the animation off, the scene kept', async () => {
    const made = createActor('model', { name: 'Walker' })
    const walker: Actor = made.kind === 'model' ? { ...made, animation: { mode: 'graph' } } : made
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [walker] })
    const { viewport } = sceneView(walker, () => ({}))
    const detach = attachViewportAnimation(viewport)
    try {
      await Promise.resolve()
      const animators = vi.mocked(createModelAnimator)
      const before = animators.mock.calls.length
      const first = animators.mock.results.at(-1)?.value

      useProjectStore.setState({ project: projectOfModules({ animation: false }) })
      await Promise.resolve()
      expect(first?.dispose).toHaveBeenCalled()
      expect(animators.mock.calls).toHaveLength(before)
      expect(sequenceViewportModel(viewport, walker.id)).toBeNull()
      expect(walker).toHaveProperty('animation')

      useProjectStore.setState({ project: projectOfModules({}) })
      await Promise.resolve()
      expect(animators.mock.calls).toHaveLength(before + 1)
      expect(animators).toHaveBeenLastCalledWith(walker, expect.anything(), expect.anything())
    } finally {
      detach()
      useProjectStore.setState({ project: null })
    }
  })
})
