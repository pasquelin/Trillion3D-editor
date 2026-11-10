import { describe, expect, it } from 'vitest'
import {
  gameModeFrom,
  gameModeOf,
  holds,
  inheriting,
  patchedGameMode,
  withoutSame,
  type GameMode,
} from './gameMode'
import { emptyLevel } from './factory'
import { DEFAULT_SETTINGS, LEVEL_VERSION, parseLevel, type LevelSettings } from './level'

const scene = (patch: Partial<LevelSettings> = {}): LevelSettings => ({
  ...structuredClone(DEFAULT_SETTINGS),
  ...patch,
})

const THIRD: GameMode = {
  player: { mode: 'thirdPerson', walkSpeed: 8, jumpSpeed: 5, jumps: 2 },
  gui: ['GUI/HUD.ui.json'],
  controls: 'Controls/player.input.json',
}

describe('gameModeOf', () => {
  it('plays the defaults in a project that says nothing', () => {
    const played = gameModeOf(undefined, scene())
    expect(played.player).toMatchObject({
      mode: 'firstPerson',
      walkSpeed: 6,
      jumpSpeed: 4.2,
      jumps: 1,
    })
    expect(played.gui).toEqual([])
    expect(played.controls).toBeNull()
  })

  it("plays the project's game mode where the scene holds none", () => {
    const played = gameModeOf(THIRD, scene())
    expect(played.player).toMatchObject({ mode: 'thirdPerson', walkSpeed: 8, jumps: 2 })
    expect(played.gui).toEqual(['GUI/HUD.ui.json'])
    expect(played.controls).toBe('Controls/player.input.json')
  })

  it("plays the scene's own values over the project's, the rest of its player kept", () => {
    const own = scene({
      player: { mode: 'vehicle', pawn: 'Car', walkSpeed: 3 },
      gui: [],
      controls: null,
    })
    const played = gameModeOf(THIRD, own)
    expect(played.player).toMatchObject({ mode: 'vehicle', pawn: 'Car', walkSpeed: 3, jumps: 2 })
    expect(played.gui).toEqual([])
    expect(played.controls).toBeNull()
  })
})

describe('holds and inheriting', () => {
  it('gives the fields named back to the project, and only those', () => {
    const own = scene({
      player: { walkSpeed: 3, jumps: 2, start: 'Door' },
      gui: [],
      controls: null,
    })
    expect(holds(own, 'walkSpeed')).toBe(true)
    expect(holds(own, 'mode')).toBe(false)
    const given = inheriting(own, ['walkSpeed', 'gui', 'controls'])
    expect(given.player).toEqual({ jumps: 2, start: 'Door' })
    expect('gui' in given).toBe(false)
    expect('controls' in given).toBe(false)
    // The scene it was read from is left as it was.
    expect(own.player.walkSpeed).toBe(3)
  })
})

describe('gameModeFrom', () => {
  it("takes the start scene's mode on foot, moves and interfaces", () => {
    const start = scene({
      player: { mode: 'topDown', walkSpeed: 7, jumpSpeed: 4, jumps: 1 },
      gui: ['GUI/HUD.ui.json'],
    })
    // The jumps are the default's: the project leaves them to it.
    expect(gameModeFrom(start)).toEqual({
      player: { mode: 'topDown', walkSpeed: 7, jumpSpeed: 4 },
      gui: ['GUI/HUD.ui.json'],
    })
  })

  it('keeps the project on foot when the start scene drives a machine', () => {
    const start = scene({ player: { mode: 'aircraft', pawn: 'Plane', walkSpeed: 6 } })
    expect(gameModeFrom(start).player?.mode).toBeUndefined()
  })
})

describe('patchedGameMode', () => {
  it('merges the player, and null puts a field back to its default', () => {
    const next = patchedGameMode(THIRD, { player: { walkSpeed: 9, mode: null }, controls: null })
    expect(next.player).toEqual({ walkSpeed: 9, jumpSpeed: 5, jumps: 2 })
    expect(next.gui).toEqual(['GUI/HUD.ui.json'])
    expect('controls' in next).toBe(false)
  })

  it('starts from nothing in a project that had no game mode', () => {
    expect(patchedGameMode(undefined, { gui: ['GUI/Menu.ui.json'] })).toEqual({
      gui: ['GUI/Menu.ui.json'],
    })
  })
})

describe('a scene of version 1', () => {
  it('is read as written: no mode first person, no interface none, its moves its own', () => {
    const level = emptyLevel('Old')
    const parsed = parseLevel({ ...level, version: 1, settings: { ...level.settings, player: {} } })
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.level.version).toBe(LEVEL_VERSION)
    const played = gameModeOf(THIRD, parsed.level.settings)
    expect(played.player).toMatchObject({ mode: 'firstPerson', walkSpeed: 6, jumps: 1 })
    expect(played.gui).toEqual([])
  })
})

describe('withoutSame', () => {
  it('gives back what a template scene holds as its project does, and leaves the rest as it is', () => {
    const laid = scene({ player: { mode: 'thirdPerson', walkSpeed: 3, start: 'Door' }, gui: [] })
    const kept = withoutSame(laid, THIRD)
    expect(kept.player).toEqual({ walkSpeed: 3, start: 'Door' })
    expect(kept.gui).toEqual([])
  })

  it('keeps a scene that sets nothing following its project', () => {
    expect(gameModeOf(THIRD, withoutSame(scene(), THIRD)).player.mode).toBe('thirdPerson')
  })
})
