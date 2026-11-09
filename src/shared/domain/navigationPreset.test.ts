import { describe, expect, it } from 'vitest'
import { COMMAND_REGISTRY, commandDescriptor, inTurn, type CommandId } from './command'
import { DEFAULT_MOTION } from './shortcut'
import {
  DEFAULT_CUSTOM,
  NAVIGATION_PRESETS,
  SCHEME_OF,
  schemeFor,
  type CustomNavigation,
  type NavigationPreset,
} from './navigationPreset'

/** What a command answers to under a preset — the studio's key unless the preset moves it. */
function keyOf(
  id: CommandId,
  preset: NavigationPreset,
  custom: CustomNavigation = DEFAULT_CUSTOM,
): string | null {
  return schemeFor(preset, custom).bindings[id] ?? commandDescriptor(id)?.defaultBinding ?? null
}

const PERMANENT: CustomNavigation = { ...DEFAULT_CUSTOM, fly: 'always' }

/** The letters AZERTY swaps with QWERTY: a binding is signed by character, a motion by place. */
const AZERTY_AT: Record<string, string> = { KeyA: 'KeyQ', KeyQ: 'KeyA', KeyW: 'KeyZ', KeyZ: 'KeyW' }

const FLOWN = new Set(Object.values(DEFAULT_MOTION).flat())

/** The scene keys a permanent flight would swallow, on QWERTY and on AZERTY. */
function swallowed(preset: NavigationPreset, custom: CustomNavigation): string[] {
  const taken: string[] = []
  for (const one of COMMAND_REGISTRY.filter(each => each.scope === 'scene')) {
    const key = keyOf(one.id, preset, custom)
    if (!key) continue
    // Only the modifiers `motionFor` REFUSES are safe. Shift is boost: ⇧A is boost-strafe-left.
    if (/(^|\+)(Meta|Ctrl)\+/.test(key)) continue
    const bare = key.replace(/^(Alt\+)?(Shift\+)?/, '')
    if (bare.includes('+')) continue
    if (FLOWN.has(bare)) taken.push(`${one.id} on ${key} (qwerty)`)
    if (AZERTY_AT[bare] && FLOWN.has(AZERTY_AT[bare])) taken.push(`${one.id} on ${key} (azerty)`)
  }
  return taken
}

describe('the navigation presets', () => {
  it.each(NAVIGATION_PRESETS)('leaves no command of %s without a key', preset => {
    const lost = COMMAND_REGISTRY.filter(one => one.defaultBinding && !keyOf(one.id, preset))
    expect(lost.map(one => one.id)).toEqual([])
  })

  it.each(NAVIGATION_PRESETS)('gives no two commands of %s the same key in one scope', preset => {
    const clashes: string[] = []
    for (const scope of new Set(COMMAND_REGISTRY.map(one => one.scope))) {
      const seen = new Map<string, CommandId>()
      for (const one of COMMAND_REGISTRY.filter(each => each.scope === scope)) {
        const key = keyOf(one.id, preset)
        if (!key) continue
        const held = seen.get(key)
        // A crop and a filter being set take turns on ⏎: never both pending.
        if (held && !inTurn(held, one.id))
          clashes.push(`${scope}: ${held} and ${one.id} both on ${key}`)
        seen.set(key, one.id)
      }
    }
    expect(clashes).toEqual([])
  })

  it.each(NAVIGATION_PRESETS)(
    'keeps the level of %s off the keys a permanent flight takes',
    preset => {
      if (schemeFor(preset, DEFAULT_CUSTOM).fly !== 'always') return
      expect(swallowed(preset, DEFAULT_CUSTOM)).toEqual([])
    },
  )

  it('moves the same command for a scheme of one’s own turned permanent', () => {
    expect(swallowed('custom', PERMANENT)).toEqual([])
    // And it costs nothing while a button is held, which is the default.
    expect(keyOf('scene.scale', 'custom')).toBe('KeyS')
    expect(keyOf('scene.scale', 'custom', PERMANENT)).toBe('KeyT')
  })

  it('gives Unity and Unreal their W E R, and Unreal its Play In Editor', () => {
    for (const preset of ['unity', 'unreal'] satisfies NavigationPreset[]) {
      expect(keyOf('scene.translate', preset)).toBe('KeyW')
      expect(keyOf('scene.rotate', preset)).toBe('KeyE')
      expect(keyOf('scene.scale', preset)).toBe('KeyR')
    }
    expect(keyOf('scene.play', 'unreal')).toBe('Alt+KeyP')
    expect(keyOf('scene.play', 'unity')).toBe('Meta+Enter')
  })

  it('puts the numbered views of Blender on the keypad, the opposite side under ctrl', () => {
    expect(keyOf('scene.viewFront', 'blender')).toBe('Numpad1')
    expect(keyOf('scene.viewBack', 'blender')).toBe('Ctrl+Numpad1')
    expect(keyOf('scene.viewTop', 'blender')).toBe('Numpad7')
    expect(keyOf('scene.frame', 'blender')).toBe('NumpadDecimal')
    expect(keyOf('scene.viewFront', 'unreal')).toBeNull()
  })

  it("gives the projection ADS's O, and Blender its keypad 5", () => {
    expect(keyOf('scene.projection', 'studio')).toBe('KeyO')
    expect(keyOf('scene.projection', 'unreal')).toBe('KeyO')
    expect(keyOf('scene.projection', 'blender')).toBe('Numpad5')
  })

  it('keeps the studio preset as the one every other falls back to', () => {
    expect(SCHEME_OF.studio.bindings).toEqual({})
    expect(keyOf('scene.translate', 'studio')).toBe('KeyG')
  })

  it('orbits Blender on the middle button, where the others pan with it', () => {
    expect(SCHEME_OF.blender.orbit).toEqual([{ button: 1 }])
    expect(SCHEME_OF.unreal.pan).toEqual([{ button: 1 }])
    expect(SCHEME_OF.unreal.fly).toBe('rightButton')
    expect(SCHEME_OF.roblox.fly).toBe('always')
  })
})

describe('the left drag', () => {
  it('walks under the default and the Unreal schemes only', () => {
    expect(SCHEME_OF.studio.walk).toEqual(SCHEME_OF.unreal.walk)
    expect(SCHEME_OF.studio.walk).not.toEqual([])
    for (const scheme of [SCHEME_OF.unity, SCHEME_OF.blender, SCHEME_OF.roblox])
      expect(scheme.walk).toEqual([])
  })

  it('leaves every scheme a rectangle', () => {
    for (const scheme of Object.values(SCHEME_OF)) expect(scheme.marquee).not.toEqual([])
    expect(schemeFor('custom', { ...DEFAULT_CUSTOM, orbit: 'left' }).marquee).not.toEqual([])
  })
})

describe('a scheme of one’s own', () => {
  it('keeps its orbit when the same chord is named for both, and still pans', () => {
    const both = schemeFor('custom', { ...DEFAULT_CUSTOM, orbit: 'middle', pan: 'middle' })

    expect(both.orbit).not.toEqual([])
    expect(both.pan).not.toEqual([])
    expect(both.pan).not.toEqual(both.orbit)
  })
})
