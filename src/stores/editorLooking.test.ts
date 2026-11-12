import { afterEach, describe, expect, it } from 'vitest'
import { NOTHING_ISOLATED } from '@/engines/scene/isolation'
import { NO_HLOD_VIEW, resetLooking, useEditorStore } from '@/stores/editor'
import { emptyLevel } from '@/model/factory'
import {
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  showLevelDocument,
  SCENE_DOCUMENT,
} from '@/stores/level'

afterEach(() =>
  useEditorStore.setState({
    isolation: NOTHING_ISOLATED,
    following: false,
    piloting: null,
    projection: 'perspective',
    hlodView: NO_HLOD_VIEW,
  }),
)

const looking = () => {
  useEditorStore.setState({
    isolation: { only: new Set(['gone']), hidden: new Set(['also gone']) },
    following: true,
    piloting: 'gone',
    projection: 'orthographic',
  })
}

describe('resetLooking', () => {
  // A file read again gives its actors new ids: what named the old ones names nothing.
  it('puts back what names actors, the projection staying as the person set it', () => {
    looking()

    resetLooking()

    const state = useEditorStore.getState()
    expect(state.isolation).toBe(NOTHING_ISOLATED)
    expect([state.following, state.piloting]).toEqual([false, null])
    expect(state.projection).toBe('orthographic')
  })

  it('puts back the projection too for a document just opened', () => {
    looking()

    resetLooking(true)

    expect(useEditorStore.getState().projection).toBe('perspective')
  })

  it('writes nothing when nothing was changed', () => {
    const before = useEditorStore.getState()

    resetLooking(true)

    expect(useEditorStore.getState()).toBe(before)
  })
})

describe('a document read again', () => {
  const MODEL = 'Models/Crate.glb'
  const isolated = () => useEditorStore.getState().isolation !== NOTHING_ISOLATED

  it('puts back what named its actors as it comes to the front, read while parked', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    parkLevelDocument(modelDocumentKey(MODEL), MODEL, emptyLevel('Crate'))
    showLevelDocument(modelDocumentKey(MODEL))
    showLevelDocument(SCENE_DOCUMENT)
    // The model read again behind the scene: its actors' ids are new.
    parkLevelDocument(modelDocumentKey(MODEL), MODEL, emptyLevel('Crate'))
    looking()
    expect(isolated()).toBe(true)
    showLevelDocument(modelDocumentKey(MODEL))
    expect(isolated()).toBe(false)
  })

  it('keeps it on a document only switched to, never read again', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    showLevelDocument(SCENE_DOCUMENT)
    parkLevelDocument(modelDocumentKey(MODEL), MODEL, emptyLevel('Crate'))
    showLevelDocument(modelDocumentKey(MODEL))
    showLevelDocument(SCENE_DOCUMENT)
    // Both seen as they are: going back and forth puts nothing back.
    looking()
    showLevelDocument(modelDocumentKey(MODEL))
    showLevelDocument(SCENE_DOCUMENT)
    expect(isolated()).toBe(true)
  })
})
