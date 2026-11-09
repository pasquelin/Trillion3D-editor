// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { createDockview } from 'dockview-react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TFunction } from 'i18next'
import { patchView, useCharacterViews } from '@/features/character/characterDocs'
import { documentId, openDocument, setDocumentsApi } from '../documents'
import { documentTabMenuRows } from './documentTabMenu'

const { deleteEntries } = vi.hoisted(() => ({ deleteEntries: vi.fn() }))

vi.mock('@/features/content/contentCommands', async original => ({
  ...(await original<typeof import('@/features/content/contentCommands')>()),
  deleteEntries,
}))

// Dockview watches its host's size; jsdom has no observer, and nothing here is measured.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const MANIFEST = 'Models/Hero/native/full/manifest.json'
// `as`: the rows only hand their keys on, and a key is enough to read which is which.
const t = ((key: string) => key) as unknown as TFunction

const rows = () =>
  documentTabMenuRows({
    documentId: documentId('character', MANIFEST),
    t,
    onRename: () => {},
  })
const row = (key: string) => {
  const found = rows().find(one => 'key' in one && one.key === key)
  if (!found) throw new Error(`no row ${key}`)
  return found
}

const hasAnimationRow = () => rows().some(one => 'key' in one && one.key === 'animation')

beforeEach(() => {
  deleteEntries.mockReset()
  useCharacterViews.setState({ views: {} })
  setDocumentsApi(
    createDockview(document.createElement('div'), {
      createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
    }),
  )
  openDocument('character', MANIFEST, 'Hero')
})

describe('the menu of a character tab', () => {
  it('throws the whole model away, not its manifest', () => {
    const remove = row('delete')
    if (!('onSelect' in remove) || !remove.onSelect) throw new Error('no gesture')

    remove.onSelect(() => {})

    expect(deleteEntries).toHaveBeenCalledWith(['Models/Hero'])
  })

  it('offers the Animation window to a model that can play something', () => {
    patchView(MANIFEST, { rigged: false, ownClips: [{ name: 'Open', duration: 1 }] })

    expect(hasAnimationRow()).toBe(true)
  })

  it.each([
    ['until the model has come', {}],
    ['when it could not load', { worldFailed: true }],
    ['when it has nothing to play', { rigged: false, ownClips: [] }],
  ])('offers no Animation row %s', (_when, view) => {
    patchView(MANIFEST, view)

    expect(hasAnimationRow()).toBe(false)
  })
})

describe('the menu of an image a model carries', () => {
  const IMAGE = 'Models/Crate.glb#images/2.png'
  const imageRow = (key: string) => {
    openDocument('image', IMAGE)
    const found = documentTabMenuRows({
      documentId: documentId('image', IMAGE),
      t,
      onRename: () => {},
    }).find(one => one.key === key)
    if (!found) throw new Error(`no row ${key}`)
    return found
  }

  it('neither renames nor trashes it, and says the model is the file to name or trash', () => {
    expect(imageRow('rename')).toMatchObject({ disabled: true })
    expect(imageRow('delete')).toMatchObject({ disabled: true })
    expect(JSON.stringify(imageRow('rename').tip)).toContain('documents.renameModelImage')
    expect(JSON.stringify(imageRow('delete').tip)).toContain('documents.deleteModelImage')
  })
})
