import type { DockviewApi } from 'dockview-react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CloseChoice } from '../dialogStore'
import { forgetCanvas } from '@/stores/canvases'
import { SCENE } from '@/testing/documentsCentre-fixtures'
import { paintedPicture } from '@/testing/picture-fixtures'
import { emptyLevel } from '@/model/factory'
import { editLevel, markLevelSaved, openLevel } from '@/stores/level'
import {
  documentId,
  documentOf,
  moveDocumentTab,
  openDocumentIds,
  setDocumentsApi,
  useFrontDocument,
} from '../documents'
import { RefusalForPerson } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { useLogStore } from '@/stores/editor'
import { closeTabAsking, frontSave } from './closeTab'

const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('cancel'))
vi.mock('../dialogStore', () => ({
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

const saveCodeFile = vi.fn((_path: string) => Promise.resolve())
const discardCodeFile = vi.fn((_path: string) => undefined)
/** The scripts whose text has moved from their file. */
const editedScripts = new Set<string>()
vi.mock('@/features/code/codeModels', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/code/codeModels')>()),
  saveCodeFile: (path: string) => saveCodeFile(path),
  discardCodeFile: (path: string) => discardCodeFile(path),
  codeFileIsDirty: (path: string) => editedScripts.has(path),
}))

/** The save actions, run as parts of the close: what they answer, or the refusal they throw. */
const runPart = vi.fn((_name: string, _input: unknown, _source: string): Promise<unknown> =>
  Promise.resolve(null),
)
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  runPart: (name: string, input: unknown, source: string) => runPart(name, input, source),
}))

const closeLevel = vi.fn()
vi.mock('@/stores/level', async importOriginal => ({
  ...(await importOriginal<typeof import('@/stores/level')>()),
  closeLevel: () => closeLevel(),
}))
vi.mock('@/features/play/play', () => ({ stopPlay: () => undefined }))

const SCRIPT = 'Scripts/Spin.ts'

/** Asked by a person, nothing said beforehand: what the tab's cross does. */
function closeAsPerson(id: string) {
  const held = documentOf(id)
  if (!held) throw new Error(`No tab ${id}`)
  return closeTabAsking(id, held.path, 'ui', null)
}

/** The open scene, with an edit its file does not have. */
function editedScene(): void {
  openLevel(SCENE, emptyLevel('Main'))
  editLevel('rename', level => ({ ...level, name: 'Edited' }))
}

/** A centre holding one script tab and the level's, and what closing took off it. */
function centre() {
  const closed: string[] = []
  const panel = (id: string, path: string) => ({
    id,
    title: path.split('/').at(-1),
    params: { path },
    api: { close: () => closed.push(id) },
  })
  const panels = [panel(documentId('code', SCRIPT), SCRIPT), panel('level', SCENE)]
  // A fake with the six members `documents.ts` reads: a live Dockview needs a DOM to mount in.
  const api = {
    panels,
    activePanel: undefined,
    getPanel: (id: string) => panels.find(one => one.id === id),
    onDidActivePanelChange: () => ({ dispose: () => undefined }),
    onDidAddPanel: () => ({ dispose: () => undefined }),
    onDidRemovePanel: () => ({ dispose: () => undefined }),
  } as unknown as DockviewApi
  setDocumentsApi(api)
  return closed
}

beforeEach(() => {
  vi.clearAllMocks()
  editedScripts.clear()
  openLevel(SCENE, emptyLevel('Main'))
})

describe('closing a tab', () => {
  it('closes a clean tab without asking', async () => {
    const closed = centre()

    await expect(closeAsPerson(documentId('code', SCRIPT))).resolves.toEqual({
      closed: { kind: 'code', path: SCRIPT },
    })
    expect(ask).not.toHaveBeenCalled()
    expect(closed).toEqual([documentId('code', SCRIPT)])
  })

  // Escape answers Cancel: closing is the one gesture that throws work away.
  it('keeps the tab when the question is cancelled', async () => {
    const closed = centre()
    editedScripts.add(SCRIPT)

    await expect(closeAsPerson(documentId('code', SCRIPT))).resolves.toEqual({ kept: 'cancel' })
    expect(closed).toEqual([])
    expect(discardCodeFile).not.toHaveBeenCalled()
  })

  it('drops the edits it was told not to save, then closes', async () => {
    const closed = centre()
    editedScripts.add(SCRIPT)
    ask.mockResolvedValueOnce('discard')

    await closeAsPerson(documentId('code', SCRIPT))
    expect(discardCodeFile).toHaveBeenCalledWith(SCRIPT)
    expect(saveCodeFile).not.toHaveBeenCalled()
    expect(closed).toEqual([documentId('code', SCRIPT)])
  })

  // What "Close other tabs" reads to stop: a save that failed is a tab that stays.
  it('keeps the tab when its save fails', async () => {
    const closed = centre()
    editedScene()
    ask.mockResolvedValueOnce('save')
    runPart.mockRejectedValueOnce(new Error('read-only'))

    await expect(closeAsPerson('level')).resolves.toMatchObject({
      kept: 'failed',
      failure: { error: 'read-only', beside: false },
    })
    expect(runPart).toHaveBeenCalledWith('level.save', expect.anything(), 'ui')
    expect(closed).toEqual([])
    expect(closeLevel).not.toHaveBeenCalled()
  })

  // The level's tab IS the open level: it does not outlive its tab.
  it('closes the level with its tab once saved', async () => {
    const closed = centre()
    editedScene()
    ask.mockResolvedValueOnce('save')
    runPart.mockImplementationOnce(async () => {
      markLevelSaved()
      return null
    })

    await expect(closeAsPerson('level')).resolves.toEqual({
      closed: { kind: 'level', path: SCENE },
    })
    expect(closed).toEqual(['level'])
    expect(closeLevel).toHaveBeenCalled()
  })
})

