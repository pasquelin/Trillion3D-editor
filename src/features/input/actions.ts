import { z } from 'zod'
import {
  INPUT_MAP_EXTENSION,
  InputMapFile,
  inputBindingFits,
  type InputAction,
} from '@shared/domain/inputMap'
import { INPUT_PRESET_IDS, inputMapPreset } from '@shared/domain/inputPresets'
import { defineAction, type ActionDef } from '@/core/actions/registry'
import { fileFamily } from '@/features/document/fileDocumentFamily'
import { GAMEPAD_AXES, GAMEPAD_BUTTONS, InputActionKind, InputBinding } from '@/runtime/inputMap'
import { noProject } from '@/stores/project'
import { createInputMapFile } from './createInputMap'
import { INPUT_MAP_FAMILIES, INPUT_MAP_TEMPLATES, InputMapTemplate } from './inputLibrary'
import { inputMapDocuments } from './inputMapDocuments'

/**
 * The control-map editor as agents drive it — what AI Desktop Studio's `inputMap.read` and
 * `inputMap.write` offer, plus the gestures its tab makes: a map made from a starting point, an
 * action bound, a preset applied, each one an undoable step of that map, saved by `inputMap.save`.
 */

const FORMAT_HINT = `A control map is a ${INPUT_MAP_EXTENSION} (AI Desktop Studio format): { version: 2, id (the context name; it is the file name, which scripts and the built-in controllers resolve actions against), priority (the higher wins when two active contexts declare one action; built-in character 0, vehicle and flight 10), defaultActive (in service from the start, else a script pushes it), actions: [{ id (what a script reads: input.button("jump"), input.axis("steer"), input.axis2("move")), kind: "button" | "axis1" | "axis2", bindings }] }. A binding is { device: "keyboard", code (KeyboardEvent.code: "KeyW", "Space", "ShiftLeft", "ArrowUp"), axis?: "x" | "y" (axis2 only, required there), scale? (-1 or 1: which half it pushes; axis1/axis2) } | { device: "gamepad", control, deadZone? (0 to <1, default 0.15), invert?, scale? } | { device: "mouse", control: "primary" } (button only). Gamepad controls: leftStick, rightStick (axis2 only), ${[...GAMEPAD_AXES, ...GAMEPAD_BUTTONS].join(', ')}. A button takes keys without axis or scale, gamepad buttons and the mouse; axis1 takes keys without axis, single stick axes, triggers and buttons; axis2 takes keys with an axis and the two sticks. The game completes the character, vehicle and flight contexts with the built-in actions they leave out.`

const PATH = z
  .string()
  .optional()
  .describe(
    `The control map, a ${INPUT_MAP_EXTENSION} project path such as "Controls/character.input.json". Default: the control map whose tab is in front.`,
  )

const PRESET = z
  .enum(INPUT_PRESET_IDS)
  .describe(
    'A starting point: character (move, look, jump, run, interact), vehicle (steer, accelerate, brake, handBrake, exit), flight (pitch, roll, yaw, throttle), menu (confirm, back; inactive until pushed), studio (navigate, next, previous, confirm, back on the gamepad).',
  )

/** The starting points by family, as an agent reads them in `inputMap.create`. */
const TEMPLATE_LIST = INPUT_MAP_FAMILIES.map(one => `${one.id}: ${one.templates.join(', ')}`).join(
  '; ',
)

const family = fileFamily({
  kind: 'inputMap',
  documents: inputMapDocuments,
  schema: InputMapFile,
  extension: INPUT_MAP_EXTENSION,
  noun: 'control map',
})

/** A map as an agent reads it back: the held value, and what the tab knows about it. */
const answer = (path: string) => ({ ...family.held(path), map: family.value(path) })

const INPUT_MAP_READ_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'inputMap.list',
    title: 'actions.inputMap.list',
    description: `Lists the control maps (${INPUT_MAP_EXTENSION}) of the project: path, context id, priority, defaultActive, action ids, whether a tab holds unsaved changes. Also the starting points inputMap.create takes. With no file, a game still plays the built-in character, vehicle and flight contexts.`,
    input: z.object({}),
    risk: 'read',
    unavailable: noProject,
    run: async () => ({
      maps: await family.list(map => ({
        id: map.id,
        priority: map.priority,
        defaultActive: map.defaultActive,
        actions: map.actions.map(action => action.id),
      })),
      presets: INPUT_MAP_TEMPLATES,
    }),
  }),
  defineAction({
    name: 'inputMap.get',
    title: 'actions.inputMap.get',
    description: `Reads a control map as the editor holds it (unsaved edits included): the map, whether it is dirty, and the problem a save would report. ${FORMAT_HINT}`,
    input: z.object({ path: PATH }),
    risk: 'read',
    unavailable: noProject,
    run: async ({ path }) => answer(await family.target(path, false)),
  }),
]

