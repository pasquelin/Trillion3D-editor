// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import { listeners } from '@/helpers/listeners'
import { createActor, emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import { createModelAnimator } from '@/runtime/animation/modelAnimator'
import {
  closeLevelDocuments,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  SCENE_DOCUMENT,
  showLevelDocument,
} from '@/stores/level'
import { attachViewportAnimation, sequenceViewportModel } from './viewportAnimation'

// No pawn stands at a start: each level is drawn as it is.
vi.mock('@/features/pawn/pawnPreview', () => ({
  previewedLevel: (level: Level) => level,
  onPawnPreview: () => () => undefined,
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
})
