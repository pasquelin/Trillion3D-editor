// @vitest-environment jsdom
import { createDockview } from 'dockview-react'
import { beforeEach, describe, expect, it } from 'vitest'
import { documentId, openDocument, openDocumentIds, setDocumentsApi } from '../documents'
import { followOpenDocuments } from './documentFollow'

// Dockview watches its host's size; jsdom has no observer, and nothing here is measured.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const MATERIAL = 'Materials/Plain.mtlx'
const IMAGE = 'Images/Moss.png'

describe('a file thrown away', () => {
  beforeEach(() => {
    setDocumentsApi(
      createDockview(document.createElement('div'), {
        createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
      }),
    )
    openDocument('level', 'Scenes/Main.scene.json')
    openDocument('material', MATERIAL)
    openDocument('image', IMAGE)
  })

  it('takes its tab with it', () => {
    followOpenDocuments([{ from: IMAGE, to: `.trash/stamp/${IMAGE}` }], null, [])

    expect(openDocumentIds()).toEqual(['level', documentId('material', MATERIAL)])
  })

  it('takes the tabs of what a folder held', () => {
    followOpenDocuments([{ from: 'Materials', to: '.trash/stamp/Materials' }], null, [])

    expect(openDocumentIds()).toEqual(['level', documentId('image', IMAGE)])
  })

  it('leaves the tab of a file moved elsewhere, under its new path', () => {
    const moved = 'Images/Stones/Moss.png'

    followOpenDocuments([{ from: IMAGE, to: moved }], null, [])

    expect(openDocumentIds()).toContain(documentId('image', moved))
    expect(openDocumentIds()).not.toContain(documentId('image', IMAGE))
  })
})
