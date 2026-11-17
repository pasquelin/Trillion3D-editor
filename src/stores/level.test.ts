import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import {
  aimAtActors,
  aimAtLevel,
  closeLevelDocument,
  closeLevelDocuments,
  editLevel,
  editLevelDocument,
  isDocumentDirty,
  isLevelDirty,
  levelDocumentState,
  markLevelSaved,
  modelDocumentKey,
  moveLevelDocument,
  openLevel,
  openPiecePaths,
  parkLevelDocument,
  avatarDocumentKey,
  rebaseLevel,
  revertLevel,
  SCENE_DOCUMENT,
  scenePathOf,
  showLevelDocument,
  undoLevel,
  useLevelStore,
  writeLevelDocument,
} from './level'

const rename = (name: string) => editLevel('rename', level => ({ ...level, name }))
const MODEL = 'Models/Car.glb'

describe('the open level', () => {
  // Saved, undone, then edited again: the step it was saved on is gone from the history.
  it('goes back to what it last saved even when its history no longer reaches it', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    rename('Saved')
    markLevelSaved()
    undoLevel()
    rename('Edited')

    revertLevel()

    const state = useLevelStore.getState()
    expect(state.level?.name).toBe('Saved')
    expect(isLevelDirty(state)).toBe(false)
  })

  it('goes back to the file it opened on, when nothing was ever saved', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    rename('Edited')

    revertLevel()

    expect(useLevelStore.getState().level?.name).toBe('Main')
  })

  it('goes back to the last save, not the one before', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    rename('First')
    markLevelSaved()
    rename('Second')
    markLevelSaved()
    rename('Edited')

    revertLevel()

    expect(useLevelStore.getState().level?.name).toBe('Second')
  })

  // Its own file wrote it in the meantime: « Don't save » drops the edits, not that.
  it('keeps what came in from outside, dirty or not', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    rename('Edited')
    const FROM_OUTSIDE = ['GUI/HUD.ui.json']
    rebaseLevel('asset', level => ({
      ...level,
      settings: { ...level.settings, gui: FROM_OUTSIDE },
    }))

    revertLevel()

    const state = useLevelStore.getState()
    expect(state.level?.name).toBe('Main')
    expect(state.level?.settings.gui).toEqual(FROM_OUTSIDE)
  })

  // An edit brought the same before it came: neither ⌘Z nor « Don't save » may take it back.
  it.each([
    ['an undo', undoLevel],
    ['« Don’t save »', revertLevel],
  ])('keeps what came in from outside that an edit had brought already, through %s', (_, back) => {
    const FROM_OUTSIDE = ['GUI/HUD.ui.json']
    const withGui = (level: Level): Level =>
      level.settings.gui === FROM_OUTSIDE
        ? level
        : { ...level, settings: { ...level.settings, gui: FROM_OUTSIDE } }
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    editLevel('gui', withGui)
    rebaseLevel('asset', withGui)

    back()

    expect(useLevelStore.getState().level?.settings.gui).toEqual(FROM_OUTSIDE)
  })

  it('goes back to what another scene opened on, not what the last one held', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    rename('Edited')
    openLevel('Scenes/Other.scene.json', emptyLevel('Other'))
    rename('Other edited')

    revertLevel()

    expect(useLevelStore.getState().level?.name).toBe('Other')
  })

  it('does not change what it would go back to while an edit is dragged', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    rename('Saved')
    markLevelSaved()
    rename('Edited')
    undoLevel()
    rename('Edited again')

    revertLevel()

    expect(useLevelStore.getState().level?.name).toBe('Saved')
  })
})

describe('what a drop that lands later is aimed at', () => {
  const withActors = (...ids: string[]) =>
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: ids.map(id => ({ ...createActor('mesh'), id })),
    })

  it('holds while its level is open and every actor it fell on is still in it', () => {
    withActors('a', 'b')
    const aimed = aimAtActors(aimAtLevel(), ['a', 'b'])

    expect(aimed()).toBe(true)
    editLevel('remove', level => ({ ...level, actors: level.actors.slice(0, 1) }))
    expect(aimed()).toBe(false)
  })

  it('lets go once another level opens, even one holding the same actors', () => {
    withActors('a')
    const aimed = aimAtActors(aimAtLevel(), ['a'])

    withActors('a')

    expect(aimed()).toBe(false)
  })
})