const INPUT_MAP_EDIT_ACTIONS: ActionDef[] = [
  defineAction({
    name: 'inputMap.create',
    title: 'actions.inputMap.create',
    description: `Creates a control map from a starting point in <name>.input.json of the folder of the input role (Controls by default, found by its role marker, laid down if missing) or of folder, opens it in the control map editor and returns its path and map. The context id is the file name. Without name it takes the preset's name, then <preset>-2… when taken. The starting points: ${TEMPLATE_LIST}. Outside essentials each is a map of its own, in English action ids a script reads (game.input.button("fire"), game.input.axis("steer"), game.input.axis2("move"); the returned map lists them). Those of cameraAndMenus are off until a script calls game.input.pushContext(<file name>); the others are in service from the start at priority 20, so where they share an action id with the built-in character, vehicle or flight context they win it (the Problems panel says so) and the built-in controller follows their keys. Named character, vehicle or flight, a map replaces that built-in context. ${FORMAT_HINT}`,
    input: z.object({
      preset: InputMapTemplate.default('character').describe(
        'The starting point, by id. essentials: character (move, look, jump, run, interact), vehicle (steer, accelerate, brake, handBrake, exit), flight (pitch, roll, yaw, throttle), menu (confirm, back; inactive until pushed), studio (navigate, next, previous, confirm, back on the gamepad).',
      ),
      name: z
        .string()
        .min(1)
        .optional()
        .describe('File name without extension, e.g. "character"; it becomes the context id'),
      folder: z
        .string()
        .optional()
        .describe('Project folder; default the input role\'s, "Controls"'),
      open: z.boolean().default(true),
    }),
    risk: 'files',
    unavailable: noProject,
    run: async ({ preset, name, folder, open }) => {
      const { path, map } = await createInputMapFile({ preset, name, folder })
      if (open) family.open(path)
      return { path, map }
    },
  }),
  defineAction({
    name: 'inputMap.set',
    title: 'actions.inputMap.set',
    description: `Replaces a control map whole with the one given, validated against the format (one undoable step; save with inputMap.save). A file that did not parse is written at once instead. ${FORMAT_HINT}`,
    input: z.object({
      path: z.string().min(1).describe('The .input.json path'),
      map: InputMapFile,
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, map }) => ({ ...(await family.replace(path, map)), map }),
  }),
  defineAction({
    name: 'inputMap.setAction',
    title: 'actions.inputMap.setAction',
    description: `Adds an action to a control map, or changes the one of that id: its kind, its bindings (replaced whole), its id (rename). A kind changed without bindings keeps those that still fit it. One undoable step; save with inputMap.save. ${FORMAT_HINT}`,
    input: z.object({
      path: PATH,
      id: z.string().min(1).describe('The action id: "jump", "move"'),
      kind: InputActionKind.optional().describe('Required for a new action'),
      bindings: z.array(InputBinding).optional(),
      rename: z.string().min(1).optional().describe('A new id for the action'),
    }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, id, kind, bindings, rename }) => {
      const at = await family.edit(path, map => {
        const index = map.actions.findIndex(action => action.id === id)
        const before = map.actions[index]
        if (!before && !kind)
          throw new Error(`No action "${id}" in ${map.id}: give its kind to add it`)
        const nextKind = kind ?? before?.kind ?? 'button'
        const action: InputAction = {
          id: rename ?? id,
          kind: nextKind,
          bindings:
            bindings ??
            (before?.bindings ?? []).filter(binding => inputBindingFits(nextKind, binding)),
        }
        const actions =
          index < 0
            ? [...map.actions, action]
            : map.actions.map((one, at) => (at === index ? action : one))
        return family.checked({ ...map, actions })
      })
      return answer(at)
    },
  }),
  defineAction({
    name: 'inputMap.removeAction',
    title: 'actions.inputMap.removeAction',
    description:
      'Removes an action from a control map (one undoable step; save with inputMap.save). A built-in context (character, vehicle, flight) gets it back from the game at play time.',
    input: z.object({ path: PATH, id: z.string().min(1) }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, id }) => {
      const at = await family.edit(path, map => {
        if (!map.actions.some(action => action.id === id))
          throw new Error(`No action "${id}" in ${map.id}`)
        return { ...map, actions: map.actions.filter(action => action.id !== id) }
      })
      return answer(at)
    },
  }),
  defineAction({
    name: 'inputMap.applyPreset',
    title: 'actions.inputMap.applyPreset',
    description:
      "Replaces a control map with a starting point, as the Simple view's chips do: the preset's priority, defaultActive and actions, the map keeping its own context id. One undoable step; save with inputMap.save.",
    input: z.object({ path: PATH, preset: PRESET }),
    risk: 'edit',
    unavailable: noProject,
    run: async ({ path, preset }) => {
      // 🛑 The map keeps its OWN id: the FILE names the context (ADS's `InputMapSimple`).
      const at = await family.edit(path, map => ({
        ...structuredClone(inputMapPreset(preset)),
        id: map.id,
      }))
      return answer(at)
    },
  }),
  ...family.historyActions({
    path: PATH,
    save: 'Writes a control map to its .input.json. Refused, with the reason, when the map (or the JSON typed in its tab) does not pass the format. Answers a notice when another file of the project carries the same context id.',
    undo: 'Undoes the last edit of a control map (its own history, apart from the scene).',
    redo: 'Redoes the last undone edit of a control map.',
  }),
]

export const INPUT_MAP_ACTIONS: ActionDef[] = [...INPUT_MAP_READ_ACTIONS, ...INPUT_MAP_EDIT_ACTIONS]
