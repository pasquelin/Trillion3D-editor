import { describe, expect, it } from 'vitest'
import { bindingOf, commandFor, conflicts, platformDefaults } from './command'
import { SCHEME_OF } from './navigationPreset'

describe('the keys of the level’s new commands', () => {
  it('places a bookmark with the Mac’s Control and a digit, and jumps with the digit alone', () => {
    expect(bindingOf('scene.bookmarkSet3', platformDefaults(true))).toBe('Ctrl+Digit3')
    expect(commandFor('Digit3', 'scene', platformDefaults(true))).toBe('scene.bookmarkJump3')
  })

  it('places a bookmark with Ctrl and a digit away from a Mac', () => {
    expect(bindingOf('scene.bookmarkSet0', platformDefaults(false))).toBe('Meta+Digit0')
    expect(conflicts(platformDefaults(false))).toEqual([])
  })

  it('moves off the chords macOS answers before the page', () => {
    expect(bindingOf('scene.selectChildren', platformDefaults(true))).toBe('Ctrl+Alt+KeyD')
    expect(bindingOf('scene.immersive', platformDefaults(true))).toBe('Ctrl+F11')
    expect(conflicts(platformDefaults(true))).toEqual([])
  })

  it('gives the walk-and-fly scheme its G for the Game View and ⇧G for Ungroup', () => {
    expect(SCHEME_OF.walkFly.bindings['scene.gameView']).toBe('KeyG')
    expect(SCHEME_OF.walkFly.bindings['scene.ungroup']).toBe('Shift+KeyG')
    expect(bindingOf('scene.gameView', {})).toBe('Shift+KeyG')
  })
})
