import { describe, expect, it, vi } from 'vitest'
import type { ModuleName } from 'trillion3d'
import {
  applyProjectModules,
  moduleOn,
  withModuleWords,
  type ProjectModules,
} from './projectModules'

/**
 * A world as the project's word reaches it: its engine's modules, and every word written on it —
 * the editor's (`editor.set`, `editor.clear`) and the page's (`set`, `clear`), which it must never
 * write.
 */
function fakeWorld(names: readonly ModuleName[] = ['sky', 'stats', 'physics']) {
  const writes: string[] = []
  const invalidate = vi.fn()
  const said = (what: string) => (name: string, value?: unknown) =>
    void writes.push(value === undefined ? `${what} ${name}` : `${what} ${name} ${String(value)}`)
  const modules = {
    set: said('page.set'),
    clear: said('page.clear'),
    editor: { set: said('editor.set'), clear: said('editor.clear') },
    list: () => names.map(name => ({ name })),
  }
  // `as`: the members the module words read; the rest of a world is never reached.
  const world = { modules, invalidate } as unknown as Parameters<typeof applyProjectModules>[0]
  return { world, writes, invalidate }
}

describe('the project’s word on a module', () => {
  // Every project made before the modules runs as it did: none of them holds a word.
  it('is on when the project says nothing, off only where it holds false', () => {
    expect(moduleOn(undefined, 'physics')).toBe(true)
    expect(moduleOn({}, 'physics')).toBe(true)
    expect(moduleOn({ physics: true }, 'physics')).toBe(true)
    expect(moduleOn({ physics: false }, 'physics')).toBe(false)
    expect(moduleOn({ physics: false }, 'sky')).toBe(true)
  })

  // The one predicate of every surface: one that names no module belongs to none.
  it('leaves on a surface of no module, and hides one of any module switched off', () => {
    expect(moduleOn({ weather: false }, undefined)).toBe(true)
    expect(moduleOn({ weather: false }, 'weather')).toBe(false)
    expect(moduleOn({ weather: true }, 'weather')).toBe(true)
  })

  it('writes an off as false and an on as no word, a newer editor’s names kept', () => {
    const held: ProjectModules = { water: false }

    const off = withModuleWords(held, { physics: false })
    expect(off).toEqual({ water: false, physics: false })
    expect(withModuleWords(off, { physics: true })).toEqual({ water: false })
    expect(withModuleWords({ physics: false }, { physics: true })).toBeUndefined()
  })
})

describe('the project’s word on a world', () => {
  it('is the editor’s: set off where the project switched it off, cleared once back on', () => {
    const { world, writes, invalidate } = fakeWorld()

    applyProjectModules(world, { physics: false })
    applyProjectModules(world, undefined, { physics: false })

    expect(writes).toEqual(['editor.set physics false', 'editor.clear physics'])
    expect(invalidate).toHaveBeenCalledTimes(2)
  })

  // The same word given again — a project saved, another field of it changed — writes nothing.
  it('writes nothing twice, nor on a world nothing was switched off in', () => {
    const { world, writes, invalidate } = fakeWorld()

    applyProjectModules(world, undefined)
    applyProjectModules(world, { physics: true })
    applyProjectModules(world, { physics: false }, { physics: false })

    expect(writes).toEqual([])
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('writes only the module that changed', () => {
    const { world, writes } = fakeWorld()

    applyProjectModules(world, { physics: false, sky: false }, { physics: false })

    expect(writes).toEqual(['editor.set sky false'])
  })

  // A newer editor's project opened here: its module is the project's word, no engine's.
  it('leaves a name the world’s engine does not list to the project', () => {
    const { world, writes } = fakeWorld()

    applyProjectModules(world, { water: false })

    expect(writes).toEqual([])
  })
})
