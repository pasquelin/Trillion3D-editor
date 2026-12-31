import { z } from 'zod'
import { create } from 'zustand'
import {
  isCommandId,
  platformDefaults,
  type BindingOverrides,
  type CommandId,
} from '@shared/domain/command'
import { currentPresetId } from '@shared/domain/legacyNavigationPresets'
import {
  CUSTOM_DOLLIES,
  CUSTOM_LEFT_DRAGS,
  CUSTOM_ORBITS,
  CUSTOM_PANS,
  DEFAULT_CUSTOM,
  FLY_MODES,
  NAVIGATION_PRESETS,
  schemeFor,
  type CustomNavigation,
  type NavigationPreset,
  type NavigationScheme,
} from '@shared/domain/navigationPreset'
import { DEFAULT_MOTION, isSignature, type MotionId, type Signature } from '@shared/domain/shortcut'
import { defined } from '@shared/guards'
import { clamp } from '@shared/numeric'
import { IS_MAC } from '@/helpers/platform'
import { readStoredJson, writeStored } from '@/helpers/storage'
import { useEditorStore } from './editor'

/**
 * The keyboard bindings and the viewport navigation, as AI Desktop Studio keeps them: a preset
 * (what the mouse and the keys do in the viewport), a scheme of one's own, the person's remaps, and the
 * four settings of the camera. An editor preference: kept in this browser, in no project.
 */

/** The studio's own, as AI Desktop Studio ships it: both editors start with the same keys. */
export const DEFAULT_PRESET: NavigationPreset = 'studio'

/** Metres per second, and what the boost multiplies it by: up to 200 m/s to cross a city. */
export const FLY_SPEED = { min: 0.5, max: 200, step: 0.5, initial: 4 }
export const BOOST_FACTOR = { min: 1, max: 10, step: 0.5, initial: 3 }

/** The fly speed in force: the session's, as the snap bar's speed menu sets it, else the setting. */
export const flySpeedNow = (): number =>
  useEditorStore.getState().flySpeed ?? useBindings.getState().flySpeed

export type NavigationOptions = {
  /** Blender's *Orbit Around Selection*: the view turns around the selection, not its centre. */
  orbitAroundSelection: boolean
  /** Blender's *Auto Depth*: the depth under the pointer, read at each gesture. */
  orbitUnderCursor: boolean
  flySpeed: number
  boostFactor: number
}

export const DEFAULT_OPTIONS: NavigationOptions = {
  orbitAroundSelection: true,
  orbitUnderCursor: false,
  flySpeed: FLY_SPEED.initial,
  boostFactor: BOOST_FACTOR.initial,
}

export type BindingsState = NavigationOptions & {
  preset: NavigationPreset
  custom: CustomNavigation
  /** What the person remapped, and only that. */
  overrides: BindingOverrides
}

const STORAGE_KEY = 't3d-editor.bindings'

/** What storage may hold, each field falling back on its own: one bad value loses only itself. */
const Stored = z.object({
  preset: z.preprocess(currentPresetId, z.enum(NAVIGATION_PRESETS)).catch(DEFAULT_PRESET),
  custom: z
    .object({
      orbit: z.enum(CUSTOM_ORBITS).catch(DEFAULT_CUSTOM.orbit),
      pan: z.enum(CUSTOM_PANS).catch(DEFAULT_CUSTOM.pan),
      dolly: z.enum(CUSTOM_DOLLIES).catch(DEFAULT_CUSTOM.dolly),
      leftDrag: z.enum(CUSTOM_LEFT_DRAGS).catch(DEFAULT_CUSTOM.leftDrag),
      fly: z.enum(FLY_MODES).catch(DEFAULT_CUSTOM.fly),
    })
    .catch(DEFAULT_CUSTOM),
  overrides: z.record(z.string(), z.unknown()).catch({}),
  orbitAroundSelection: z.boolean().catch(DEFAULT_OPTIONS.orbitAroundSelection),
  orbitUnderCursor: z.boolean().catch(DEFAULT_OPTIONS.orbitUnderCursor),
  flySpeed: z.number().catch(DEFAULT_OPTIONS.flySpeed),
  boostFactor: z.number().catch(DEFAULT_OPTIONS.boostFactor),
})

/**
 * Remaps read back from storage. A command this build no longer declares, or a spelling no
 * keypress produces any more, is dropped: the command goes back to its default.
 */
export function validOverrides(raw: Record<string, unknown>): BindingOverrides {
  const kept: BindingOverrides = {}
  for (const [id, signature] of Object.entries(raw))
    if (isCommandId(id) && isSignature(signature)) kept[id] = signature
  return kept
}

export function initialBindings(): BindingsState {
  return {
    ...DEFAULT_OPTIONS,
    preset: DEFAULT_PRESET,
    custom: DEFAULT_CUSTOM,
    overrides: {},
  }
}

function load(): BindingsState {
  const stored = Stored.safeParse(readStoredJson(STORAGE_KEY))
  // Nothing stored, or a value from elsewhere: the defaults.
  if (!stored.success) return initialBindings()
  const parsed = stored.data
  return {
    ...parsed,
    overrides: validOverrides(parsed.overrides),
    flySpeed: clamp(parsed.flySpeed, FLY_SPEED.min, FLY_SPEED.max),
    boostFactor: clamp(parsed.boostFactor, BOOST_FACTOR.min, BOOST_FACTOR.max),
  }
}

