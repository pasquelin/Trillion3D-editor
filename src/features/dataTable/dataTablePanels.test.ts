import { afterEach, describe, expect, it } from 'vitest'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import {
  enterDocumentView,
  openOfView,
  panelsOffered,
  panelStateOf,
  panelsStore,
} from '@/features/shell/panels'

/** A data table is worked in its own arrangement, the particle system's: Details beside the rows. */
describe('the panels around a data table', () => {
  afterEach(() => useFrontDocument.setState({ id: null }))

  it('brings its own view forward, Details right, the Content Browser below, the left closed', () => {
    useFrontDocument.setState({ id: documentId('dataTable', 'Data/Items.table.json') })
    enterDocumentView()
    const { view } = panelsStore.getState()
    expect(view).toBe('dataTable')
    expect(openOfView(view)).toEqual({
      right: { primary: 'details' },
      bottomLeft: { primary: 'content' },
    })
  })

  it('stands Details in the right column whole, and offers no outliner', () => {
    useFrontDocument.setState({ id: documentId('dataTable', 'Data/Items.table.json') })
    const offered = panelsOffered('select', panelStateOf())
    expect(offered.find(spec => spec.id === 'details')).toMatchObject({
      zone: 'right',
      slot: 'primary',
    })
    expect(offered.some(spec => spec.id === 'outliner')).toBe(false)
  })
})
