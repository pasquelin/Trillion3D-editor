import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { INPUT_MAP_ACTIONS } from '@/features/input/actions'
import { inputMapDocuments } from '@/features/input/inputMapDocuments'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'

/**
 * Text typed into a file's JSON view is the person's until it is read back, whichever family the
 * file is of: an edit made beside that view, or a move along its history, never writes over it.
 */

const PATH = 'Controls/a.input.json'
const MAP = { version: 2, id: 'a', priority: 0, defaultActive: true, actions: [] }
const JUMP = { id: 'jump', kind: 'button', bindings: [{ device: 'keyboard', code: 'Space' }] }

const held = () => inputMapDocuments.held(PATH)
const typed = (priority: number) => JSON.stringify({ ...MAP, priority })
const actionIds = () => held().value.actions.map(action => action.id)

beforeAll(() => registerActions(INPUT_MAP_ACTIONS))

beforeEach(async () => {
  inputMapDocuments.forget(PATH)
  useProjectStore.setState({ fs: memoryFileSystem({ [PATH]: JSON.stringify(MAP) }) })
  await inputMapDocuments.ensure(PATH)
})

describe('an edit beside the JSON view', () => {
  it('keeps the text typed, and lands over it', async () => {
    inputMapDocuments.changeSource(PATH, typed(7))

    const result = await runAction('inputMap.setAction', { path: PATH, ...JUMP }, 'mcp')

    expect(result.ok).toBe(true)
    expect(held().value.priority).toBe(7)
    expect(actionIds()).toEqual(['jump'])
    expect(held().ahead).toBe(false)
  })

  it('takes the text as its own step, one undo behind the edit', async () => {
    inputMapDocuments.changeSource(PATH, typed(7))
    await runAction('inputMap.setAction', { path: PATH, ...JUMP }, 'mcp')

    await runAction('inputMap.undo', { path: PATH }, 'mcp')

    expect(actionIds()).toEqual([])
    expect(held().value.priority).toBe(7)
  })

  it('is refused over a text that does not read, the text left as typed', async () => {
    inputMapDocuments.changeSource(PATH, '{ "version": ')

    const result = await runAction('inputMap.setAction', { path: PATH, ...JUMP }, 'mcp')

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('does not read')
    expect(!result.ok && result.error).toContain('inputMap.set')
    expect(held().source).toBe('{ "version": ')
    expect(held().ahead).toBe(true)
    expect(actionIds()).toEqual([])
  })

  it('replaced whole, takes the place of a text that does not read: an agent is never stuck', async () => {
    inputMapDocuments.changeSource(PATH, '{ "version": ')

    const result = await runAction('inputMap.set', { path: PATH, map: { ...MAP, priority: 9 } })

    expect(result.ok).toBe(true)
    expect(held().value.priority).toBe(9)
    expect(held().ahead).toBe(false)
    expect(held().trouble).toBeNull()
    expect(JSON.parse(held().source)).toMatchObject({ priority: 9 })

    expect((await runAction('inputMap.save', { path: PATH })).ok).toBe(true)
    expect(await runAction('inputMap.undo', { path: PATH })).toEqual({
      ok: true,
      data: { undone: true },
    })
    expect(held().value.priority).toBe(0)
  })

  it('replaced whole with what it holds, still lets go of a text that does not read', async () => {
    inputMapDocuments.changeSource(PATH, '{ "version": ')

    const result = await runAction('inputMap.set', { path: PATH, map: MAP })

    expect(result.ok).toBe(true)
    expect(held().ahead).toBe(false)
    expect(held().trouble).toBeNull()
  })
})

