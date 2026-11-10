import { describe, expect, it } from 'vitest'
import type { PlayerMode } from '@/model/level'
import {
  INPUT_MAP_VERSION,
  loadInputMaps,
  PLAYED_INPUT_PRESETS,
  playedInputMaps,
  readInputMap,
  withDefaultInputMaps,
  type ControlMaps,
  type InputAction,
  type InputMap,
  type InputMapModule,
} from './inputMap'

/** The maps of files every one of which was read. */
const read = (...maps: InputMapModule[]): ControlMaps => ({
  listed: maps.map(one => one.path),
  maps,
})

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
    const { maps } = await loadInputMaps(
      {
        list: async () => ['Controls/flight.input.json', 'Controls/broken.input.json'],
        read: async path => (path.includes('flight') ? PLAYED_INPUT_PRESETS.flight : { nope: 1 }),
      },
      text => said.push(text),
    )
    expect(maps.map(one => one.map.id)).toEqual(['flight'])
    expect(said).toHaveLength(1)
    expect(said[0]).toContain('broken.input.json')
  })

  it('plays a context two files declare from the first, and says the other is left out', async () => {
    const said: string[] = []
    const files = await loadInputMaps(
      {
        list: async () => ['Controls/flight.input.json', 'Controls/copy.input.json'],
        read: async path =>
          path.includes('copy')
            ? { ...PLAYED_INPUT_PRESETS.flight, priority: 99 }
            : PLAYED_INPUT_PRESETS.flight,
      },
      text => said.push(text),
    )
    // Every file is handed on, the player's map is chosen among them; the game plays the first.
    expect(files.maps.map(one => one.path)).toEqual([
      'Controls/flight.input.json',
      'Controls/copy.input.json',
    ])
    const played = playedInputMaps(files, { controls: null, mode: 'aircraft' }, () => {})
    expect(played.filter(one => one.map.id === 'flight')).toEqual([
      { path: 'Controls/flight.input.json', map: PLAYED_INPUT_PRESETS.flight },
    ])
    expect(said).toEqual([
      'Controls/copy.input.json is left out: another file already declares context flight',
    ])
  })

  it('does not call missing a player map left out for a context id an earlier file declares', async () => {
    const missing: string[] = []
    const files = read(
      { path: 'Controls/a.input.json', map: map({ id: 'hero' }) },
      { path: 'Controls/b.input.json', map: map({ id: 'hero', priority: 3 }) },
    )
    playedInputMaps(files, { controls: 'Controls/b.input.json', mode: 'firstPerson' }, path =>
      missing.push(path),
    )
    expect(missing).toEqual([])
  })
})

describe("the player's control map of a scene", () => {
  const own = map({ id: 'hero', priority: 0, defaultActive: false, actions: [] })
  const modules = read(
    { path: 'Controls/hero.input.json', map: own },
    { path: 'Controls/menu.input.json', map: map({ id: 'menu', defaultActive: false }) },
  )
  const maps = (played: { map: InputMap }[]) => played.map(one => one.map)

  it('stands for the context played, active from the start, completed by its actions', () => {
    const played = playedInputMaps(
      modules,
      { controls: 'Controls/hero.input.json', mode: 'thirdPerson' },
      () => {},
    )
    const hero = played.find(one => one.map.id === 'hero')
    expect(hero?.path).toBe('Controls/hero.input.json')
    expect(hero?.map.defaultActive).toBe(true)
    expect(hero?.map.actions.map(action => action.id)).toEqual(
      PLAYED_INPUT_PRESETS.character.actions.map(action => action.id),
    )
    // The built-in walker it replaces is declared, not active: nothing it binds is overwritten.
    expect(played.find(one => one.map.id === 'character')?.map.defaultActive).toBe(false)
    // The other files stay as they are, for the scripts that activate them.
    expect(played.find(one => one.map.id === 'menu')?.map.defaultActive).toBe(false)
  })

  it('leaves the maps as they come without one, or for a file the game does not hold', () => {
    const said: string[] = []
    const asTheyCome = maps(playedInputMaps(modules, { controls: null, mode: 'vehicle' }, () => {}))
    expect(asTheyCome).toEqual(withDefaultInputMaps(modules.maps.map(one => one.map)))
    const missing: { controls: string; mode: PlayerMode } = {
      controls: 'Controls/gone.input.json',
      mode: 'vehicle',
    }
    expect(maps(playedInputMaps(modules, missing, text => said.push(text)))).toEqual(asTheyCome)
    expect(said).toHaveLength(1)
  })

  it('names no file for the built-in contexts it adds', () => {
    const played = playedInputMaps(read(), { controls: null, mode: 'firstPerson' }, () => {})
    expect(played.map(one => one.path)).toEqual(played.map(() => null))
    expect(played.map(one => one.map.id)).toEqual(Object.keys(PLAYED_INPUT_PRESETS))
  })

  it('stands over the vehicle in vehicle mode, not over the walker', () => {
    const played = playedInputMaps(
      modules,
      { controls: 'Controls/hero.input.json', mode: 'vehicle' },
      () => {},
    )
    expect(played.find(one => one.map.id === 'hero')?.map.actions.map(action => action.id)).toEqual(
      PLAYED_INPUT_PRESETS.vehicle.actions.map(action => action.id),
    )
  })

  it('calls missing no player map a file holds that its reader refused', () => {
    const missing: string[] = []
    const refused = { listed: ['Controls/hero.input.json'], maps: [] }
    playedInputMaps(refused, { controls: 'Controls/hero.input.json', mode: 'firstPerson' }, path =>
      missing.push(path),
    )
    expect(missing).toEqual([])
  })
})
