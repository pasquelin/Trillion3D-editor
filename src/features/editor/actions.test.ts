// @vitest-environment jsdom
import { createDockview, type DockviewApi } from 'dockview-react'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import {
  documentId,
  openDocument,
  setDocumentsApi,
  useFrontDocument,
} from '@/features/shell/documents'
import { useEditorStore } from '@/stores/editor'
import { EDITOR_ACTIONS } from './actions'

// Dockview watches its host's size; jsdom has no observer, and nothing here is measured.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const SCENE = 'Scenes/Main.scene.json'
const MATERIAL = 'Materials/Plain.mtlx'

/** A live centre, its tabs bare elements: the level's tab with a material opened in front of it. */
function centre(): DockviewApi {
  const dock = createDockview(document.createElement('div'), {
    createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
  })
  setDocumentsApi(dock)
  openDocument('level', SCENE)
  openDocument('material', MATERIAL)
  return dock
}

const asAgent = (name: string, input: unknown) => runAction(name, input, 'mcp')
const front = () => useFrontDocument.getState().id

beforeAll(() => registerActions(EDITOR_ACTIONS))

beforeEach(() => {
  useEditorStore.setState({ mode: 'select' })
  centre()
})

describe('a mode of the level’s viewport', () => {
  // Nothing would show it: its panel and its brush live in the level's tab, behind the material.
  it('is refused while another tab is in front, saying how to bring the level forward', async () => {
    const result = await asAgent('editor.setMode', { mode: 'landscape' })

    expect(result).toMatchObject({
      ok: false,
      error: expect.stringMatching(/editor\.showDocument/),
    })
    expect(useEditorStore.getState().mode).toBe('select')
  })

  it('leaves for Select mode whatever is in front', async () => {
    useEditorStore.setState({ mode: 'landscape' })

    await expect(asAgent('editor.setMode', { mode: 'select' })).resolves.toMatchObject({ ok: true })
    expect(useEditorStore.getState().mode).toBe('select')
  })
})

describe('bringing a tab forward', () => {
  it('brings the level’s tab forward, after which its modes are offered', async () => {
    await expect(asAgent('editor.showDocument', { path: 'level' })).resolves.toMatchObject({
      ok: true,
      data: { kind: 'level', path: SCENE },
    })
    expect(front()).toBe('level')

    await expect(asAgent('editor.setMode', { mode: 'landscape' })).resolves.toMatchObject({
      ok: true,
    })
  })

  it('finds a tab by the file it holds, the open scene’s path naming the level’s', async () => {
    await asAgent('editor.showDocument', { path: SCENE })
    expect(front()).toBe('level')

    await asAgent('editor.showDocument', { path: `./${MATERIAL}` })
    expect(front()).toBe(documentId('material', MATERIAL))
  })

  it('refuses a file no tab holds, naming the ones that are open', async () => {
    const result = await asAgent('editor.showDocument', { path: 'Scripts/Game.ts' })

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(MATERIAL) })
    expect(front()).toBe(documentId('material', MATERIAL))
  })
})