describe('an edit, checked against the format', () => {
  it('leaves the same object what it did not change: a canvas draws only what was edited', async () => {
    await runAction('inputMap.setAction', { path: PATH, ...JUMP }, 'mcp')
    const jump = held().value.actions[0]

    await runAction('inputMap.setAction', { path: PATH, ...JUMP, id: 'run' }, 'mcp')

    expect(actionIds()).toEqual(['jump', 'run'])
    expect(held().value.actions[0]).toBe(jump)
  })

  it('keeps it through a save that has nothing to add', async () => {
    await runAction('inputMap.setAction', { path: PATH, ...JUMP }, 'mcp')
    const { value } = held()

    await runAction('inputMap.save', { path: PATH }, 'mcp')

    expect(held().value).toBe(value)
  })
})

describe('a whole file that could not be written', () => {
  it('is not held as if it were on the disk', async () => {
    inputMapDocuments.forget(PATH)
    const fs = memoryFileSystem({ [PATH]: '{ "version": ' })
    fs.write = () => Promise.reject(new Error('disk full'))
    useProjectStore.setState({ fs })

    const result = await runAction('inputMap.set', { path: PATH, map: MAP }, 'mcp')

    expect(result.ok).toBe(false)
    expect(inputMapDocuments.entryOf(PATH)).toBeNull()
  })
})

describe('a save over a text that does not read', () => {
  it('is refused, naming the way out', async () => {
    inputMapDocuments.changeSource(PATH, '{ "version": ')

    const result = await runAction('inputMap.save', { path: PATH })

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain('inputMap.set')
    expect(held().source).toBe('{ "version": ')
  })

  it('replaced whole, keeps the text typed one undo away', async () => {
    inputMapDocuments.changeSource(PATH, typed(7))

    await runAction('inputMap.set', { path: PATH, map: { ...MAP, priority: 9 } }, 'mcp')
    expect(held().value.priority).toBe(9)

    await runAction('inputMap.undo', { path: PATH }, 'mcp')
    expect(held().value.priority).toBe(7)
  })
})

describe('a move along the history', () => {
  beforeEach(() => runAction('inputMap.setAction', { path: PATH, ...JUMP }, 'mcp'))

  it('leaves what was typed one redo away', async () => {
    inputMapDocuments.changeSource(PATH, typed(7))

    expect(await runAction('inputMap.undo', { path: PATH }, 'mcp')).toEqual({
      ok: true,
      data: { undone: true },
    })
    expect(held().value.priority).toBe(0)

    await runAction('inputMap.redo', { path: PATH }, 'mcp')
    expect(held().value.priority).toBe(7)
  })

  it('keeps what was typed through a redo with nothing to redo', async () => {
    inputMapDocuments.changeSource(PATH, typed(7))

    await runAction('inputMap.redo', { path: PATH }, 'mcp')

    expect(held().value.priority).toBe(7)
  })

  it('does not move over a text that does not read', async () => {
    inputMapDocuments.changeSource(PATH, '{ "version": ')

    expect(await runAction('inputMap.undo', { path: PATH }, 'mcp')).toEqual({
      ok: true,
      data: { undone: false, problem: expect.stringContaining('does not read') },
    })
    expect(held().source).toBe('{ "version": ')
    expect(held().ahead).toBe(true)
    expect(actionIds()).toEqual(['jump'])
  })

  it('jumps past what was typed without losing it', () => {
    inputMapDocuments.changeSource(PATH, typed(7))

    expect(inputMapDocuments.jump(PATH, 0)).toBe(true)
    expect(actionIds()).toEqual([])

    inputMapDocuments.jump(PATH, 2)
    expect(held().value.priority).toBe(7)
  })
})

describe("a family's list", () => {
  // A file is the family's by its whole extension: a plain JSON beside its documents is not one.
  it('names each file of its extension, and no plain JSON beside them', async () => {
    await useProjectStore.getState().fs?.write('Controls/Intro.json', '{}')
    const result = await runAction('inputMap.list', {})

    // `as`: `inputMap.list` answers the path of each control map it lists.
    const listed = result.ok ? (result.data as { maps: { path: string }[] }).maps : []
    expect(listed.map(one => one.path)).toEqual([PATH])
  })
})