describe('a model open as a scene beside the scene', () => {
  const key = modelDocumentKey(MODEL)
  const open = () => {
    closeLevelDocuments()
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    parkLevelDocument(key, MODEL, emptyLevel('Car'))
  }

  it('waits parked until its tab comes forward, the scene edited meanwhile', () => {
    open()
    expect(useLevelStore.getState().document).toBe(SCENE_DOCUMENT)
    expect(levelDocumentState(key)?.level?.name).toBe('Car')
  })

  it('keeps its own edits and history, the scene keeping its own', () => {
    open()
    rename('Scene edited')
    showLevelDocument(key)
    rename('Car edited')
    undoLevel()
    expect(useLevelStore.getState().level?.name).toBe('Car')

    showLevelDocument(SCENE_DOCUMENT)

    expect(useLevelStore.getState().level?.name).toBe('Scene edited')
    expect(isLevelDirty(useLevelStore.getState())).toBe(true)
  })

  it('names the scene while the model is edited', () => {
    open()
    showLevelDocument(key)
    expect(useLevelStore.getState().path).toBe(MODEL)
    expect(scenePathOf(useLevelStore.getState())).toBe('Scenes/Main.scene.json')
  })

  it('gives the scene back once closed while edited', () => {
    open()
    showLevelDocument(key)

    closeLevelDocument(key)

    expect(useLevelStore.getState().document).toBe(SCENE_DOCUMENT)
    expect(useLevelStore.getState().level?.name).toBe('Main')
    expect(levelDocumentState(key)).toBeNull()
  })

  it('takes in a scene opened while it is edited, without leaving it', () => {
    open()
    showLevelDocument(key)

    openLevel('Scenes/Other.scene.json', emptyLevel('Other'))

    expect(useLevelStore.getState().document).toBe(key)
    expect(levelDocumentState(SCENE_DOCUMENT)?.level?.name).toBe('Other')
  })
})

describe('an avatar open beside a model', () => {
  const AVATAR = 'Avatars/Car.avatar.json'
  const open = () => {
    closeLevelDocuments()
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    parkLevelDocument(modelDocumentKey(MODEL), MODEL, emptyLevel('Car'))
    parkLevelDocument(avatarDocumentKey(AVATAR), AVATAR, emptyLevel('Car'))
  }

  it('is counted with the avatars, not with the models', () => {
    open()
    expect(openPiecePaths('model')).toEqual([MODEL])
    expect(openPiecePaths('avatar')).toEqual([AVATAR])
  })

  it('stays an avatar when its file moves', () => {
    open()
    showLevelDocument(avatarDocumentKey(AVATAR))

    moveLevelDocument(avatarDocumentKey(AVATAR), 'Avatars/Truck.avatar.json')

    expect(useLevelStore.getState().document).toBe(avatarDocumentKey('Avatars/Truck.avatar.json'))
    expect(openPiecePaths('avatar')).toEqual(['Avatars/Truck.avatar.json'])
  })
})

describe('a level document written', () => {
  // A scene's linked file rewritten while a model open as a scene is saved: the model's save is
  // marked as it was written, the scene's rewrite not carried into it.
  it('marks saved a document its file moved while it was written', async () => {
    const key = modelDocumentKey(MODEL)
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    parkLevelDocument(key, MODEL, emptyLevel('Car'))
    showLevelDocument(key)
    rename('Edited')
    let land = () => {}
    const writing = writeLevelDocument(key, () => new Promise<void>(resolve => (land = resolve)))
    moveLevelDocument(key, 'Models/Truck.glb')
    land()
    await writing

    expect(isDocumentDirty(useLevelStore.getState(), modelDocumentKey('Models/Truck.glb'))).toBe(
      false,
    )
    closeLevelDocuments()
  })

  it('marks saved as written, a rebase of another document left out', async () => {
    const key = modelDocumentKey(MODEL)
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    parkLevelDocument(key, MODEL, emptyLevel('Car'))
    let land = () => {}
    const writing = writeLevelDocument(key, () => new Promise<void>(resolve => (land = resolve)))
    rebaseLevel('asset', level => ({
      ...level,
      settings: { ...level.settings, gui: ['GUI/HUD.ui.json'] },
    }))
    land()
    await writing

    expect(isDocumentDirty(useLevelStore.getState(), key)).toBe(false)
    // « Don't save » goes back to what was written, which holds nothing of the scene's file.
    showLevelDocument(key)
    rename('Edited')
    revertLevel()
    expect(useLevelStore.getState().level?.settings.gui).not.toEqual(['GUI/HUD.ui.json'])
    closeLevelDocuments()
  })
})

describe('a level document edited from elsewhere', () => {
  // A write to a scene closed meanwhile did nothing and said nothing: the caller went on as if its
  // actor had landed (« Convertir », a compiled model placed, a sequence's player).
  it('refuses a write to a document no tab holds, saying so', () => {
    openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    const key = modelDocumentKey(MODEL)

    expect(() => editLevelDocument(key, 'add', level => level, false)).toThrow(/no longer open/)
    closeLevelDocuments()
    expect(() => editLevelDocument(SCENE_DOCUMENT, 'add', level => level, false)).toThrow(
      /no longer open/,
    )
  })
})
