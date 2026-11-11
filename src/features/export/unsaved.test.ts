import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { DEFAULT_CANVAS } from '@/engines/canvas/canvasState'
import { forgetCanvas, holdCanvas } from '@/stores/canvases'
import { paintedPicture } from '@/testing/picture-fixtures'
import { sceneSaveEditedMeanwhile } from '@/testing/scene-fixtures'
import { i18n } from '@/i18n/i18n'
import type { DocumentKind } from '@/features/shell/documents'
import { closeLevel, editLevel, markLevelSaved, openLevel } from '@/stores/level'
import { settleUnsavedBeforeExport } from './unsaved'

/**
 * An export reads the saved files: unsaved work is saved first, left out on purpose, or the
 * export does not happen — asked of a person, said by an agent.
 */

const hooks = vi.hoisted(() => ({
  ask: vi.fn<() => Promise<'save' | 'discard' | 'cancel'>>(),
  save: vi.fn<typeof import('@/features/shell/Document/closeTab').saveDocument>(),
}))

vi.mock('@/features/shell/dialogStore', () => ({ askCloseChoice: hooks.ask }))
vi.mock('@/features/shell/Document/closeTab', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/Document/closeTab')>()),
  saveDocument: hooks.save,
}))

const SCENE = 'Scenes/Main.scene.json'

/** A save that writes: what it saved is held clean, as after ⌘S. */
async function savedClean(
  kind: DocumentKind,
  path: string,
): Promise<{ saved: true; path: string }> {
  if (kind === 'level') markLevelSaved()
  else forgetCanvas(path)
  return { saved: true, path }
}
const SAID = { saveFirst: false, ignoreUnsaved: false }

beforeEach(() => {
  hooks.ask.mockReset()
  hooks.save.mockReset().mockImplementation(savedClean)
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

    // Saved by that Save all: an edit makes it unsaved again for the next two.
    editLevel('rename', level => ({ ...level, name: 'Edited again' }))
    hooks.ask.mockResolvedValueOnce('discard')
    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(true)
    hooks.ask.mockResolvedValueOnce('cancel')
    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(false)
    expect(hooks.save).toHaveBeenCalledTimes(1)
  })

  it('does not happen when a document could not be saved', async () => {
    hooks.save.mockResolvedValue({
      saved: false,
      failure: { document: { kind: 'level', path: 'level' }, error: 'read-only', beside: false },
    })
    await expect(settleUnsavedBeforeExport('mcp', { ...SAID, saveFirst: true })).rejects.toThrow(
      /could not be saved: read-only/,
    )
  })

  // One rule with a close: an edit landing during the save is new work, not a failed save, and
  // what was packaged would be stale.
  it('refuses an agent new work that landed during its save', async () => {
    const { saveDocument } = await vi.importActual<
      typeof import('@/features/shell/Document/closeTab')
    >('@/features/shell/Document/closeTab')
    hooks.save.mockImplementation(saveDocument)
    registerActions([sceneSaveEditedMeanwhile])

    await expect(settleUnsavedBeforeExport('mcp', { ...SAID, saveFirst: true })).rejects.toThrow(
      /Not exported: .*new unsaved work came while it was written/,
    )
  })

  // Saved, the work is read again: what came meanwhile is asked about, never packaged stale.
  it('asks a person again about work that came while Save all wrote', async () => {
    hooks.save.mockImplementationOnce(async (_kind, path) => {
      editLevel('rename', level => ({ ...level, name: 'Again' }))
      return { saved: true, path }
    })
    hooks.ask.mockResolvedValueOnce('save').mockResolvedValueOnce('discard')

    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(true)

    expect(hooks.ask).toHaveBeenCalledTimes(2)
  })

  // The question coming back says why: what Save all wrote took new edits while it was written.
  it('tells a person asked again which work was saved already', async () => {
    hooks.save.mockImplementationOnce(async (_kind, path) => {
      editLevel('rename', level => ({ ...level, name: 'Again' }))
      return { saved: true, path }
    })
    hooks.ask.mockResolvedValueOnce('save').mockResolvedValueOnce('cancel')

    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(false)

    expect(hooks.ask).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.stringContaining(i18n.t('export.unsaved.again', { files: SCENE })),
      expect.anything(),
    )
  })

  // Save all saves what is unsaved once answered: a picture painted while the question was up too.
  it('saves what is unsaved once the person answers Save all', async () => {
    const LATE = 'Textures/Late.png'
    hooks.ask.mockImplementationOnce(async () => {
      paintedPicture(LATE)
      return 'save'
    })

    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(true)

    expect(hooks.save).toHaveBeenCalledWith('level', SCENE, 'menu')
    expect(hooks.save).toHaveBeenCalledWith('image', LATE, 'menu')
    forgetCanvas(LATE)
  })

  it('asks nothing when everything is saved', async () => {
    closeLevel()
    await expect(settleUnsavedBeforeExport('menu', SAID)).resolves.toBe(true)
    expect(hooks.ask).not.toHaveBeenCalled()
  })
})

