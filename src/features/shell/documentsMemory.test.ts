// @vitest-environment jsdom
import { createDockview } from 'dockview-react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readStoredJson } from '@/helpers/storage'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import {
  closePanel,
  documentId,
  openDocument,
  openDocumentIds,
  setDocumentsApi,
  useFrontDocument,
} from './documents'
import { closeTabsOfLeftProject, reopenDocuments } from './documentsMemory'

// Dockview watches its host's size; jsdom has no observer, and nothing here is measured.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const MATERIAL = documentId('material', 'Materials/Plain.mtlx')
const FILES = { 'Materials/Plain.mtlx': '', 'GUI/Hud.ui.json': '' }

// `as`: only its id counts here, and a whole project document would say nothing more.
const project = (id: string) => ({ id }) as Project

describe('a project left', () => {
  let stop = () => {}

  beforeEach(async () => {
    localStorage.clear()
    useProjectStore.setState({ project: project('first') })
    await reopenDocuments('first')
    setDocumentsApi(
      createDockview(document.createElement('div'), {
        createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
      }),
    )
    openDocument('level', 'Scenes/Main.scene.json')
    openDocument('material', 'Materials/Plain.mtlx')
    stop = closeTabsOfLeftProject()
  })

  afterEach(() => {
    stop()
    useProjectStore.setState({ project: null })
  })

  it('takes its file tabs with it and keeps them for its next visit, the level’s tab staying', () => {
    useProjectStore.setState({ project: project('second') })

    expect(openDocumentIds()).toEqual(['level'])
    expect(readStoredJson('trillion3d.openDocuments.first')).toEqual([MATERIAL])
  })

  it('keeps what it remembers when it is left before its tabs came back', async () => {
    useProjectStore.setState({ project: project('third') })
    localStorage.setItem('trillion3d.openDocuments.third', JSON.stringify([MATERIAL]))

    useProjectStore.setState({ project: project('second') })

    expect(readStoredJson('trillion3d.openDocuments.third')).toEqual([MATERIAL])
  })

  it('gives back the tab that was in front, not the last one reopened', async () => {
    localStorage.setItem(
      'trillion3d.openDocuments.fourth',
      JSON.stringify([MATERIAL, documentId('gui', 'GUI/Hud.ui.json')]),
    )
    localStorage.setItem('trillion3d.openDocuments.fourth.front', 'level')
    useProjectStore.setState({ project: project('fourth'), fs: memoryFileSystem(FILES) })

    await reopenDocuments('fourth')

    expect(openDocumentIds()).toEqual(['level', MATERIAL, documentId('gui', 'GUI/Hud.ui.json')])
    expect(useFrontDocument.getState().id).toBe('level')
  })

  it('gives back the very tab in front, beside another view of the same file', async () => {
    const code = documentId('code', 'Materials/Plain.mtlx')
    localStorage.setItem(
      'trillion3d.openDocuments.fifth',
      JSON.stringify([MATERIAL, code, documentId('gui', 'GUI/Hud.ui.json')]),
    )
    localStorage.setItem('trillion3d.openDocuments.fifth.front', code)
    useProjectStore.setState({ project: project('fifth'), fs: memoryFileSystem(FILES) })

    await reopenDocuments('fifth')

    expect(useFrontDocument.getState().id).toBe(code)
  })

  it('brings none of them forward on the way, so none is drawn for nothing', async () => {
    localStorage.setItem('trillion3d.openDocuments.sixth', JSON.stringify([MATERIAL]))
    useProjectStore.setState({ project: project('sixth'), fs: memoryFileSystem(FILES) })
    const front = useFrontDocument.getState().id
    const fronts: (string | null)[] = []
    const stopWatching = useFrontDocument.subscribe(state => fronts.push(state.id))

    await reopenDocuments('sixth')
    stopWatching()

    expect(openDocumentIds()).toContain(MATERIAL)
    expect(fronts.filter(id => id !== front)).toEqual([])
  })

  it('still gives it back when the scene’s own tab comes forward meanwhile', async () => {
    localStorage.setItem('trillion3d.openDocuments.eighth', JSON.stringify([MATERIAL]))
    localStorage.setItem('trillion3d.openDocuments.eighth.front', MATERIAL)
    useProjectStore.setState({ project: project('eighth'), fs: memoryFileSystem(FILES) })
    closePanel('level')

    const reopening = reopenDocuments('eighth')
    openDocument('level', 'Scenes/Main.scene.json')
    await reopening

    expect(useFrontDocument.getState().id).toBe(MATERIAL)
  })

  it('still gives it back when the first tab laid in an empty centre came forward by itself', async () => {
    const hud = documentId('gui', 'GUI/Hud.ui.json')
    localStorage.setItem('trillion3d.openDocuments.ninth', JSON.stringify([MATERIAL, hud]))
    localStorage.setItem('trillion3d.openDocuments.ninth.front', hud)
    useProjectStore.setState({ project: project('ninth'), fs: memoryFileSystem(FILES) })
    closePanel('level')

    await reopenDocuments('ninth')

    expect(useFrontDocument.getState().id).toBe(hud)
  })

  it('leaves a tab the person brought forward meanwhile', async () => {
    const hud = documentId('gui', 'GUI/Hud.ui.json')
    localStorage.setItem('trillion3d.openDocuments.seventh', JSON.stringify([MATERIAL]))
    localStorage.setItem('trillion3d.openDocuments.seventh.front', MATERIAL)
    useProjectStore.setState({ project: project('seventh'), fs: memoryFileSystem(FILES) })

    const reopening = reopenDocuments('seventh')
    openDocument('gui', 'GUI/Hud.ui.json')
    await reopening

    expect(useFrontDocument.getState().id).toBe(hud)
  })

  it('closes them when no project follows', () => {
    useProjectStore.setState({ project: null })

    expect(openDocumentIds()).toEqual(['level'])
  })

  it('leaves them when the same project is opened again', () => {
    useProjectStore.setState({ project: project('first') })

    expect(openDocumentIds()).toEqual(['level', MATERIAL])
  })
})
