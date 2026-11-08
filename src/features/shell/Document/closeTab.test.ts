import type { DockviewApi } from 'dockview-react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionResult } from '@/core/actions/registry'
import type { CloseChoice } from '../dialogStore'
import { paintPixels } from '@/engines/canvas/commands'
import { DEFAULT_CANVAS } from '@/engines/canvas/canvasState'
import { forgetCanvas, holdCanvas, runCanvasCommand } from '@/stores/canvases'
import { documentId, moveDocumentTab, openDocumentIds, setDocumentsApi } from '../documents'
import { noteModified } from '@/stores/documentModified'
import { closeTabAsking } from './closeTab'

const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('cancel'))
vi.mock('../dialogStore', () => ({
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

const saveCodeFile = vi.fn((_path: string) => Promise.resolve(true))
const discardCodeFile = vi.fn((_path: string) => undefined)
vi.mock('@/features/code/codeModels', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/code/codeModels')>()),
  saveCodeFile: (path: string) => saveCodeFile(path),
  discardCodeFile: (path: string) => discardCodeFile(path),
}))

const runAction = vi.fn((_name: string, _input: unknown, _source: string): Promise<ActionResult> =>
  Promise.resolve({ ok: true, data: null }),
)
vi.mock('@/core/actions/registry', async importOriginal => ({
  ...(await importOriginal<typeof import('@/core/actions/registry')>()),
  runAction: (name: string, input: unknown, source: string) => runAction(name, input, source),
}))

const closeLevel = vi.fn()
vi.mock('@/stores/level', async importOriginal => ({
  ...(await importOriginal<typeof import('@/stores/level')>()),
  closeLevel: () => closeLevel(),
}))
vi.mock('@/features/play/play', () => ({ stopPlay: () => undefined }))

const SCRIPT = 'Scripts/Spin.ts'

/** A centre holding one script tab and the level's, and what closing took off it. */
function centre() {
  const closed: string[] = []
  const panel = (id: string, path: string) => ({
    id,
    title: path.split('/').at(-1),
    params: { path },
    api: { close: () => closed.push(id) },
  })
  const panels = [
    panel(documentId('code', SCRIPT), SCRIPT),
    panel('level', 'Scenes/Main.scene.json'),
  ]
  // A fake with the five members `documents.ts` reads: a live Dockview needs a DOM to mount in.
  const api = {
    panels,
    activePanel: undefined,
    getPanel: (id: string) => panels.find(one => one.id === id),
    onDidActivePanelChange: () => ({ dispose: () => undefined }),
    onDidRemovePanel: () => ({ dispose: () => undefined }),
  } as unknown as DockviewApi
  setDocumentsApi(api)
  return closed
}

beforeEach(() => {
  vi.clearAllMocks()
  noteModified(documentId('code', SCRIPT), false)
  noteModified('level', false)
})

describe('closing a tab', () => {
  it('closes a clean tab without asking', async () => {
    const closed = centre()

    await expect(closeTabAsking(documentId('code', SCRIPT))).resolves.toBe(true)
    expect(ask).not.toHaveBeenCalled()
    expect(closed).toEqual([documentId('code', SCRIPT)])
  })

  // Escape answers Cancel: closing is the one gesture that throws work away.
  it('keeps the tab when the question is cancelled', async () => {
    const closed = centre()
    noteModified(documentId('code', SCRIPT), true)

    await expect(closeTabAsking(documentId('code', SCRIPT))).resolves.toBe(false)
    expect(closed).toEqual([])
    expect(discardCodeFile).not.toHaveBeenCalled()
  })

  it('drops the edits it was told not to save, then closes', async () => {
    const closed = centre()
    noteModified(documentId('code', SCRIPT), true)
    ask.mockResolvedValueOnce('discard')

    await closeTabAsking(documentId('code', SCRIPT))
    expect(discardCodeFile).toHaveBeenCalledWith(SCRIPT)
    expect(saveCodeFile).not.toHaveBeenCalled()
    expect(closed).toEqual([documentId('code', SCRIPT)])
  })

  // What "Close other tabs" reads to stop: a save that failed is a tab that stays.
  it('keeps the tab when its save fails', async () => {
    const closed = centre()
    noteModified('level', true)
    ask.mockResolvedValueOnce('save')
    runAction.mockResolvedValueOnce({ ok: false, error: 'read-only' })

    await expect(closeTabAsking('level')).resolves.toBe(false)
    expect(runAction).toHaveBeenCalledWith('level.save', expect.anything(), 'ui')
    expect(closed).toEqual([])
    expect(closeLevel).not.toHaveBeenCalled()
  })

  // The level's tab IS the open level: it does not outlive its tab.
  it('closes the level with its tab once saved', async () => {
    const closed = centre()
    noteModified('level', true)
    ask.mockResolvedValueOnce('save')

    await expect(closeTabAsking('level')).resolves.toBe(true)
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
      onDidRemovePanel: () => ({ dispose: () => undefined }),
    } as unknown as DockviewApi
    setDocumentsApi(api)
    return closed
  }

  it('closes the tab the save left under the PNG, which would otherwise come back', async () => {
    const closed = movableCentre()
    holdCanvas(PHOTO, DEFAULT_CANVAS, [])
    runCanvasCommand(PHOTO, paintPixels('p', { restore: () => true, lost: () => undefined }))
    noteModified(documentId('image', PHOTO), true)
    ask.mockResolvedValueOnce('save')
    // What `image.save` does to a JPEG: a PNG written beside it, its tab moved there, and the
    // path it now lives at answered — which the close goes by.
    runAction.mockImplementationOnce(async () => {
      moveDocumentTab(documentId('image', PHOTO), PNG)
      return { ok: true, data: { path: PNG, written: true } }
    })

    await expect(closeTabAsking(documentId('image', PHOTO))).resolves.toBe(true)

    expect(runAction).toHaveBeenCalledWith('image.save', { path: PHOTO }, 'ui')
    expect(closed).toContain(documentId('image', PNG))
    expect(openDocumentIds()).toEqual([])
    forgetCanvas(PHOTO)
  })

  // A tab already held the PNG, so the picture stayed: the save answers the source, whose tab
  // closes — never the other document's tab standing on the PNG.
  it('closes the source when the save could not move it, and no other tab', async () => {
    const closed = movableCentre()
    noteModified(documentId('image', PHOTO), true)
    ask.mockResolvedValueOnce('save')
    runAction.mockResolvedValueOnce({ ok: true, data: { path: PHOTO, written: true } })

    await expect(closeTabAsking(documentId('image', PHOTO))).resolves.toBe(true)

    expect(closed).toEqual([documentId('image', PHOTO)])
  })

  it('answers false when the save moved the document but its tab stayed open', async () => {
    const closed = movableCentre()
    noteModified(documentId('image', PHOTO), true)
    ask.mockResolvedValueOnce('save')
    runAction.mockResolvedValueOnce({ ok: true, data: { path: PNG, written: true } })

    await expect(closeTabAsking(documentId('image', PHOTO))).resolves.toBe(false)

    expect(closed).toEqual([])
    expect(openDocumentIds()).toEqual([documentId('image', PHOTO)])
  })
})