describe('closing a picture whose save moved it', () => {
  const PHOTO = 'Textures/Photo.jpg'
  const PNG = 'Textures/Photo.png'

  /** A centre able to lay a tab down again under a moved file, as `moveDocumentTab` does. */
  function movableCentre() {
    const closed: string[] = []
    type Panel = { id: string; title: string; params: { path: string }; group: object; api: object }
    const panels: Panel[] = []
    const group = { panels, activePanel: undefined }
    const panel = (id: string, path: string): Panel => ({
      id,
      title: path,
      params: { path },
      group,
      api: {
        close: () => {
          closed.push(id)
          panels.splice(
            panels.findIndex(one => one.id === id),
            1,
          )
        },
        setActive: () => undefined,
      },
    })
    panels.push(panel(documentId('image', PHOTO), PHOTO))
    // `as`: the members `documents.ts` reads, the move's `addPanel` among them.
    const api = {
      panels,
      activePanel: undefined,
      getPanel: (id: string) => panels.find(one => one.id === id),
      addPanel: ({ id, params }: { id: string; params: { path: string } }) =>
        panels.push(panel(id, params.path)),
      onDidActivePanelChange: () => ({ dispose: () => undefined }),
      onDidAddPanel: () => ({ dispose: () => undefined }),
      onDidRemovePanel: () => ({ dispose: () => undefined }),
    } as unknown as DockviewApi
    setDocumentsApi(api)
    return closed
  }

  // A stroke its file does not have: what a close asks about.
  beforeEach(() => paintedPicture(PHOTO))
  afterEach(() => forgetCanvas(PHOTO))

  it('closes the tab the save left under the PNG, which would otherwise come back', async () => {
    const closed = movableCentre()
    ask.mockResolvedValueOnce('save')
    // What `image.save` does to a JPEG: a PNG written beside it, its tab moved there, and the
    // path it now lives at answered — which the close goes by.
    runPart.mockImplementationOnce(async () => {
      moveDocumentTab(documentId('image', PHOTO), PNG)
      return { path: PNG, written: true }
    })

    // What it closed is the PNG the save wrote, not the JPEG it was asked about.
    await expect(closeAsPerson(documentId('image', PHOTO))).resolves.toEqual({
      closed: { kind: 'image', path: PNG },
    })

    expect(runPart).toHaveBeenCalledWith('image.save', { path: PHOTO }, 'ui')
    expect(closed).toContain(documentId('image', PNG))
    expect(openDocumentIds()).toEqual([])
  })

  // A tab already held the PNG, so the picture stayed, unsaved: the save answers the source and
  // the PNG it wrote. Nothing closes — neither the source, nor the other document's tab.
  it('keeps the source, naming the PNG, when the save could not move it', async () => {
    const closed = movableCentre()
    ask.mockResolvedValueOnce('save')
    runPart.mockResolvedValueOnce({ path: PHOTO, png: PNG, written: true })

    await expect(closeAsPerson(documentId('image', PHOTO))).resolves.toMatchObject({
      kept: 'failed',
      failure: { error: expect.stringContaining(PNG), beside: true },
    })

    expect(closed).toEqual([])
  })

  // Saved, not failed: the document lives at the PNG now, and its old tab stays.
  it('keeps the old tab, saying where the work went, when the save moved the document without it', async () => {
    const closed = movableCentre()
    ask.mockResolvedValueOnce('save')
    runPart.mockResolvedValueOnce({ path: PNG, written: true })

    await expect(closeAsPerson(documentId('image', PHOTO))).resolves.toMatchObject({
      kept: 'stayed',
      at: PNG,
    })

    expect(closed).toEqual([])
    expect(openDocumentIds()).toEqual([documentId('image', PHOTO)])
  })
})

describe('saving the tab in front', () => {
  // Written, then an edit landed: new work, which the tab's mark shows — not a failed save.
  it('logs no failure when the save wrote and new work came after', async () => {
    centre()
    editedScripts.add(SCRIPT)
    useFrontDocument.setState({ id: documentId('code', SCRIPT) })
    useLogStore.setState({ entries: [] })

    frontSave()?.()
    await vi.waitFor(() => expect(saveCodeFile).toHaveBeenCalledWith(SCRIPT))
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(useLogStore.getState().entries).toEqual([])
  })

  // Told as a leave and an export tell theirs: the save's reason in the person's words, once.
  it('says a save that did not write once, in the words its save gave', async () => {
    centre()
    editedScripts.add(SCRIPT)
    useFrontDocument.setState({ id: documentId('code', SCRIPT) })
    useLogStore.setState({ entries: [] })
    saveCodeFile.mockRejectedValueOnce(new RefusalForPerson('disk full', ['Le disque est plein.']))

    frontSave()?.()
    await vi.waitFor(() => expect(useLogStore.getState().entries).not.toEqual([]))
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(useLogStore.getState().entries).toEqual([
      expect.objectContaining({
        level: 'error',
        source: 'documents',
        text: i18n.t('documents.saveFailed', { path: SCRIPT, error: 'Le disque est plein.' }),
      }),
    ])
  })
})
