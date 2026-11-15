import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { followProjectModules } from './openProjectModules'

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
