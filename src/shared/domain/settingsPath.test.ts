import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './settings'
import { defaultAt, partialFor, valueAt } from './settingsPath'

/**
 * Ported from AI Desktop Studio's `settingsPath.test.ts`. Its cases read `generation.*` and
 * `media.*`, branches the editor does not carry: the same cases run on `appearance`, whose
 * optional leaf is `accent`.
 */
describe('settings paths', () => {
  it('reads a leaf through its path', () => {
    expect(valueAt(DEFAULT_SETTINGS, 'appearance.theme')).toBe('dark')
    expect(valueAt(DEFAULT_SETTINGS, 'appearance.fontScale')).toBe(1)
  })

  it('reads an unset optional leaf as absent rather than as an empty value', () => {
    expect(valueAt(DEFAULT_SETTINGS, 'appearance.accent')).toBeUndefined()
  })

  it('takes the defaults from one place, so nothing restates what a setting starts at', () => {
    expect(defaultAt('appearance.density')).toBe(DEFAULT_SETTINGS.appearance.density)
  })

  it('turns a path and a value into the partial the boundary takes', () => {
    expect(partialFor('appearance.theme', 'light')).toEqual({ appearance: { theme: 'light' } })
  })

  // Unsetting is what gives the theme its own accent back.
  it('carries an unset value rather than dropping the key', () => {
    expect(partialFor('appearance.accent', undefined)).toEqual({
      appearance: { accent: undefined },
    })
  })

  it('touches nothing but the leaf it names', () => {
    expect(partialFor('appearance.reduceMotion', true)).toEqual({
      appearance: { reduceMotion: true },
    })
  })
})
