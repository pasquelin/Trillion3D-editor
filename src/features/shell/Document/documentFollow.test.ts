// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { documentsCentre } from '@/testing/documentsCentre-fixtures'
import { documentId, openDocument, openDocumentIds } from '../documents'
import { followDocument, followOpenDocuments } from './documentFollow'

const MATERIAL = 'Materials/Plain.mtlx'
const IMAGE = 'Images/Moss.png'

describe('a file thrown away', () => {
  beforeEach(() => {
    documentsCentre()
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
    const MODEL = 'Models/Hero/Hero.glb'
    const TAB = documentId('model', MODEL)

    beforeEach(() => openDocument('model', MODEL, 'Hero'))

    it('takes its tab with it when its folder goes', () => {
      followOpenDocuments([{ from: 'Models/Hero', to: '.trash/stamp/Models/Hero' }], null, [])

      expect(openDocumentIds()).not.toContain(TAB)
    })

    it('stays open when another model goes', () => {
      followOpenDocuments([{ from: 'Imports/Chest.glb', to: '.trash/stamp/Chest.glb' }], null, [])

      expect(openDocumentIds()).toContain(TAB)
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
    documentsCentre()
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
