// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { emptyLevel } from '@/model/factory'
import { useEditorStore } from '@/stores/editor'
import {
  closeLevelDocuments,
  editLevel,
  modelDocumentKey,
  parkLevelDocument,
  showLevelDocument,
} from '@/stores/level'
import { frontStepRefusal, historySource } from './historySources'

const HERO = 'Models/Hero/Hero.glb'

afterEach(() => {
  closeLevelDocuments()
  useEditorStore.setState({ mode: 'select' })
  useFrontDocument.setState({ id: null })
})

describe('the history of a model’s Animation mode', () => {
  // Its ⌘Z undoes its retarget corrections alone: the panel lists nothing else, even empty.
  it('stands in front empty, never the scene’s edits underneath', () => {
    const key = modelDocumentKey(HERO)
    parkLevelDocument(key, HERO, emptyLevel('Hero'))
    showLevelDocument(key)
    editLevel('rename', level => ({ ...level, name: 'Renamed' }))
    useFrontDocument.setState({ id: documentId('model', HERO) })
    useEditorStore.setState({ mode: 'animation' })

    expect(() => historySource()).toThrow(/No scene or document/)
    expect(frontStepRefusal('undo')).not.toBeNull()
  })
})
