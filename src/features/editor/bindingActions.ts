import { z } from 'zod'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { bindingOf, COMMAND_REGISTRY, COMMAND_SCOPES, conflicts } from '@shared/domain/command'
import { currentPresetId } from '@shared/domain/legacyNavigationPresets'
import {
  CUSTOM_DOLLIES,
  CUSTOM_LEFT_DRAGS,
  CUSTOM_ORBITS,
  CUSTOM_PANS,
  FLY_MODES,
  NAVIGATION_PRESETS,
  schemeFor,
  type GestureChord,
} from '@shared/domain/navigationPreset'
import { isSignature, shortcutLabel } from '@shared/domain/shortcut'
import { requireViewport } from '@/engine/viewportRegistry'
import { SIDE_DIRECTION } from '@/engine/navigationMath'
import { IS_MAC } from '@/helpers/platform'
import { englishReady, i18n } from '@/i18n/i18n'
import {
  bindCommand,
  BOOST_FACTOR,
  currentOverrides,
  FLY_SPEED,
  resetBindings,
  setCustomNavigation,
  setNavigationOptions,
  setNavigationPreset,
  useBindings,
} from '@/stores/bindings'

/**
 * The keyboard and the mouse of the editor, as the « Shortcuts & Mouse » settings page edits them:
 * the navigation preset, the scheme of one's own, the camera settings and each command's key.
 * Preferences of this browser: nothing here touches a project, so every one of them is `read`.
 */

const COMMAND_IDS = COMMAND_REGISTRY.map(descriptor => descriptor.id)
const BUTTON_NAMES = ['left', 'middle', 'right']

/** A chord in plain English, for an agent: `Alt+left`, `right with left held`. */
function chordWords(chord: GestureChord): string {
  const modifiers = [chord.ctrl && 'Ctrl', chord.alt && 'Alt', chord.shift && 'Shift'].filter(
    (part): part is string => typeof part === 'string',
  )
  const button = BUTTON_NAMES[chord.button] ?? 'left'
  const pressed = chord.held === undefined ? button : `${button} with left held`
  return [...modifiers, pressed].join('+')
}

/** What every setter answers: the state as it now stands, short enough to read in one go. */
function navigationState() {
  const { preset, custom, orbitAroundSelection, orbitUnderCursor, flySpeed, boostFactor } =
    useBindings.getState()
  const scheme = schemeFor(preset, custom)
  return {
    preset,
    presets: NAVIGATION_PRESETS,
    mouse: {
      orbit: scheme.orbit.map(chordWords),
      pan: scheme.pan.map(chordWords),
      dolly: scheme.dolly.map(chordWords),
      walk: scheme.walk.map(chordWords),
      // A flat view, which a walk cannot move, draws the rectangle on the walk's chord.
      rectangle: [...scheme.marquee, ...scheme.walk].map(chordWords),
      wheel: 'dolly towards the pointer',
      look: 'right button held',
      flyKeys: `W A S D, E up, Q down, Shift boost — ${scheme.fly}`,
    },
    custom,
    camera: { orbitAroundSelection, orbitUnderCursor, flySpeed, boostFactor },
  }
}

function commandRows(scope?: string, chord?: string) {
  const english = i18n.getFixedT('en')
  const resolved = currentOverrides()
  const { overrides } = useBindings.getState()
  const clashing = new Set(conflicts(resolved))
  return COMMAND_REGISTRY.filter(one => !scope || one.scope === scope)
    .filter(one => !chord || bindingOf(one.id, resolved) === chord)
    .map(one => {
      const binding = bindingOf(one.id, resolved)
      return {
        command: one.id,
        scope: one.scope,
        title: english(one.titleKey),
        chord: binding,
        label: shortcutLabel(binding, code => english(`keys.${code}`), IS_MAC),
        remapped: overrides[one.id] !== undefined,
        conflict: clashing.has(one.id),
      }
    })
}

const CHORD_FORMAT =
  'A chord is spelled as the editor stores it: modifiers in the order Ctrl+Alt+Shift+Meta, then a KeyboardEvent.code — "Meta+KeyS", "Shift+KeyF", "Alt+KeyP", "Numpad1", "Delete", "F2". Meta is ⌘ on a Mac and Ctrl elsewhere; Ctrl is the Mac Control key.'

