import { describe, expect, it } from 'vitest'
import { commandFor, conflicts, COMMAND_REGISTRY } from './command'
import { isSignature, shortcutLabel, signatureOf, type KeyChord } from './shortcut'

const chord = (code: string, key: string, held: Partial<KeyChord> = {}): KeyChord => ({
  code,
  key,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...held,
})

const words = (code: string) => code

describe('signing a keypress', () => {
  it('names a letter by the character printed on it, so AZERTY’s A is A', () => {
    // The key marked A on a French keyboard sits where QWERTY has Q.
    expect(signatureOf(chord('KeyQ', 'a', { metaKey: true }), true)).toBe('Meta+KeyA')
  })

  it('reads Ctrl as the command key away from macOS', () => {
    expect(signatureOf(chord('KeyS', 's', { ctrlKey: true }), false)).toBe('Meta+KeyS')
    expect(signatureOf(chord('KeyS', 's', { ctrlKey: true }), true)).toBe('Ctrl+KeyS')
  })

  it('keeps the keypad a place, never the digit it prints', () => {
    expect(signatureOf(chord('Numpad1', '1'), true)).toBe('Numpad1')
    expect(signatureOf(chord('NumpadEnter', 'Enter'), true)).toBe('Enter')
  })

  it('refuses spellings no keypress produces', () => {
    expect(isSignature('KeyP')).toBe(true)
    expect(isSignature('P')).toBe(false)
    expect(isSignature('Meta+Shift+KeyZ')).toBe(false)
    expect(isSignature('NumpadEnter')).toBe(false)
  })
})

describe('showing a chord', () => {
  it('draws glyphs on a Mac and words elsewhere, the command key first', () => {
    expect(shortcutLabel('Shift+Meta+KeyS', words, true)).toBe('⇧⌘S')
    expect(shortcutLabel('Shift+Meta+KeyS', words, false)).toBe('Ctrl+Shift+S')
    expect(shortcutLabel('Alt+KeyP', words, true)).toBe('⌥P')
    expect(shortcutLabel(null, words, true)).toBe('')
  })
})

describe('the command registry', () => {
  it('ships only signatures that can be pressed', () => {
    const wrong = COMMAND_REGISTRY.filter(
      one => one.defaultBinding !== null && !isSignature(one.defaultBinding),
    )
    expect(wrong).toEqual([])
  })

  it('ships no conflict', () => {
    expect(conflicts({})).toEqual([])
  })

  it('lets the same key mean two things on two surfaces', () => {
    expect(commandFor('Delete', 'scene', {})).toBe('scene.delete')
    expect(commandFor('Delete', 'explorer', {})).toBe('explorer.delete')
    // A Mac's « delete » reports Backspace.
    expect(commandFor('Backspace', 'scene', {})).toBe('scene.delete')
  })

  it('reports a clash with a global chord and a chord the browser keeps', () => {
    expect(conflicts({ 'scene.frame': 'Meta+KeyS' })).toEqual(
      expect.arrayContaining(['scene.frame', 'level.save']),
    )
    expect(conflicts({ 'scene.frame': 'Meta+KeyW' })).toEqual(['scene.frame'])
  })
})
