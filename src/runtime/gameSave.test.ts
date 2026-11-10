// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearPlaySave, createGameSave, gameSaveKey, readGameSave, savedSceneOf } from './gameSave'

/** What the page stores under `key`, read as the game reads it at start; none without a key. */
const open = (key: string | null) => (key === null ? null : readGameSave(key))

const KEY = gameSaveKey('p1', 'game')
const PLAY = gameSaveKey('p1', 'play')

/** A save of `key` that writes every change at once, as a frame's end does. */
function saving(key: string | null, warn: (text: string) => void = () => {}) {
  const save = createGameSave(open(key), warn)
  return {
    ...save,
    set: (name: string, value: unknown) => (save.data.set(name, value), save.flush()),
  }
}

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('a saved game', () => {
  it('keeps JSON values for the next visit, each read a copy', () => {
    const bag = { keys: ['red'] }
    saving(KEY).set('bag', bag)
    bag.keys.push('blue')
    const next = createGameSave(open(KEY), () => {}).data
    expect(next.get('bag')).toEqual({ keys: ['red'] })
    expect(next.get('bag')).not.toBe(next.get('bag'))
    expect(next.keys()).toEqual(['bag'])
  })

  it('refuses what JSON cannot keep, and says so', () => {
    const said: string[] = []
    const { data } = createGameSave(open(KEY), text => said.push(text))
    data.set('call', () => {})
    expect(data.get('call')).toBeUndefined()
    expect(said).toHaveLength(1)
  })

  it('writes once when flushed, and only what changed the save', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const save = createGameSave(open(KEY), () => {})
    save.data.set('score', 1)
    save.data.set('score', 2)
    save.data.set('lives', 3)
    expect(write).not.toHaveBeenCalled()
    save.flush()
    expect(write).toHaveBeenCalledOnce()
    save.data.set('score', 2)
    save.data.delete('missing')
    save.flush()
    expect(write).toHaveBeenCalledOnce()
  })

  it('remembers the scene the visit is in, until it is cleared', () => {
    const save = createGameSave(open(KEY), () => {})
    save.setScene({ path: 'Scenes/Maison.scene.json', start: 'Porte' })
    save.flush()
    expect(savedSceneOf(readGameSave(KEY))).toEqual({
      path: 'Scenes/Maison.scene.json',
      start: 'Porte',
    })
    save.data.clear()
    save.flush()
    expect(savedSceneOf(readGameSave(KEY))).toBeNull()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('starts empty over a save it cannot read, and says so', () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 9 }))
    const said: string[] = []
    expect(createGameSave(open(KEY), text => said.push(text)).data.keys()).toEqual([])
    expect(said).toHaveLength(1)
    expect(savedSceneOf(readGameSave(KEY))).toBeNull()
  })

  it('keeps a save the browser refused to write, says so once, and writes it once it can', () => {
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    const said: string[] = []
    const save = createGameSave(open(KEY), text => said.push(text))
    save.data.set('score', 3)
    save.flush()
    save.flush()
    expect(save.data.get('score')).toBe(3)
    expect(said).toHaveLength(1)
    write.mockRestore()
    save.flush()
    expect(createGameSave(open(KEY), () => {}).data.get('score')).toBe(3)
  })

  it('lives as long as the game without a key', () => {
    saving(null).set('score', 1)
    expect(localStorage.length).toBe(0)
  })

  it("keeps the editor's Play apart from the exported game", () => {
    saving(PLAY).set('score', 1)
    saving(KEY).set('score', 2)
    clearPlaySave('p1')
    expect(createGameSave(open(PLAY), () => {}).data.get('score')).toBeUndefined()
    expect(createGameSave(open(KEY), () => {}).data.get('score')).toBe(2)
  })
})
