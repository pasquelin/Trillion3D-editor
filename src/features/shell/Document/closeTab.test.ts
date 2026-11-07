import type { DockviewApi } from 'dockview-react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionResult } from '@/core/actions/registry'
import type { CloseChoice } from '../dialogStore'
import { documentId, setDocumentsApi } from '../documents'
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
