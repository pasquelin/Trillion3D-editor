// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { createDockview } from 'dockview-react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { documentId, openDocument, setDocumentsApi } from '../documents'
import { tabMenuRows } from '@/testing/tabMenu-fixtures'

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

beforeEach(() => {
  deleteEntries.mockReset()
  setDocumentsApi(
    createDockview(document.createElement('div'), {
      createComponent: () => ({ element: document.createElement('div'), init: () => undefined }),
    }),
  )
})

describe('the menu of an image a model carries', () => {
  const IMAGE = 'Models/Crate.glb#images/2.png'
  const imageRow = (key: string) => {
    openDocument('image', IMAGE)
    const found = tabMenuRows(documentId('image', IMAGE)).find(
      one => 'key' in one && one.key === key,
    )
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
