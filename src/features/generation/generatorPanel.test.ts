import { describe, expect, it } from 'vitest'
import type { ModelFamily } from '@shared/domain/model'
import {
  DOCUMENT_KINDS,
  documentId,
  useFrontDocument,
  type DocumentKind,
} from '@/features/shell/documents'
import { panelsOffered, type PanelState } from '@/features/shell/panels'
import type { EditorMode } from '@/stores/editor'
import { useGeneration } from '@/stores/generation'
import { followDocumentFamily } from './documentFamily'

/** Every view the centre can hold, the three kinds of material file included. */
const VIEWS: readonly PanelState[] = [
  { documentKind: null, materialType: null },
  ...DOCUMENT_KINDS.filter(kind => kind !== 'material').map(kind => ({
    documentKind: kind,
    materialType: null,
  })),
  { documentKind: 'material', materialType: 'material' },
  { documentKind: 'material', materialType: 'function' },
  { documentKind: 'material', materialType: 'instance' },
]

const leftPanels = (state: PanelState) =>
  panelsOffered('select', state)
    .filter(spec => spec.zone === 'left' && spec.slot === 'primary')
    .map(spec => spec.id)

describe('the generator panel', () => {
  // As in AI Desktop Studio, where the generator stands in every space.
  it.each(VIEWS)('is offered in the $documentKind view ($materialType)', state => {
    expect(leftPanels(state)).toContain('generator')
  })

  it('comes after the view’s own panel, which stays the one a half opens on', () => {
    expect(leftPanels({ documentKind: 'level', materialType: null })[0]).toBe('place')
    expect(leftPanels({ documentKind: 'material', materialType: 'material' })[0]).toBe('preview')
    expect(leftPanels({ documentKind: 'material', materialType: 'instance' })[0]).toBe('details')
  })

  it('is offered in the landscape and foliage modes too', () => {
    const modes: readonly EditorMode[] = ['landscape', 'foliage']
    for (const mode of modes) {
      const ids = panelsOffered(mode, { documentKind: 'level', materialType: null }).map(
        spec => spec.id,
      )
      expect(ids).toContain('generator')
    }
  })
})

describe('the family a view generates', () => {
  /** `null`: a view that names none leaves the generator on the family it held. */
  const cases: [DocumentKind | null, ModelFamily | null][] = [
    [null, '3d'],
    ['level', '3d'],
    ['levelSequence', '3d'],
    ['character', '3d'],
    ['material', 'texture'],
    ['image', 'image'],
    ['gui', 'image'],
    ['particleSystem', 'image'],
    ['skybox', 'skybox'],
    ['audio', 'audio'],
    ['code', null],
  ]
  it.each(cases)('%s makes %s', (kind, family) => {
    // From a view that names no family, so that each case is a change of view.
    useFrontDocument.setState({ id: documentId('inputMap', 'Input/play.input.json') })
    useGeneration.getState().setFamily('video')
    const stop = followDocumentFamily()
    useFrontDocument.setState({ id: kind === null ? null : documentId(kind, 'Assets/one') })
    stop()
    expect(useGeneration.getState().family).toBe(family ?? 'video')
  })
})
