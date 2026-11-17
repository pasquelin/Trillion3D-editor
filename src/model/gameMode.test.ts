import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  GameMode,
  GameModePatch,
  gameModeFrom,
  gameModeOf,
  holds,
  inheriting,
  patchedGameMode,
  withoutSame,
} from './gameMode'
import { emptyLevel } from './factory'
import { DEFAULT_SETTINGS, LEVEL_VERSION, parseLevel, type LevelSettings } from './level'

const scene = (patch: Partial<LevelSettings> = {}): LevelSettings => ({
  ...structuredClone(DEFAULT_SETTINGS),
  ...patch,
})

const THIRD: GameMode = {
  player: {
    mode: 'thirdPerson',
    character: { walkSpeed: 8, jumpSpeed: 5, jumpMaxCount: 2 },
    turnSpeed: 360,
  },
  gui: ['GUI/HUD.ui.json'],
  controls: 'Controls/player.input.json',
}

describe('gameModeOf', () => {
  it('plays first person at the engine’s own in a project that says nothing', () => {
    const played = gameModeOf(undefined, scene())
    expect(played.player).toMatchObject({ mode: 'firstPerson', character: {} })
    expect(played.gui).toEqual([])
    expect(played.controls).toBeNull()
  })

  it("plays the project's game mode where the scene holds none", () => {
    const played = gameModeOf(THIRD, scene())
    expect(played.player).toMatchObject({
      mode: 'thirdPerson',
      character: { walkSpeed: 8, jumpMaxCount: 2 },
      turnSpeed: 360,
    })
    expect(played.gui).toEqual(['GUI/HUD.ui.json'])
    expect(played.controls).toBe('Controls/player.input.json')
  })

  it("plays the scene's own values over the project's, its character field by field", () => {
    const own = scene({
      player: { mode: 'vehicle', avatar: 'Car', character: { walkSpeed: 3, eyeHeight: 1.6 } },
      gui: [],
      controls: null,
    })
    const played = gameModeOf(THIRD, own)
    expect(played.player).toMatchObject({ mode: 'vehicle', avatar: 'Car' })
    expect(played.player.character).toEqual({
      walkSpeed: 3,
      jumpSpeed: 5,
      jumpMaxCount: 2,
      eyeHeight: 1.6,
    })
    expect(played.gui).toEqual([])
    expect(played.controls).toBeNull()
  })
})

describe('holds and inheriting', () => {
  it('gives the fields named back to the project, and only those', () => {
    const own = scene({
      player: { character: { walkSpeed: 3 }, turnSpeed: 90, start: 'Door' },
      gui: [],
      controls: null,
    })
    expect(holds(own, 'character')).toBe(true)
    expect(holds(own, 'mode')).toBe(false)
    const given = inheriting(own, ['character', 'gui', 'controls'])
    expect(given.player).toEqual({ turnSpeed: 90, start: 'Door' })
    expect('gui' in given).toBe(false)
    expect('controls' in given).toBe(false)
    // The scene it was read from is left as it was.
    expect(own.player.character).toEqual({ walkSpeed: 3 })
  })
})

describe('gameModeFrom', () => {
  it("takes the start scene's mode on foot, moves and interfaces, not its body", () => {
    const start = scene({
      player: {
        mode: 'topDown',
        character: { walkSpeed: 7, jumpSpeed: 4, jumpMaxCount: 1, eyeHeight: 1.7 },
      },
      gui: ['GUI/HUD.ui.json'],
    })
    // The jumps are what every scene played: the project leaves them to the engine.
    expect(gameModeFrom(start)).toEqual({
      player: { mode: 'topDown', character: { walkSpeed: 7, jumpSpeed: 4 } },
      gui: ['GUI/HUD.ui.json'],
    })
  })

  it('keeps the project on foot when the start scene drives a machine', () => {
    const start = scene({ player: { mode: 'aircraft', avatar: 'Plane' } })
    expect(gameModeFrom(start).player?.mode).toBeUndefined()
  })
})

