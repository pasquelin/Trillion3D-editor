import { describe, expect, it } from 'vitest'
import { inputMapOf, type InputBinding } from '@shared/domain/inputMap'
import { INPUT_PRESET_IDS, inputMapPreset } from '@shared/domain/inputPresets'
import { PLAYED_INPUT_PRESETS, readInputMap } from '@/runtime/inputMap'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { useProjectStore } from '@/stores/project'
import { readJson } from '@/vfs/types'
import { createInputMapFile } from './createInputMap'
import {
  INPUT_MAP_FAMILIES,
  INPUT_MAP_TEMPLATES,
  InputMapTemplate,
  inputMapFromTemplate,
} from './inputLibrary'

/** A code `KeyboardEvent.code` really answers: a misspelt one would never fire, in silence. */
const KEY_CODE =
  /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|(Shift|Control|Alt)(Left|Right)|Space|Enter|Escape|Tab|Backspace|Delete)$/

const library = INPUT_MAP_TEMPLATES.filter(id => !INPUT_PRESET_IDS.some(preset => preset === id))

const bindingsOf = (id: InputMapTemplate): readonly InputBinding[] =>
  inputMapFromTemplate(id).actions.flatMap(action => action.bindings)

/** A physical control, whichever way an action reads it. */
const controlOf = (binding: InputBinding): string =>
  binding.device === 'keyboard'
    ? binding.code
    : binding.device === 'mouse'
      ? 'mouse'
      : binding.control

describe('the control map library', () => {
  it('starts on the five that exist, in their order', () => {
    expect(INPUT_MAP_FAMILIES[0]?.id).toBe('essentials')
    expect(INPUT_MAP_FAMILIES[0]?.templates).toEqual(INPUT_PRESET_IDS)
    expect(INPUT_MAP_TEMPLATES.slice(0, 5)).toEqual(INPUT_PRESET_IDS)
  })

  it('files every id in exactly one family', () => {
    const filed = INPUT_MAP_FAMILIES.flatMap(family => family.templates)

    expect([...filed].sort()).toEqual([...INPUT_MAP_TEMPLATES].sort())
    expect(new Set(filed).size).toBe(filed.length)
    expect(new Set(INPUT_MAP_FAMILIES.map(family => family.id)).size).toBe(
      INPUT_MAP_FAMILIES.length,
    )
  })

  it('accepts its ids and turns away the rest', () => {
    expect(InputMapTemplate.safeParse('racing').success).toBe(true)
    expect(InputMapTemplate.safeParse('nothing').success).toBe(false)
  })

  it('leaves the five to the module that writes them', () => {
    for (const id of INPUT_PRESET_IDS) {
      expect(inputMapFromTemplate(id)).toEqual(inputMapPreset(id))
    }
  })

  /** 🛑 A map the format refuses is a file nobody can save. */
  it.each(INPUT_MAP_TEMPLATES)('writes a map the format and the game both take whole: %s', id => {
    const map = inputMapFromTemplate(id)

    expect(() => inputMapOf(map)).not.toThrow()
    expect(readInputMap(map)).toMatchObject({ ok: true, dropped: 0 })
    expect(map.id).toBe(id)
  })

  it.each(library)('answers both a keyboard and a gamepad: %s', id => {
    const devices = bindingsOf(id).map(binding => binding.device)

    expect(devices).toContain('keyboard')
    expect(devices).toContain('gamepad')
  })

  /** An action one device cannot reach leaves that player without it, in silence. */
  it.each(library)('binds every action on both hands: %s', id => {
    for (const action of inputMapFromTemplate(id).actions) {
      const devices = action.bindings.map(binding => binding.device)

      expect(devices, action.id).toContain('gamepad')
      expect(
        devices.some(device => device === 'keyboard' || device === 'mouse'),
        action.id,
      ).toBe(true)
    }
  })

  it.each(library)('names keys the browser really reports: %s', id => {
    const codes = bindingsOf(id).flatMap(binding =>
      binding.device === 'keyboard' ? [binding.code] : [],
    )

    expect(codes.filter(code => !KEY_CODE.test(code))).toEqual([])
  })

  /** One key pressed for two actions at once fires both, which is never what a map means. */
  it.each(library)('gives each key and each button one action: %s', id => {
    const controls = inputMapFromTemplate(id).actions.flatMap(action =>
      action.bindings.map(controlOf),
    )

    expect(controls.filter((control, at) => controls.indexOf(control) !== at)).toEqual([])
  })

  /** A `move` written as one axis would leave the built-in walker reading zero. */
  it.each(library)('keeps the kind of an action a played context also declares: %s', id => {
    const builtIn = new Map(
      Object.values(PLAYED_INPUT_PRESETS).flatMap(map =>
        map.actions.map(action => [action.id, action.kind]),
      ),
    )

    for (const action of inputMapFromTemplate(id).actions) {
      expect(builtIn.get(action.id) ?? action.kind, action.id).toBe(action.kind)
    }
  })

  it.each(library)('is no played context itself: %s', id => {
    expect(Object.hasOwn(PLAYED_INPUT_PRESETS, id)).toBe(false)
  })

  it('hands out a map nothing else holds', () => {
    const first = inputMapFromTemplate('racing')
    const second = inputMapFromTemplate('racing')

    expect(first).toEqual(second)
    expect(first.actions).not.toBe(second.actions)
    expect(first.actions[0]?.bindings).not.toBe(second.actions[0]?.bindings)
  })

  it('writes a new template in the role folder, the file naming its context', async () => {
    const fs = memoryFileSystem({ 'Scenes/Main.scene.json': '{}' })
    useProjectStore.setState({ fs })

    const { path, map } = await createInputMapFile({ preset: 'racing' })

    expect(path).toBe('Controls/racing.input.json')
    expect(map.id).toBe('racing')
    expect(await readJson(fs, path)).toMatchObject({ id: 'racing', priority: 20 })
  })
})
