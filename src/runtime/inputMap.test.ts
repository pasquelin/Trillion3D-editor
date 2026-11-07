import { describe, expect, it } from 'vitest'
import {
  INPUT_MAP_VERSION,
  loadInputMaps,
  PLAYED_INPUT_PRESETS,
  readInputMap,
  withDefaultInputMaps,
  type InputAction,
  type InputMap,
} from './inputMap'

const map = (patch: Partial<InputMap>): InputMap => ({
  version: INPUT_MAP_VERSION,
  id: 'vehicle',
  priority: 10,
  defaultActive: true,
  actions: [],
  ...patch,
})

describe('readInputMap', () => {
  it('reads an ADS control map file as it is written', () => {
    const file = JSON.parse(JSON.stringify(PLAYED_INPUT_PRESETS.flight))
    expect(readInputMap(file)).toEqual({ ok: true, map: PLAYED_INPUT_PRESETS.flight, dropped: 0 })
  })

  it('drops a binding a device cannot answer, or one of the wrong shape, and keeps the rest', () => {
    const read = readInputMap({
      ...map({}),
      actions: [
        {
          id: 'steer',
          kind: 'axis1',
          bindings: [
            { device: 'keyboard', code: 'KeyA', scale: -1 },
            { device: 'gamepad', control: 'paddle' },
            { device: 'gamepad', control: 'leftStick' },
          ],
        },
      ],
    })
    expect(read.ok && read.map.actions[0]?.bindings).toEqual([
      { device: 'keyboard', code: 'KeyA', scale: -1 },
    ])
    expect(read.ok && read.dropped).toBe(2)
  })

  it('refuses a file that is no control map, with a reason', () => {
    const read = readInputMap({ id: 'menu', actions: [] })
    expect(read.ok).toBe(false)
  })
})

describe('withDefaultInputMaps', () => {
  it('plays the three ADS contexts when the project declares none', () => {
    expect(withDefaultInputMaps([]).map(one => one.id)).toEqual(['character', 'vehicle', 'flight'])
  })

  it('keeps what a file gives, and completes a played context action by action', () => {
    const steer: InputAction = { id: 'steer', kind: 'axis1', bindings: [] }
    const own = map({ actions: [steer, { id: 'accelerate', kind: 'button', bindings: [] }] })
    const vehicle = withDefaultInputMaps([own]).find(one => one.id === 'vehicle')
    // The file's own binding list stands, even empty; a kind the controller cannot read does not.
    expect(vehicle?.actions.find(one => one.id === 'steer')).toEqual(steer)
    expect(vehicle?.actions.find(one => one.id === 'accelerate')?.kind).toBe('axis1')
    expect(vehicle?.actions.map(one => one.id)).toContain('handBrake')
  })

  it('wakes a map written before version 2, as ADS upgrades it', () => {
    const old = map({ version: 1, defaultActive: false })
    expect(withDefaultInputMaps([old])[0]?.defaultActive).toBe(true)
  })

  it('leaves a context of the project’s own alone', () => {
    const menu = map({ id: 'menu', defaultActive: false })
    expect(withDefaultInputMaps([menu])[0]).toEqual(menu)
  })
})

describe('loadInputMaps', () => {
  it('reads every listed file, and says which one it could not', async () => {
    const said: string[] = []
    const maps = await loadInputMaps(
      {
        list: async () => ['Controls/flight.input.json', 'Controls/broken.input.json'],
        read: async path => (path.includes('flight') ? PLAYED_INPUT_PRESETS.flight : { nope: 1 }),
      },
      text => said.push(text),
    )
    expect(maps.map(one => one.id)).toEqual(['flight'])
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('broken.input.json')
  })

  it('plays a context two files declare from the first, and says the other is left out', async () => {
    const said: string[] = []
    const maps = await loadInputMaps(
      {
        list: async () => ['Controls/flight.input.json', 'Controls/copy.input.json'],
        read: async path =>
          path.includes('copy')
            ? { ...PLAYED_INPUT_PRESETS.flight, priority: 99 }
            : PLAYED_INPUT_PRESETS.flight,
      },
      text => said.push(text),
    )
    expect(maps).toEqual([PLAYED_INPUT_PRESETS.flight])
    expect(said).toEqual([
      'Controls/copy.input.json is left out: another file already declares context flight',
    ])
  })
})