// A picture past the largest side opens reduced: its file keeps it whole, and ⌘S writes the
// reduced one beside it — an export with it unsaved ships the original, which went unsaid.
describe('an export with a picture opened reduced', () => {
  const PHOTO = 'Textures/Photo.png'

  beforeEach(() => {
    closeLevel()
    holdCanvas(PHOTO, DEFAULT_CANVAS, [], { unsaved: true })
  })

  afterEach(() => forgetCanvas(PHOTO))

  it('tells an agent the export ships the original, its edits going beside it at that size', async () => {
    await expect(settleUnsavedBeforeExport('mcp', SAID)).rejects.toThrow(
      /Photo\.png: they were opened reduced/,
    )
  })

  it('tells a person the same before asking', async () => {
    hooks.ask.mockResolvedValueOnce('cancel')

    await settleUnsavedBeforeExport('menu', SAID)

    expect(hooks.ask).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining(i18n.t('export.unsaved.besideReduced', { files: PHOTO })),
      expect.anything(),
    )
    expect(hooks.ask).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining(i18n.t('export.unsaved.beside', { files: PHOTO })),
      expect.anything(),
    )
  })
})

describe('an export with an edited picture that is not a PNG', () => {
  const PHOTO = 'Textures/Photo.jpg'

  beforeEach(() => {
    closeLevel()
    paintedPicture(PHOTO)
  })

  afterEach(() => forgetCanvas(PHOTO))

  it('tells an agent the export still ships the original, its edits going to a PNG beside it', async () => {
    await expect(settleUnsavedBeforeExport('mcp', SAID)).rejects.toThrow(
      /Photo\.jpg: their format is not written back/,
    )
  })

  // The JPEG is held as its PNG once saved: an edit landing there meanwhile is new work.
  it('refuses an agent new work that landed on the PNG its picture was saved as', async () => {
    const PNG = 'Textures/Photo.png'
    hooks.save.mockImplementationOnce(async () => {
      forgetCanvas(PHOTO)
      paintedPicture(PNG)
      return { saved: true, path: PNG }
    })

    await expect(settleUnsavedBeforeExport('mcp', { ...SAID, saveFirst: true })).rejects.toThrow(
      /Not exported: Textures\/Photo\.png: saved, then new unsaved work came/,
    )
    forgetCanvas(PNG)
  })

  // Each Save all of edits that came meanwhile writes one more file beside: the person is told.
  it('tells a person asked again that Save all writes another file beside', async () => {
    hooks.save.mockImplementationOnce(async (_kind, path) => {
      paintedPicture(path)
      return { saved: true, path }
    })
    hooks.ask.mockResolvedValueOnce('save').mockResolvedValueOnce('cancel')

    await settleUnsavedBeforeExport('menu', SAID)

    expect(hooks.ask).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.stringContaining(i18n.t('export.unsaved.againBeside', { files: PHOTO })),
      expect.anything(),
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
