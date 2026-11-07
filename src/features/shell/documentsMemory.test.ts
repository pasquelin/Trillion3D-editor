// @vitest-environment jsdom
import { createDockview } from 'dockview-react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readStoredJson } from '@/helpers/storage'
import type { Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { documentId, openDocument, openDocumentIds, setDocumentsApi } from './documents'
import { closeTabsOfLeftProject, reopenDocuments } from './documentsMemory'

// Dockview watches its host's size; jsdom has no observer, and nothing here is measured.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const MATERIAL = documentId('material', 'Materials/Plain.mtlx')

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

  it('closes them when no project follows', () => {
    useProjectStore.setState({ project: null })

    expect(openDocumentIds()).toEqual(['level'])
  })

  it('leaves them when the same project is opened again', () => {
    useProjectStore.setState({ project: project('first') })

    expect(openDocumentIds()).toEqual(['level', MATERIAL])
  })
})
