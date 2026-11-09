import type { World } from 'trillion3d'
import type { JsonValue } from '@/model/level'
import { writeLog } from '@/stores/editor'
import { messageOf, readNumber } from '@shared/guards'

/**
 * What an editor's view — the level's, a preview tab's — asks of the world's streaming over the
 * scene's own settings: the HLOD level the eye of an HLOD stage forces (`hlodForcedLevel`), and,
 * while the world draws no HLOD chain, a reach (`worldStreamingExtraRadius`) that keeps every
 * compiled model whole wherever the camera looks from: past its loading range, a model with nothing
 * to stand in for it would vanish. A reach read off the camera's distance to what it looks at let a
 * flight — which carries that point along, a few metres ahead — unload the city around it. Once a
 * chain is drawn (the scene's HLOD built), the camera's own ranges, the far city as stand-ins: the
 * engine's advice, a whole scene loaded being no streaming at all. In Game View, the game's
 * streaming: nothing added. The game's own world never sees any of it (`runtime/gameSettings.ts`).
 */

/** Metres the edit view adds while nothing stands in: a whole city, not a whole planet. */
export const EDIT_REACH = 32768

export type EditStreaming = {
  /** The level the eye forces, -1 for none: the scene's own setting then. */
  setLevel(level: number): void
  /** The scene's settings were written (`applyEngineSettings`): the edit view's go over them. */
  settingsApplied(values: Readonly<Record<string, JsonValue>>): void
}

export function createEditStreaming(world: World, view: { gameView(): boolean }): EditStreaming {
  let base = { extra: 0, level: -1 }
  let forced = -1
  // What was last written, compared field by field: this runs at every frame drawn.
  let written = { extra: Number.NaN, level: Number.NaN }
  const write = (again = false) => {
    // Game View draws as the game will: neither the reach nor an eye's stage is added.
    const game = view.gameView()
    // Read at every frame: the engine walks its models' roots and makes nothing.
    const standsIn = world.diagnostic.hlodChain
    const extra = base.extra + (game || standsIn ? 0 : EDIT_REACH)
    const level = forced >= 0 && !game ? forced : base.level
    if (!again && extra === written.extra && level === written.level) return
    written = { extra, level }
    try {
      // The fields named alone: the scene's others stay as it wrote them.
      world.worldStreaming = { worldStreamingExtraRadius: extra, hlodForcedLevel: level }
      world.invalidate()
    } catch (error) {
      writeLog('warning', 'engine', `worldStreaming: ${messageOf(error)}`)
    }
  }
  // Each frame drawn: Game View may have been turned on or off, a chain drawn or let go.
  world.onFrame(() => write())
  return {
    setLevel(level) {
      forced = level
      write()
    },
    settingsApplied(values) {
      base = {
        extra: readNumber(values, 'worldStreamingExtraRadius', 0),
        level: readNumber(values, 'hlodForcedLevel', -1),
      }
      write(true)
    },
  }
}
