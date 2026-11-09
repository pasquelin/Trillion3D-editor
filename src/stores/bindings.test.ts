import { beforeEach, describe, expect, it } from 'vitest'
import { bindingOf, commandFor } from '@shared/domain/command'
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
    const unity = resolveBindings({ 'scene.translate': 'KeyX' }, 'unity', DEFAULT_CUSTOM)

    expect(unity['scene.rotate']).toBe('KeyE')
    expect(unity['scene.translate']).toBe('KeyX')
    expect(bindingOf('scene.translate', resolveBindings({}, 'studio', DEFAULT_CUSTOM))).toBe('KeyG')
  })

  it('ships the studio preset, as AI Desktop Studio does', () => {
    expect(bindingOf('scene.translate', currentOverrides())).toBe('KeyG')
  })

  it('keeps one cached object until a binding-relevant setting changes', () => {
    const first = currentOverrides()
    expect(currentOverrides()).toBe(first)

    setNavigationPreset('unreal')
    const unreal = currentOverrides()
    expect(unreal).not.toBe(first)
    expect(unreal['scene.translate']).toBe('KeyW')
    expect(unreal['scene.play']).toBe('Alt+KeyP')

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
    setNavigationPreset('blender')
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
