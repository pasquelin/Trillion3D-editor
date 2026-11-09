// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest'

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

// Every action's module loaded at once: a few seconds alone, past the default 10 s of a hook
// when the whole suite loads the machine — given its own time, never a timeout under load.
beforeAll(async () => {
  const { registerAllActions } = await import('./catalog')
  registerAllActions()
}, 60_000)

describe('the action catalogue', () => {
  it('lists every action with its description and input, its runner left for its first call', async () => {
    const { allActions, toolDescriptors } = await import('./registry')
    const names = allActions().map(action => action.name)
    expect(names).toContain('compile.model')
    expect(names).toContain('compile.setObjectSettings')
    expect(names).toContain('play.start')
    expect(toolDescriptors()).toHaveLength(names.length)
    expect([...loaded]).toEqual([])
  })

  // `LeavingAnswer`'s rule, and `UnsavedAnswer`'s: what can save or drop unsaved work never says it
  // only reads or edits.
  it('rates every action that settles unsaved work at least files', async () => {
    const { actionNamed, toolDescriptors } = await import('./registry')
    const settling = toolDescriptors().filter(
      tool => 'saveFirst' in Object(tool.inputSchema.properties),
    )
    expect(settling.map(tool => tool.action)).toEqual(
      expect.arrayContaining(['editor.closeDocument', 'project.close', 'export.game']),
    )
    const light = settling.filter(tool => {
      const risk = actionNamed(tool.action)?.risk
      return risk === 'read' || risk === 'edit'
    })
    expect(light.map(tool => tool.action)).toEqual([])
  })
})
