import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore } from '@/stores/project'
import { EFFECTS_MODULE, projectOfModules } from '@/testing/project-fixtures'
import { followProjectModules } from './openProjectModules'
import { applyProjectModules } from './projectModules'

/**
 * A module whose world keeps some of its parts while the project switches it off: the editing
 * view's selection outline, drawn by the engine's effects, kept; the project's bloom, depth of
 * field and motion blur gone; a game's world, which keeps none, off whole. The engine's `effects`
 * module is named, with its parts, before the engine lists it.
 */

/** What the editing view writes for the effects while the project switches them off. */
const OUTLINE_KEPT = { bloom: false, depthOfField: false, motionBlur: false }

/** A world listing the effects and the physics, and every editor's word written on it. */
function fakeWorld() {
  const words: [string, unknown][] = []
  const modules = {
    editor: {
      set: (name: string, value: unknown) => void words.push([name, value]),
      clear: (name: string) => void words.push([name, 'cleared']),
    },
    list: () => [EFFECTS_MODULE, { name: 'physics', parts: [] }],
  }
  // `as`: the members the module words read; the rest of a world is never reached.
  const world = { modules, invalidate: vi.fn() } as unknown as Parameters<
    typeof applyProjectModules
  >[0]
  return { world, words }
}

/** The open project, holding `modules` (`{}`: every module on). */
const open = (modules: Record<string, boolean>): void =>
  useProjectStore.setState({ project: projectOfModules(modules) })

beforeEach(() => useProjectStore.setState({ project: null }))

describe('a world that keeps parts of a module the project switches off', () => {
  // The game, played or exported, follows the project's word whole: no effect asked of it.
  it('is off whole where the world keeps none of it', () => {
    const { world, words } = fakeWorld()

    applyProjectModules(world, { effects: false })

    expect(words).toEqual([['effects', false]])
  })

  it('keeps the outline the editing view draws its selection with, the rest off', () => {
    open({ effects: false, physics: false })
    const { world, words } = fakeWorld()

    const stop = followProjectModules(world, { keepsParts: { effects: ['outline'] } })
    open({})
    stop()

    expect(words).toEqual([
      ['effects', OUTLINE_KEPT],
      ['physics', false],
      ['effects', 'cleared'],
      ['physics', 'cleared'],
    ])
  })

  // A part the module does not list keeps nothing: the module is off, as for any other world.
  it('is off whole where the module lists none of the parts kept', () => {
    const { world, words } = fakeWorld()

    applyProjectModules(world, { physics: false }, undefined, { physics: ['outline'] })

    expect(words).toEqual([['physics', false]])
  })
})
