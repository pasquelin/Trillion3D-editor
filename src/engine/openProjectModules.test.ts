import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import type { Engine } from './loadEngine'
import { filmCameraAsked, followProjectModules, onProjectModules } from './openProjectModules'

/** The engine's film camera, as far as it is asked for (`loadFilmCamera`). */
const cine = vi.hoisted(() => ({ asked: 0 }))
vi.mock('./loadEngine', async importOriginal => ({
  ...(await importOriginal<typeof import('./loadEngine')>()),
  loadFilmCamera: async () => void (cine.asked += 1),
}))

/** A world as the project's word reaches it, and every word written on it, the editor's or not. */
function fakeWorld() {
  const writes: string[] = []
  const said = (what: string) => (name: string, value?: unknown) =>
    void writes.push(value === undefined ? `${what} ${name}` : `${what} ${name} ${String(value)}`)
  const modules = {
    set: said('page.set'),
    clear: said('page.clear'),
    editor: { set: said('editor.set'), clear: said('editor.clear') },
    list: () => ['sky', 'stats', 'physics'].map(name => ({ name })),
  }
  // `as`: the members the module words read; the rest of a world is never reached.
  const world = { modules, invalidate: vi.fn() } as unknown as Parameters<
    typeof followProjectModules
  >[0]
  return { world, writes }
}

/** The open project, holding `modules` (none: every module on); `as`: its modules alone count. */
const open = (id: string, modules?: Record<string, boolean>) =>
  useProjectStore.setState({ project: { id, modules } as Project })

beforeEach(() => useProjectStore.setState({ project: null }))

describe('a world following the open project’s modules', () => {
  it('takes the project’s word as it is made, and each change of it, until it stops', () => {
    open('first', { physics: false })
    const { world, writes } = fakeWorld()

    const stop = followProjectModules(world)
    open('first', { physics: false, sky: false })
    open('first', undefined)
    stop()
    open('first', { stats: false })

    expect(writes).toEqual([
      'editor.set physics false',
      'editor.set sky false',
      'editor.clear sky',
      'editor.clear physics',
    ])
  })

  // Another project opened, or none: its own word, every module on with none open.
  it('follows another project opened, and the last one closed', () => {
    open('first', { physics: false })
    const { world, writes } = fakeWorld()
    const stop = followProjectModules(world)

    open('second', { sky: false })
    useProjectStore.setState({ project: null })
    stop()

    expect(writes).toEqual([
      'editor.set physics false',
      'editor.set sky false',
      'editor.clear physics',
      'editor.clear sky',
    ])
  })

  // Play's world was made on the project's word: switched back on mid-play, its simulation comes
  // back under the page's word the game wrote, nothing written twice.
  it('writes nothing a world was made with, and clears it once the module comes back', () => {
    open('first', { physics: false })
    const { world, writes } = fakeWorld()

    const stop = followProjectModules(world, { applied: { physics: false } })
    open('first', undefined)
    stop()

    expect(writes).toEqual(['editor.clear physics'])
  })

  // A thumbnail's studio sky is the editor's tool: a project without a sky gets no black shots.
  it('leaves to its stage the modules the stage keeps, following every other', () => {
    open('first', { sky: false, physics: false })
    const { world, writes } = fakeWorld()

    const stop = followProjectModules(world, { keeps: ['sky'] })
    open('first', { sky: false })
    open('first', undefined)
    stop()

    expect(writes).toEqual(['editor.set physics false', 'editor.clear physics'])
  })
})

describe('who hears the open project’s modules', () => {
  // Each write of the project parses it anew: a rename re-synced the whole scene of every view.
  it('is told no update that switches no module', () => {
    open('first', { physics: false })
    const heard = vi.fn()
    const stop = onProjectModules(heard)

    open('first', { physics: false })
    // An on is no word: the same word.
    open('first', { physics: false, sky: true })
    open('first', { sky: false })
    stop()

    expect(heard.mock.calls).toEqual([[{ sky: false }, { physics: false, sky: true }]])
  })
})

describe('the film camera the editor asks the engine for', () => {
  // The engine cannot refuse it by a world's word: a project with the animation off never asks.
  it('is asked while the animation is on, never while the project has it off', async () => {
    cine.asked = 0
    // `as`: the engine is handed on to the fetch, which is counted here.
    const engine = {} as Engine
    open('still', { animation: false })
    await filmCameraAsked(engine)
    expect(cine.asked).toBe(0)

    open('moving', { physics: false })
    await filmCameraAsked(engine)
    expect(cine.asked).toBe(1)
  })
})
