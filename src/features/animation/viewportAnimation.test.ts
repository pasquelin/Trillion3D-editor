// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import { listeners } from '@/helpers/listeners'
import { createActor, emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import { createModelAnimator } from '@/runtime/animation/modelAnimator'
import { attachViewportAnimation, sequenceViewportModel } from './viewportAnimation'

/** The level the view shows, as the test sets it. */
const view = vi.hoisted(() => {
  const shown: { level: Level | null } = { level: null }
  return shown
})

vi.mock('@/features/pawn/pawnPreview', () => ({
  shownLevel: () => view.level,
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

describe("the viewport's models animated", () => {
  // A manifest compiled again builds a model's node anew, the level unchanged: its animator stepped
  // the model of the old node, destroyed with it, and a sequence's track posed it, not the new one.
  it('start over on a node built in place of theirs, the level unchanged', async () => {
    const statue = createActor('model', { name: 'Statue' })
    view.level = { ...emptyLevel('Test'), actors: [statue] }
    let node = {}
    const landed = listeners()
    const fake = {
      engine: {},
      world: { onFrame: () => () => undefined, invalidate: () => undefined },
      objectOf: (id: string) => (id === statue.id ? node : null),
      onLanded: landed.on,
    }
    // `as`: the members of a viewport its models' animation reads.
    const viewport = fake as unknown as Viewport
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
})
