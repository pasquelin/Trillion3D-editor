import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import type { CloseChoice } from '@/features/shell/dialogStore'
import { emptyLevel, meshActor } from '@/model/factory'
import { editLevel, isLevelDirty, openLevel, useLevelStore } from '@/stores/level'
import { projectFs, useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { FILE_READ_ACTIONS } from '@/features/content/fileReadActions'
import { i18n } from '@/i18n/i18n'
import { useLogStore } from '@/stores/editor'
import { LEVEL_ACTIONS } from './actions'

/**
 * A scene's unsaved work is settled only once what replaces it is known to open: a missing or
 * invalid file, or a name that is taken, leaves that work where it is, even after « Don't save ».
 */

const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('discard'))
vi.mock('@/features/shell/dialogStore', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/dialogStore')>()),
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

const MAIN = 'Scenes/Main.scene.json'
const OTHER = 'Scenes/Other.scene.json'
const actors = () => useLevelStore.getState().level?.actors.length

beforeAll(() => registerActions(LEVEL_ACTIONS))

beforeEach(() => {
  vi.clearAllMocks()
  ask.mockResolvedValue('discard')
  useProjectStore.setState({
    fs: memoryFileSystem({
      [MAIN]: JSON.stringify(emptyLevel('Main')),
      [OTHER]: JSON.stringify(emptyLevel('Other')),
      'Scenes/Broken.scene.json': '{ "not": "a scene" }',
    }),
  })
  openLevel(MAIN, emptyLevel('Main'))
  editLevel('add', level => ({ ...level, actors: [meshActor('box', 'Kept')] }))
})

describe('level.open', () => {
  it.each([
    ['missing', 'Scenes/Gone.scene.json'],
    ['invalid', 'Scenes/Broken.scene.json'],
  ])('leaves the work where it is when the file is %s, without asking', async (_why, path) => {
    const result = await runAction('level.open', { path }, 'menu')

    expect(result.ok).toBe(false)
    expect(ask).not.toHaveBeenCalled()
    expect(useLevelStore.getState().path).toBe(MAIN)
    expect(actors()).toBe(1)
    expect(isLevelDirty(useLevelStore.getState())).toBe(true)
  })

  it('keeps an agent’s work too, though it said discardUnsaved', async () => {
    const result = await runAction(
      'level.open',
      { path: 'Scenes/Gone.scene.json', discardUnsaved: true },
      'mcp',
    )

    expect(result.ok).toBe(false)
    expect(actors()).toBe(1)
    expect(isLevelDirty(useLevelStore.getState())).toBe(true)
  })

  it('stays on the scene when the person cancels', async () => {
    ask.mockResolvedValue('cancel')

    expect(await runAction('level.open', { path: OTHER }, 'menu')).toEqual({
      ok: true,
      data: { cancelled: true },
    })
    expect(useLevelStore.getState().path).toBe(MAIN)
  })

  it('opens the other scene once the work is dropped', async () => {
    expect((await runAction('level.open', { path: OTHER }, 'menu')).ok).toBe(true)

    expect(ask).toHaveBeenCalledTimes(1)
    expect(useLevelStore.getState().path).toBe(OTHER)
    expect(actors()).toBe(0)
  })

  // Read before the question, that file would be the one the person has just saved over.
  it('opens what a Save has just written when it reopens the same scene', async () => {
    ask.mockResolvedValue('save')

    expect((await runAction('level.open', { path: MAIN }, 'menu')).ok).toBe(true)

    expect(actors()).toBe(1)
    expect(isLevelDirty(useLevelStore.getState())).toBe(false)
  })
})

// A part's refusal keeps its lines for the person: files.open runs level.open, whose save failed.
describe('files.open of a scene', () => {
  beforeAll(() => registerActions(FILE_READ_ACTIONS))

  it('tells a person in their words that the open scene could not be saved', async () => {
    ask.mockResolvedValue('save')
    vi.spyOn(projectFs(), 'write').mockRejectedValueOnce(new Error('read-only'))
    useLogStore.setState({ entries: [] })

    expect((await runAction('files.open', { path: OTHER }, 'menu')).ok).toBe(false)

    expect(useLogStore.getState().entries).toMatchObject([
      {
        level: 'error',
        text: i18n.t('documents.saveFailed', { path: MAIN, error: 'read-only' }),
      },
    ])
    expect(useLevelStore.getState().path).toBe(MAIN)
  })
})

describe('level.create', () => {
  it('leaves the work where it is when the name is taken, without asking', async () => {
    const result = await runAction('level.create', { name: 'Other' }, 'menu')

    expect(result.ok).toBe(false)
    expect(ask).not.toHaveBeenCalled()
    expect(useLevelStore.getState().path).toBe(MAIN)
    expect(actors()).toBe(1)
    expect(isLevelDirty(useLevelStore.getState())).toBe(true)
  })

  it('leaves the work where it is when the template does not exist', async () => {
    const result = await runAction(
      'level.create',
      { name: 'Fresh', template: 'nope', discardUnsaved: true },
      'mcp',
    )

    expect(result.ok).toBe(false)
    expect(actors()).toBe(1)
    expect(isLevelDirty(useLevelStore.getState())).toBe(true)
  })

  it('writes nothing when the person cancels', async () => {
    ask.mockResolvedValue('cancel')

    expect(await runAction('level.create', { name: 'Fresh' }, 'menu')).toEqual({
      ok: true,
      data: { cancelled: true },
    })
    expect(await projectFs().stat('Scenes/Fresh.scene.json')).toBeNull()
    expect(useLevelStore.getState().path).toBe(MAIN)
  })

  it('makes and opens the scene once the work is settled', async () => {
    const result = await runAction('level.create', { name: 'Fresh' }, 'menu')

    expect(result).toEqual({ ok: true, data: { path: 'Scenes/Fresh.scene.json' } })
    expect(useLevelStore.getState().path).toBe('Scenes/Fresh.scene.json')
    expect(await readJson(projectFs(), 'Scenes/Fresh.scene.json')).toMatchObject({ name: 'Fresh' })
  })

  it('asks nothing for a scene it does not open', async () => {
    const result = await runAction('level.create', { name: 'Beside', open: false }, 'menu')

    expect(result.ok).toBe(true)
    expect(ask).not.toHaveBeenCalled()
    expect(useLevelStore.getState().path).toBe(MAIN)
    expect(actors()).toBe(1)
  })
})