export const BINDING_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'editor.getBindings',
    title: 'actions.editor.getBindings',
    description:
      'Returns the keyboard and mouse setup of the editor: the navigation preset (studio = AI Desktop Studio, walkFly, selectFly, middleOrbit, keyFly, custom), what each mouse gesture does under it, the camera settings, and every command with its current chord, whether the user remapped it and whether it conflicts. Filter by scope (global, scene, explorer) or find what a chord does.',
    input: z.object({
      scope: z.enum(COMMAND_SCOPES).optional(),
      chord: z.string().optional().describe(`Only the commands on this chord. ${CHORD_FORMAT}`),
    }),
    risk: 'read',
    run: async ({ scope, chord }) => {
      await englishReady()
      return { ...navigationState(), commands: commandRows(scope, chord) }
    },
  }),
  defineAction({
    name: 'editor.setNavigationPreset',
    title: 'actions.editor.setNavigationPreset',
    description:
      'Chooses the scheme of the viewport — its mouse gestures and its shortcuts: studio (the default: LMB drag walks the camera, Ctrl+Alt+LMB drag draws the selection rectangle), walkFly (the same LMB, Alt+LMB orbit, MMB pan, RMB + WASD fly, W E R tools), selectFly (the same, the LMB drag drawing the rectangle), middleOrbit (MMB orbit, Shift+MMB pan, numpad views), keyFly (WASD always fly) or custom (see editor.setNavigation). Under selectFly, middleOrbit and keyFly the LMB drag draws the rectangle; in an orthographic view it always does. The user’s own remaps stay on top.',
    input: z.object({ preset: z.preprocess(currentPresetId, z.enum(NAVIGATION_PRESETS)) }),
    risk: 'read',
    run: ({ preset }) => {
      setNavigationPreset(preset)
      return navigationState()
    },
  }),
  defineAction({
    name: 'editor.setNavigation',
    title: 'actions.editor.setNavigation',
    description: `Sets the viewport navigation: the gestures of the custom preset (orbit: leftAlt | left | middle; pan: middle | middleShift | leftAltShift; dolly: altRight | ctrlMiddle | rightOntoLeft; leftDrag: walk — the left drag of a perspective view walks the camera and Ctrl+Alt+left drag draws the selection rectangle — | select — the left drag draws it; fly: anyButton | rightButton | always), orbiting around the selection or under the cursor, the fly speed (${FLY_SPEED.min}–${FLY_SPEED.max} m/s) and the boost factor (${BOOST_FACTOR.min}–${BOOST_FACTOR.max}).`,
    input: z.object({
      custom: z
        .object({
          orbit: z.enum(CUSTOM_ORBITS).optional(),
          pan: z.enum(CUSTOM_PANS).optional(),
          dolly: z.enum(CUSTOM_DOLLIES).optional(),
          leftDrag: z.enum(CUSTOM_LEFT_DRAGS).optional(),
          fly: z.enum(FLY_MODES).optional(),
        })
        .optional(),
      orbitAroundSelection: z.boolean().optional(),
      orbitUnderCursor: z.boolean().optional(),
      flySpeed: z.number().min(FLY_SPEED.min).max(FLY_SPEED.max).optional(),
      boostFactor: z.number().min(BOOST_FACTOR.min).max(BOOST_FACTOR.max).optional(),
    }),
    risk: 'read',
    run: ({ custom, ...options }) => {
      if (custom) setCustomNavigation(custom)
      setNavigationOptions(options)
      return navigationState()
    },
  }),
  defineAction({
    name: 'editor.setShortcut',
    title: 'actions.editor.setShortcut',
    description: `Binds a command (see editor.getBindings) to a chord, or gives it back the key its preset gives it with chord null. ${CHORD_FORMAT} Returns the commands left in conflict.`,
    input: z.object({
      command: z.enum(COMMAND_IDS),
      chord: z.string().nullable(),
    }),
    risk: 'read',
    run: ({ command, chord }) => {
      if (chord !== null && !isSignature(chord))
        throw new Error(`"${chord}" is not a chord. ${CHORD_FORMAT}`)
      bindCommand(command, chord)
      const resolved = currentOverrides()
      return {
        command,
        chord: bindingOf(command, resolved),
        conflicts: conflicts(resolved),
      }
    },
  }),
  defineAction({
    name: 'editor.resetShortcuts',
    title: 'actions.editor.resetShortcuts',
    description:
      'Gives every command back the key its navigation preset gives it, dropping the user’s remaps.',
    input: z.object({}),
    risk: 'read',
    run: () => {
      resetBindings()
      return { commands: commandRows().filter(row => row.chord !== null).length }
    },
  }),
  defineAction({
    name: 'viewport.lookFrom',
    title: 'actions.viewport.lookFrom',
    description:
      'Turns the editor camera to look at what it looks at now from one side, square to the axis: front (+Z), back, right (+X), left, top or bottom, keeping its distance.',
    input: z.object({ side: z.enum(['front', 'back', 'right', 'left', 'top', 'bottom']) }),
    risk: 'read',
    run: async ({ side }) => {
      const viewport = await requireViewport()
      const { position, target } = viewport.cameraPose()
      const reach = Math.hypot(...position.map((value, axis) => value - (target[axis] ?? 0))) || 10
      const { x, y, z } = SIDE_DIRECTION[side]
      viewport.placeCamera(
        [target[0] + x * reach, target[1] + y * reach, target[2] + z * reach],
        target,
      )
      return viewport.cameraPose()
    },
  }),
]