export const useBindings = create<BindingsState>(load)

// The state is the stored fields and nothing else: the store holds no function.
useBindings.subscribe(state => writeStored(STORAGE_KEY, JSON.stringify(state)))

export function setNavigationPreset(preset: NavigationPreset): void {
  useBindings.setState({ preset })
}

export function setCustomNavigation(patch: Partial<CustomNavigation>): void {
  useBindings.setState(state => ({ custom: { ...state.custom, ...defined(patch) } }))
}

export function setNavigationOptions(patch: Partial<NavigationOptions>): void {
  useBindings.setState(state => ({
    ...defined(patch),
    flySpeed: clamp(patch.flySpeed ?? state.flySpeed, FLY_SPEED.min, FLY_SPEED.max),
    boostFactor: clamp(patch.boostFactor ?? state.boostFactor, BOOST_FACTOR.min, BOOST_FACTOR.max),
  }))
}

/**
 * Remaps one command, or gives it back its default with `null`. Removed rather than set to the
 * default value: the row then reads as "not remapped", and a later default reaches this user too.
 */
export function bindCommand(id: CommandId, signature: Signature | null): void {
  useBindings.setState(state => {
    const next = { ...state.overrides }
    if (signature === null) delete next[id]
    else next[id] = signature
    return { overrides: next }
  })
}

/** Every command back to the key the chosen preset gives it. */
export function resetBindings(): void {
  useBindings.setState({ overrides: {} })
}

const PLATFORM_DEFAULTS = platformDefaults(IS_MAC)

/**
 * The merged table, cached on the identity of what it is made of: it is read on every keystroke,
 * and a fresh merge per press would be a new object a zustand selector reads as a change.
 *
 * 🛑 What SHOWS a binding reads this; what WRITES one reads `overrides`. Merged into the written
 * table, the preset's own keys would be saved as though the user had remapped them.
 */
let mergedFrom: { overrides: BindingOverrides; scheme: string } | null = null
let merged: BindingOverrides = PLATFORM_DEFAULTS

function withPlatformDefaults(
  overrides: BindingOverrides,
  preset: NavigationPreset,
  custom: CustomNavigation,
): BindingOverrides {
  // Keyed on the scheme's signature, never on the preset alone: a custom flight turned permanent
  // moves a key without the preset's name changing at all.
  const scheme = `${preset}:${custom.fly}`
  if (mergedFrom?.overrides !== overrides || mergedFrom.scheme !== scheme) {
    mergedFrom = { overrides, scheme }
    merged = resolveBindings(overrides, preset, custom)
  }
  return merged
}

/**
 * Three layers, and the person's own is the last: what this system ships, then what the chosen
 * application binds differently, then every remap that was actually made. Uncached.
 */
export function resolveBindings(
  overrides: BindingOverrides,
  preset: NavigationPreset,
  custom: CustomNavigation,
): BindingOverrides {
  return { ...PLATFORM_DEFAULTS, ...schemeFor(preset, custom).bindings, ...overrides }
}

/** The resolved bindings, for whatever shows a key. */
export function useBindingOverrides(): BindingOverrides {
  return useBindings(state => withPlatformDefaults(state.overrides, state.preset, state.custom))
}

/** Read outside React, on a keydown: subscribing per event would be a subscription per frame. */
export function currentOverrides(): BindingOverrides {
  const { overrides, preset, custom } = useBindings.getState()
  return withPlatformDefaults(overrides, preset, custom)
}

/** The scheme the viewport drives by now. */
export function currentScheme(): NavigationScheme {
  const { preset, custom } = useBindings.getState()
  return schemeFor(preset, custom)
}

/** Motion by key code, inverted once: read on every keydown AND keyup while flying. */
const MOTION_BY_CODE: ReadonlyMap<Signature, MotionId> = new Map(
  // `as`: `Object.entries` widens the key to `string`, and the table is keyed by `MotionId`.
  (Object.entries(DEFAULT_MOTION) as [MotionId, readonly Signature[]][]).flatMap(([id, bound]) =>
    bound.map((code): [Signature, MotionId] => [code, id]),
  ),
)

/** What a keypress holds. `shiftKey` and `altKey` are named and IGNORED: both fly. */
export type HeldModifiers = {
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

/**
 * The direction a physical key holds, or nothing. Read on `KeyboardEvent.code` rather than on a
 * signature: boost IS Shift, so a signature would spell every direction under it `Shift+…`.
 */
export function motionFor(code: string, chord: HeldModifiers = {}): MotionId | null {
  // ⌘ and Ctrl never fly — without this, ⌘Z under a permanent flight is eaten as `forward` on
  // AZERTY, where the key printing `z` sits at `KeyW`. Alt does: the orbit holds it.
  if (chord.ctrlKey === true || chord.metaKey === true) return null
  return MOTION_BY_CODE.get(code) ?? null
}
