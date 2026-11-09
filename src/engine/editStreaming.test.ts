import { describe, expect, it } from 'vitest'
import type { World } from 'trillion3d'
import { createEditStreaming, EDIT_REACH } from './editStreaming'

/** A world that keeps what its streaming was told, and draws a frame when asked. */
function fakeWorld() {
  const frames: (() => void)[] = []
  const written: Record<string, unknown>[] = []
  const chain = { drawn: false }
  const world = {
    set worldStreaming(options: Record<string, unknown>) {
      written.push(options)
    },
    invalidate: () => undefined,
    onFrame: (hook: () => void) => void frames.push(hook),
    diagnostic: {
      get hlodChain() {
        return chain.drawn
      },
    },
  }
  // The edit streaming touches these four members alone.
  return {
    world: world as unknown as World,
    written,
    chain,
    frame: () => frames.forEach(run => run()),
  }
}

describe('the edit view’s streaming', () => {
  it('draws every model whole over the scene’s own reach, and adds nothing in Game View', () => {
    const { world, written, frame } = fakeWorld()
    let gameView = false
    const streaming = createEditStreaming(world, { gameView: () => gameView })
    streaming.settingsApplied({ worldStreamingExtraRadius: 50 })
    expect(written.at(-1)).toEqual({
      worldStreamingExtraRadius: 50 + EDIT_REACH,
      hlodForcedLevel: -1,
    })

    frame()
    expect(written).toHaveLength(1)

    gameView = true
    frame()
    expect(written.at(-1)).toEqual({ worldStreamingExtraRadius: 50, hlodForcedLevel: -1 })
  })

  it('adds nothing once the world draws an HLOD chain: the far city stands in', () => {
    const { world, written, chain, frame } = fakeWorld()
    const streaming = createEditStreaming(world, { gameView: () => false })
    streaming.settingsApplied({})
    expect(written.at(-1)).toEqual({ worldStreamingExtraRadius: EDIT_REACH, hlodForcedLevel: -1 })

    chain.drawn = true
    frame()
    expect(written.at(-1)).toEqual({ worldStreamingExtraRadius: 0, hlodForcedLevel: -1 })
  })

  it('forces the level the eye asks, and gives the scene’s back once let go', () => {
    const { world, written } = fakeWorld()
    const streaming = createEditStreaming(world, { gameView: () => false })
    streaming.settingsApplied({ hlodForcedLevel: 2 })
    streaming.setLevel(3)
    expect(written.at(-1)).toEqual({ worldStreamingExtraRadius: EDIT_REACH, hlodForcedLevel: 3 })

    streaming.setLevel(-1)
    expect(written.at(-1)).toEqual({ worldStreamingExtraRadius: EDIT_REACH, hlodForcedLevel: 2 })
  })

  it('forces no level in Game View, which draws as the game will', () => {
    const { world, written } = fakeWorld()
    const streaming = createEditStreaming(world, { gameView: () => true })
    streaming.settingsApplied({})
    streaming.setLevel(3)
    expect(written.at(-1)).toEqual({ worldStreamingExtraRadius: 0, hlodForcedLevel: -1 })
  })

  it('writes again once the scene’s settings are, which may have written over it', () => {
    const { world, written } = fakeWorld()
    const streaming = createEditStreaming(world, { gameView: () => true })
    streaming.settingsApplied({})
    streaming.settingsApplied({})
    expect(written).toHaveLength(2)
  })
})