describe('patchedGameMode', () => {
  it('merges the character field by field, and null puts a field back to its default', () => {
    const next = patchedGameMode(THIRD, {
      player: { character: { walkSpeed: 9, jumpMaxCount: null }, mode: null },
      controls: null,
    })
    expect(next.player).toEqual({ character: { walkSpeed: 9, jumpSpeed: 5 }, turnSpeed: 360 })
    expect(next.gui).toEqual(['GUI/HUD.ui.json'])
    expect('controls' in next).toBe(false)
  })

  it('starts from nothing in a project that had no game mode', () => {
    expect(patchedGameMode(undefined, { gui: ['GUI/Menu.ui.json'] })).toEqual({
      gui: ['GUI/Menu.ui.json'],
    })
  })

  it('needs a sequence for a start sequence: a setting alone has nothing to merge into', () => {
    expect(() => patchedGameMode(undefined, { startSequence: { hideHud: true } })).toThrow()
  })

  // Merged into the scene held: a change of its start alone names no scene.
  it('takes the start of the scene a start sequence ends on off, its scene kept', () => {
    const intro = {
      startSequence: {
        sequence: 'Sequences/Intro.seq.json',
        endScene: { scene: 'Scenes/Town.scene.json', start: 'Gate' },
      },
    }
    const patch = GameModePatch.parse({ startSequence: { endScene: { start: null } } })

    expect(patchedGameMode(intro, patch).startSequence?.endScene).toEqual({
      scene: 'Scenes/Town.scene.json',
    })
    // With none held, a start alone ends on no scene: refused.
    const alone = GameModePatch.parse({ startSequence: { endScene: { start: 'Gate' } } })
    const held = { startSequence: { sequence: 'Sequences/Intro.seq.json' } }
    expect(() => patchedGameMode(held, alone)).toThrow()
  })
})

describe('a project’s start sequence', () => {
  // Written by a later editor, with a setting this one does not know: the project still opens.
  it('opens with a setting it does not know left out', () => {
    const read = GameMode.parse({
      startSequence: { sequence: 'Sequences/Intro.seq.json', hideHud: true, later: 1 },
    })
    expect(read).toEqual({ startSequence: { sequence: 'Sequences/Intro.seq.json', hideHud: true } })
  })

  it('refuses a change naming no sequence, saying what it takes', () => {
    const blank = GameModePatch.safeParse({ startSequence: { sequence: ' ' } })
    if (blank.success) throw new Error('a blank sequence was taken')
    expect(z.prettifyError(blank.error)).toContain('names its sequence')
    expect(GameModePatch.safeParse({ startSequence: { sequence: 'Intro' } }).success).toBe(true)
  })

  // Written by hand, or before a blank was refused: the project still opens, and starts on none.
  it('opens one naming no sequence as none', () => {
    const read = GameMode.parse({ startSequence: { sequence: '  ', hideHud: true }, controls: 'C' })
    expect(read).toEqual({ controls: 'C' })
    expect(read.startSequence).toBeUndefined()
  })
})

describe('a project of before the character fields', () => {
  it('reads its moves and look as the engine’s character fields, angles in radians', () => {
    const read = GameMode.parse({
      player: { mode: 'thirdPerson', walkSpeed: 8, jumps: 2, minPitch: -45 },
    })
    expect(read.player?.mode).toBe('thirdPerson')
    expect(read.player?.character?.walkSpeed).toBe(8)
    expect(read.player?.character?.jumpMaxCount).toBe(2)
    expect(read.player?.character?.minPitch).toBeCloseTo((-45 * Math.PI) / 180)
  })
})

describe('a scene of version 1', () => {
  it('is read as written: no mode first person, no interface none, its moves its own', () => {
    const level = emptyLevel('Old')
    const parsed = parseLevel({ ...level, version: 1, settings: { ...level.settings, player: {} } })
    if (!parsed.ok) throw new Error(parsed.error)
    expect(parsed.level.version).toBe(LEVEL_VERSION)
    const played = gameModeOf(THIRD, parsed.level.settings)
    expect(played.player).toMatchObject({ mode: 'firstPerson' })
    expect(played.player.character).toMatchObject({ walkSpeed: 6, jumpMaxCount: 1 })
    expect(played.gui).toEqual([])
  })
})

describe('withoutSame', () => {
  it('gives back what a template scene holds as its project does, field by field', () => {
    const laid = scene({
      player: {
        mode: 'thirdPerson',
        character: { walkSpeed: 8, eyeHeight: 1.7 },
        turnSpeed: 360,
        start: 'Door',
      },
      gui: [],
    })
    const kept = withoutSame(laid, THIRD)
    expect(kept.player).toEqual({ character: { eyeHeight: 1.7 }, start: 'Door' })
    expect(kept.gui).toEqual([])
  })

  it('keeps a scene that sets nothing following its project', () => {
    expect(gameModeOf(THIRD, withoutSame(scene(), THIRD)).player.mode).toBe('thirdPerson')
  })
})
