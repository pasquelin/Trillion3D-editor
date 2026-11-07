// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

/**
 * The catalogue is read at start-up by MCP and WebMCP, every tool at once; what the heavy actions
 * run (the model compiler's runner, the game) arrives with their first call, out of the entry.
 */

const { loaded, watched } = vi.hoisted(() => {
  const loaded = new Set<string>()
  const watched = (name: string) => async (original: () => Promise<unknown>) => {
    loaded.add(name)
    return original()
  }
  return { loaded, watched }
})

vi.mock('@/features/compile/jobs', watched('compile/jobs'))
vi.mock('@/features/compile/pageCompile', watched('compile/pageCompile'))
vi.mock('@/features/compile/modelSettings', watched('compile/modelSettings'))
vi.mock('@/features/compile/sourceObjects', watched('compile/sourceObjects'))
vi.mock('@/features/compile/modelTarget', watched('compile/modelTarget'))
vi.mock('@/runtime/game', watched('runtime/game'))

describe('the action catalogue', () => {
  it('lists every action with its description and input, its runner left for its first call', async () => {
    const { registerAllActions } = await import('./catalog')
    const { allActions, toolDescriptors } = await import('./registry')
    registerAllActions()
    const names = allActions().map(action => action.name)
    expect(names).toContain('compile.model')
    expect(names).toContain('compile.setObjectSettings')
    expect(names).toContain('play.start')
    expect(toolDescriptors()).toHaveLength(names.length)
    expect([...loaded]).toEqual([])
  })
})
