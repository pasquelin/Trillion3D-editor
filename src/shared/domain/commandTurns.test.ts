import { describe, expect, it } from 'vitest'
import { passesTurn } from './command'

describe('a refused command that takes turns on its key', () => {
  it('passes the key to another scope only while that scope still answers it', () => {
    // Esc with no crop frame on the picture: Deselect, the level's, takes it.
    expect(passesTurn('canvas.cropCancel', {})).toBe(true)
    // Rebound to ⌘D, the crop's cancel shares its key with nothing it takes turns with: refused,
    // the key stops there — never the level's Duplicate, nor the browser's bookmark.
    expect(passesTurn('canvas.cropCancel', { 'canvas.cropCancel': 'Meta+KeyD' })).toBe(false)
    // Deselect rebound away from Esc: a refused cancel has no one left to pass it to.
    expect(passesTurn('canvas.cropCancel', { 'scene.deselect': 'Meta+KeyE' })).toBe(false)
    // ⏎'s turns are all the picture's own.
    expect(passesTurn('canvas.cropApply', {})).toBe(false)
  })
})
