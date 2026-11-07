import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import {
  aimAtActors,
  aimAtLevel,
  editLevel,
  isLevelDirty,
  markLevelSaved,
  openLevel,
  rebaseLevel,
  revertLevel,
  undoLevel,
  useLevelStore,
} from './level'

const rename = (name: string) => editLevel('rename', level => ({ ...level, name }))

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
