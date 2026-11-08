// @vitest-environment jsdom
import { createDockview } from 'dockview-react'
import { beforeEach, describe, expect, it } from 'vitest'
import { documentId, openDocument, openDocumentIds, setDocumentsApi } from '../documents'
import { followDocument, followOpenDocuments } from './documentFollow'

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

  describe('a model', () => {
    const MANIFEST = 'Models/Hero/native/full/manifest.json'
    const CHARACTER = documentId('character', MANIFEST)

    beforeEach(() => openDocument('character', MANIFEST, 'Hero'))

    it('takes its character tab with it', () => {
      followOpenDocuments([{ from: 'Models/Hero', to: '.trash/stamp/Models/Hero' }], null, [])

      expect(openDocumentIds()).not.toContain(CHARACTER)
    })

    it('stays open when only the file it was compiled from goes', () => {
      followOpenDocuments([{ from: 'Imports/Chest.glb', to: '.trash/stamp/Chest.glb' }], null, [])

      expect(openDocumentIds()).toContain(CHARACTER)
    })
  })

  it('leaves the tab of a file moved elsewhere, under its new path', () => {
    const moved = 'Images/Stones/Moss.png'

    followOpenDocuments([{ from: IMAGE, to: moved }], null, [])

    expect(openDocumentIds()).toContain(documentId('image', moved))
    expect(openDocumentIds()).not.toContain(documentId('image', IMAGE))
  })
})

describe('one document following its file', () => {
  const PHOTO = 'Images/Photo.jpg'
  const PNG = 'Images/Photo.png'

  beforeEach(() => {
    setDocumentsApi(
      createDockview(document.createElement('div'), {
        createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
      }),
    )
    openDocument('image', PHOTO)
  })

  // A picture saved as a PNG beside it goes there as a renamed one does.
  it('takes its tab to the new path', () => {
    expect(followDocument('image', PHOTO, PNG)).toBe(true)

    expect(openDocumentIds()).toEqual([documentId('image', PNG)])
  })

  it('stays where it is when a tab is already open at the new path', () => {
    openDocument('image', PNG)

    expect(followDocument('image', PHOTO, PNG)).toBe(false)

    expect(openDocumentIds()).toEqual([documentId('image', PHOTO), documentId('image', PNG)])
  })
})
