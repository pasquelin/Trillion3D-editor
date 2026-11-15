// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import { createActor, emptyLevel } from '@/model/factory'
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
import { attachViewportEffects } from './viewportEffects'

/** The effects each sync hands the engine's player, by actor id. */
const played = vi.hoisted(() => ({ ids: [] as string[][] }))
vi.mock('@/runtime/particles/effects', () => ({
  readSystems: () => async () => null,
  createEffects: () => ({
    step: () => undefined,
    clear: () => undefined,
    reload: () => undefined,
    syncActors: (shown: readonly { actor: { id: string } }[]) =>
      void played.ids.push(shown.map(one => one.actor.id)),
  }),
}))

afterEach(() => {
  closeLevelDocuments()
  useProjectStore.setState({ project: null })
  played.ids = []
})

/** A viewport of the scene open, each actor standing at a node of its own. */
const sceneView = () => ({
  world: { onFrame: () => () => undefined, invalidate: () => undefined },
  objectOf: () => ({}),
  document: SCENE_DOCUMENT,
})

describe("the viewport's particle effects", () => {
  // A sequence's tab showing the scene in one group, a model edited in the other: the scene's
  // effects were looked for in the model's level, and froze in the sequence's view.
  it('are the view’s own scene’s, parked behind a model edited', async () => {
    const smoke = createActor('particleEffect', { name: 'Smoke' })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [smoke] })
    const model = modelDocumentKey('Models/Crate.glb')
    parkLevelDocument(model, 'Models/Crate.glb', emptyLevel('Crate'))
    showLevelDocument(model)
    const fake = { ...sceneView(), objectOf: (id: string) => (id === smoke.id ? {} : null) }
    // `as`: the members of a viewport its effects read.
    const detach = attachViewportEffects(fake as unknown as Viewport)
    await Promise.resolve()

    expect(played.ids).toEqual([[smoke.id]])
    detach()
  })

  // The world would draw none, and a loop still running would keep asking it for frames.
  it('play none while the project switches the particles off, back with them', async () => {
    const fire = createActor('particleEffect', { name: 'Fire' })
    openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [fire] })
    useProjectStore.setState({ project: projectOfModules({ particles: false }) })
    // `as`: the members of a viewport its effects read.
    const detach = attachViewportEffects(sceneView() as unknown as Viewport)
    await Promise.resolve()
    expect(played.ids).toEqual([])

    useProjectStore.setState({ project: projectOfModules({}) })
    await Promise.resolve()

    expect(played.ids).toEqual([[fire.id]])
    detach()
  })
})
