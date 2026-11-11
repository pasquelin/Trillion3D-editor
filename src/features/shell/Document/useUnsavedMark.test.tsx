// @vitest-environment jsdom
import { createDockview } from 'dockview-react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { animationGraphPreset } from '@shared/domain/animationPresets'
import { animationGraphDocuments } from '@/features/animation/animationGraphDocuments'
import { DOCUMENT_KIND_SPECS } from '@/features/document/documentKinds'
import { emptyLevel } from '@/model/factory'
import { closeLevel, editLevel, openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { act, renderHook } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { DOCUMENT_KINDS, documentId, openDocument, setDocumentsApi } from '../documents'
import { useUnsavedMark } from './useUnsavedMark'

// Dockview watches its host's size; jsdom has no observer, and nothing here is measured.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const SCENE = 'Scenes/Main.scene.json'
const GRAPH = 'Animations/character.anim.json'

/** A live centre whose tabs draw bare elements: no document's view ever mounts, as behind. */
function centre(): void {
  const dock = createDockview(document.createElement('div'), {
    createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
  })
  setDocumentsApi(dock)
  openDocument('level', SCENE)
  openDocument('animationGraph', GRAPH)
}

beforeEach(() => {
  const graph = JSON.stringify(animationGraphPreset('character'))
  useProjectStore.setState({ fs: memoryFileSystem({ [GRAPH]: graph }), roles: {} })
  centre()
})

afterEach(() => {
  animationGraphDocuments.forget(GRAPH)
  closeLevel()
  setDocumentsApi(null)
})

describe('the mark on a tab', () => {
  // An agent edits a document whose tab it opened behind: its view never wrote anything.
  it('follows a document edited while its view was never drawn', async () => {
    await animationGraphDocuments.ensure(GRAPH)
    const { result } = renderHook(() => useUnsavedMark(documentId('animationGraph', GRAPH)))
    expect(result.current).toBe(false)

    const held = animationGraphDocuments.held(GRAPH).value
    act(() => void animationGraphDocuments.change(GRAPH, { ...held, id: 'edited' }))
    expect(result.current).toBe(true)

    act(() => animationGraphDocuments.forget(GRAPH))
    expect(result.current).toBe(false)
  })

  it('follows the scene held in the level’s tab', () => {
    openLevel(SCENE, emptyLevel('Main'))
    const { result } = renderHook(() => useUnsavedMark('level'))
    expect(result.current).toBe(false)

    act(() => void editLevel('rename', level => ({ ...level, name: 'Edited' })))
    expect(result.current).toBe(true)
  })

  // A kind that tells unsaved work and not when it changes would leave its tab's mark stale.
  it('is told by every kind that holds unsaved work', () => {
    const silent = DOCUMENT_KINDS.filter(kind => {
      const { isDirty, watch } = DOCUMENT_KIND_SPECS[kind]
      return isDirty !== undefined && watch === undefined
    })

    expect(silent).toEqual([])
  })
})
