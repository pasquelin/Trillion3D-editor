// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bindingOf, commandFor } from '@shared/domain/command'
import { LEGACY_NAVIGATION_PRESETS } from '@shared/domain/legacyNavigationPresets'
import { DEFAULT_CUSTOM } from '@shared/domain/navigationPreset'
import {
  bindCommand,
  currentOverrides,
  initialBindings,
  motionFor,
  resetBindings,
  resolveBindings,
  setCustomNavigation,
  setNavigationOptions,
  setNavigationPreset,
  useBindings,
  validOverrides,
} from './bindings'

beforeEach(() => useBindings.setState(initialBindings()))

describe('resolving the bindings', () => {
  it('layers the preset over command defaults and the remaps over both', () => {
    const selectFly = resolveBindings({ 'scene.translate': 'KeyX' }, 'selectFly', DEFAULT_CUSTOM)

    expect(selectFly['scene.rotate']).toBe('KeyE')
    expect(selectFly['scene.translate']).toBe('KeyX')
    expect(bindingOf('scene.translate', resolveBindings({}, 'studio', DEFAULT_CUSTOM))).toBe('KeyG')
  })

  it('ships the studio preset, as AI Desktop Studio does', () => {
    expect(bindingOf('scene.translate', currentOverrides())).toBe('KeyG')
  })

  it('keeps one cached object until a binding-relevant setting changes', () => {
    const first = currentOverrides()
    expect(currentOverrides()).toBe(first)

    setNavigationPreset('walkFly')
    const walkFly = currentOverrides()
    expect(walkFly).not.toBe(first)
    expect(walkFly['scene.translate']).toBe('KeyW')
    expect(walkFly['scene.play']).toBe('Alt+KeyP')

    setNavigationPreset('custom')
    setCustomNavigation({ fly: 'always' })
    expect(currentOverrides()['scene.scale']).toBe('KeyT')
  })
})

describe('remapping', () => {
  it('writes only what the person changed, and drops it on restore', () => {
    bindCommand('scene.frame', 'KeyH')
    expect(useBindings.getState().overrides).toEqual({ 'scene.frame': 'KeyH' })
    expect(commandFor('KeyH', 'scene', currentOverrides())).toBe('scene.frame')

    bindCommand('scene.frame', null)
    expect(useBindings.getState().overrides).toEqual({})
    expect(bindingOf('scene.frame', currentOverrides())).toBe('KeyF')
  })

  it('wins over the preset, whichever is chosen later', () => {
    bindCommand('scene.translate', 'KeyX')
    setNavigationPreset('middleOrbit')
    expect(bindingOf('scene.translate', currentOverrides())).toBe('KeyX')

    resetBindings()
    expect(bindingOf('scene.translate', currentOverrides())).toBe('KeyG')
  })

  it('drops what storage holds for a command or a spelling this build does not know', () => {
    expect(
      validOverrides({ 'scene.frame': 'KeyH', 'character.navigate': 'KeyN', 'scene.snap': 'M' }),
    ).toEqual({ 'scene.frame': 'KeyH' })
  })

  it('keeps the camera settings within their bounds', () => {
    setNavigationOptions({ flySpeed: 999, boostFactor: 0 })
    expect(useBindings.getState().flySpeed).toBe(200)
    expect(useBindings.getState().boostFactor).toBe(1)
  })
})

describe('a preference stored before the presets took their names', () => {
  it.each(Object.entries(LEGACY_NAVIGATION_PRESETS))(
    'opens %s as %s and keeps the rest of it',
    async (former, preset) => {
      const rest = { overrides: { 'scene.frame': 'KeyH' }, flySpeed: 12, orbitUnderCursor: true }
      localStorage.setItem('t3d-editor.bindings', JSON.stringify({ preset: former, ...rest }))
      vi.resetModules()
      const { useBindings: reopened } = await import('./bindings')
      expect(reopened.getState()).toMatchObject({ preset, ...rest })
    },
  )
})

/** A flight reads the raw code, so whatever it claims never reaches a command at all. */
describe('the movement keys', () => {
  it('reads a direction by position, Shift included', () => {
    expect(motionFor('KeyW')).toBe('forward')
    expect(motionFor('KeyW', { shiftKey: true })).toBe('forward')
    expect(motionFor('ShiftLeft')).toBe('boost')
  })

  it('never flies under ⌘ or Ctrl: ⌘Z on AZERTY sits on KeyW', () => {
    expect(motionFor('KeyW', { metaKey: true })).toBeNull()
    expect(motionFor('KeyW', { ctrlKey: true })).toBeNull()
  })
})
