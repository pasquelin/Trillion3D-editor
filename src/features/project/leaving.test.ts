import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, registerActions, runAction } from '@/core/actions/registry'
import { newGui } from '@/engines/gui/guiState'
import type { CloseChoice } from '@/features/shell/dialogStore'
import { unsavedDocuments } from '@/features/shell/Document/unsavedDocuments'
import { emptyLevel } from '@/model/factory'
import { i18n } from '@/i18n/i18n'
import { useLogStore } from '@/stores/editor'
import { holdGui, markGuiSaved, runGuiCommand, useGuis } from '@/stores/gui'
import { closeLevel, editLevel, openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { PROJECT_ACTIONS } from './actions'

/**
 * Unsaved work is settled by the actions that replace the project, whoever asked: a person is
 * asked, an agent says what to do or is refused — never dropped because a control forgot to ask.
 */

const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('cancel'))
vi.mock('@/features/shell/dialogStore', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/dialogStore')>()),
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

const closeProject = vi.hoisted(() => vi.fn())
vi.mock('@/project/projects', async importOriginal => ({
  ...(await importOriginal<typeof import('@/project/projects')>()),
  closeProject,
}))

/** What the interface's save was asked to write: it is then held saved. */
const saved = vi.fn((_path: string) => undefined)

registerActions([
  ...PROJECT_ACTIONS,
  defineAction({
    name: 'gui.save',
    title: 'actions.gui.save',
    description: 'Stands for the interface’s save.',
    input: z.object({ path: z.string() }),
    risk: 'files',
    run: ({ path }) => {
      saved(path)
      markGuiSaved(path, {})
    },
  }),
])

const HUD = 'GUI/HUD.ui.json'
const SCENE = 'Scenes/Main.scene.json'

/** An interface held with one edit its file does not have. */
function unsavedHud(): void {
  holdGui(HUD, newGui(), null, {})
  runGuiCommand(HUD, {
    id: 'rename',
    apply: state => ({ ...state, document: { ...state.document, name: 'Edited' } }),
    revert: state => state,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  closeLevel()
  useGuis.setState({ entries: {} })
  useProjectStore.setState({ fs: memoryFileSystem() })
})

describe('closing the project', () => {
  it('asks a person about an unsaved interface, and stays open on Cancel', async () => {
    unsavedHud()

    expect(await runAction('project.close', {}, 'menu')).toEqual({
      ok: true,
      data: { cancelled: true },
    })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(closeProject).not.toHaveBeenCalled()
  })

  it('saves the interface first when the person answers Save', async () => {
    unsavedHud()
    ask.mockResolvedValueOnce('save')

    expect((await runAction('project.close', {}, 'menu')).ok).toBe(true)
    expect(saved).toHaveBeenCalledWith(HUD)
    expect(closeProject).toHaveBeenCalledTimes(1)
  })

  // Work that comes while the person answers is not left behind: it is asked about too.
  it('asks about work that came while the person answered, before leaving', async () => {
    unsavedHud()
    ask.mockImplementationOnce(async () => {
      openLevel(SCENE, emptyLevel('Main'))
      editLevel('rename', level => ({ ...level, name: 'Edited' }))
      return 'save'
    })
    ask.mockResolvedValueOnce('discard')

    expect((await runAction('project.close', {}, 'menu')).ok).toBe(true)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask.mock.calls[1]?.[0]).toContain('Main')
    expect(saved).toHaveBeenCalledWith(HUD)
    expect(unsavedDocuments()).toEqual([])
    expect(closeProject).toHaveBeenCalledTimes(1)
  })

  // The person reads why in their language, once: not the sentence an agent is answered.
  it('tells a person in their words that the interface could not be saved', async () => {
    unsavedHud()
    ask.mockResolvedValueOnce('save')
    saved.mockImplementationOnce(() => {
      throw new Error('read-only')
    })
    useLogStore.setState({ entries: [] })

    expect((await runAction('project.close', {}, 'menu')).ok).toBe(false)
    expect(useLogStore.getState().entries).toMatchObject([
      { level: 'error', text: i18n.t('documents.saveFailed', { path: HUD, error: 'read-only' }) },
    ])
    expect(closeProject).not.toHaveBeenCalled()
  })

  it('refuses an agent that did not say what to do, naming the work', async () => {
    unsavedHud()

    const result = await runAction('project.close', {}, 'mcp')

    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain(HUD)
    expect(ask).not.toHaveBeenCalled()
    expect(closeProject).not.toHaveBeenCalled()
  })

  it('drops the work for an agent that said discardUnsaved, and saves it for saveFirst', async () => {
    unsavedHud()
    expect((await runAction('project.close', { discardUnsaved: true }, 'mcp')).ok).toBe(true)
    expect(unsavedDocuments()).toEqual([])
    expect(saved).not.toHaveBeenCalled()

    unsavedHud()
    expect((await runAction('project.close', { saveFirst: true }, 'mcp')).ok).toBe(true)
    expect(saved).toHaveBeenCalledWith(HUD)
    expect(closeProject).toHaveBeenCalledTimes(2)
  })

  it('closes without asking when nothing is unsaved', async () => {
    expect((await runAction('project.close', {}, 'mcp')).ok).toBe(true)
    expect(ask).not.toHaveBeenCalled()
    expect(closeProject).toHaveBeenCalledTimes(1)
  })
})
