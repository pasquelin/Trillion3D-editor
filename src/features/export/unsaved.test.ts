import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { paintPixels } from '@/engines/canvas/commands'
import { DEFAULT_CANVAS } from '@/engines/canvas/canvasState'
import { emptyLevel } from '@/model/factory'
import { forgetCanvas, holdCanvas, runCanvasCommand } from '@/stores/canvases'
import { i18n } from '@/i18n/i18n'
import { closeLevel, editLevel, openLevel } from '@/stores/level'
import { settleUnsavedBeforeExport } from './unsaved'

/**
 * An export reads the saved files: unsaved work is saved first, left out on purpose, or the
 * export does not happen — asked of a person, said by an agent.
 */

const hooks = vi.hoisted(() => ({
  ask: vi.fn<() => Promise<'save' | 'discard' | 'cancel'>>(),
  save: vi.fn<(kind: string, path: string, source: string) => Promise<string | null>>(),
}))

vi.mock('@/features/shell/dialogStore', () => ({ askCloseChoice: hooks.ask }))
vi.mock('@/features/shell/Document/closeTab', () => ({ saveDocument: hooks.save }))

const SCENE = 'Scenes/Main.scene.json'
const SAID = { saveFirst: false, ignoreUnsaved: false }

beforeEach(() => {
  hooks.ask.mockReset()
  hooks.save.mockReset().mockImplementation(async (_kind, path) => path)
  openLevel(SCENE, emptyLevel('Main'))
  editLevel('rename', level => ({ ...level, name: 'Renamed' }))
})

afterEach(() => closeLevel())

describe('an export with unsaved documents', () => {
  it('refuses an agent with their list, unless it says to save them or to leave them out', async () => {
    await expect(settleUnsavedBeforeExport('mcp', SAID)).rejects.toThrow(SCENE)
    expect(hooks.save).not.toHaveBeenCalled()

    await expect(settleUnsavedBeforeExport('mcp', { ...SAID, ignoreUnsaved: true })).resolves.toBe(
      true,
    )
    expect(hooks.save).not.toHaveBeenCalled()

    await expect(settleUnsavedBeforeExport('mcp', { ...SAID, saveFirst: true })).resolves.toBe(true)
    expect(hooks.save).toHaveBeenCalledWith('level', SCENE, 'mcp')
    expect(hooks.ask).not.toHaveBeenCalled()
  })

  it('asks a person: Save all saves, Export without saving does not, Cancel stops', async () => {
    hooks.ask.mockResolvedValueOnce('save')
    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(true)
    expect(hooks.ask).toHaveBeenCalledWith(
      i18n.t('export.unsaved.title'),
      expect.stringContaining(SCENE),
      { save: i18n.t('export.unsaved.saveAll'), discard: i18n.t('export.unsaved.exportAnyway') },
    )
    expect(hooks.save).toHaveBeenCalledTimes(1)

    hooks.ask.mockResolvedValueOnce('discard')
    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(true)
    hooks.ask.mockResolvedValueOnce('cancel')
    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(false)
    expect(hooks.save).toHaveBeenCalledTimes(1)
  })

  it('does not happen when a document could not be saved', async () => {
    hooks.save.mockResolvedValue(null)
    await expect(settleUnsavedBeforeExport('mcp', { ...SAID, saveFirst: true })).rejects.toThrow(
      /could not be saved/,
    )
  })

  it('asks nothing when everything is saved', async () => {
    closeLevel()
    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(true)
    expect(hooks.ask).not.toHaveBeenCalled()
  })
})

describe('an export with an edited picture that is not a PNG', () => {
  const PHOTO = 'Textures/Photo.jpg'

  beforeEach(() => {
    closeLevel()
    holdCanvas(PHOTO, DEFAULT_CANVAS, [])
    runCanvasCommand(PHOTO, paintPixels('p', { restore: () => true, lost: () => undefined }))
  })

  afterEach(() => forgetCanvas(PHOTO))

  it('tells an agent the export still ships the original, its edits going to a PNG beside it', async () => {
    await expect(settleUnsavedBeforeExport('mcp', SAID)).rejects.toThrow(
      /Photo\.jpg: their format is not written back/,
    )
  })

  it('tells a person the same before asking', async () => {
    hooks.ask.mockResolvedValueOnce('cancel')

    await settleUnsavedBeforeExport('menu', SAID)

    expect(hooks.ask).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining(i18n.t('export.unsaved.beside', { files: PHOTO })),
      expect.anything(),
    )
  })
})
