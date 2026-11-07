import { describe, expect, it } from 'vitest'
import { createInputActions, type GamepadState } from './inputActions'
import { INPUT_MAP_VERSION, withDefaultInputMaps, type InputMap } from './inputMap'

const played = () => createInputActions(withDefaultInputMaps([]))
const keys = (...codes: string[]) => ({ held: new Set(codes) })

/** A standard pad with its axes and buttons, each named by its index. */
const pad = (axes: number[], buttons: Record<number, number> = {}): GamepadState => ({
  mapping: 'standard',
  axes,
  buttons: Array.from({ length: 17 }, (_, at) => buttons[at] ?? 0),
})

describe('createInputActions', () => {
  it('walks ahead on W, ahead being negative on y as a stick reads', () => {
    const actions = played()
    actions.sample(keys('KeyW', 'KeyD'))
    expect(actions.axis2('move')).toEqual({ x: 1, y: -1 })
  })

  it('sums opposite half-axes to nothing', () => {
    const actions = played()
    actions.sample(keys('KeyA', 'KeyD'))
    expect(actions.axis('steer')).toBe(0)
    actions.sample(keys('KeyW'))
    expect(actions.axis('accelerate') - actions.axis('brake')).toBe(1)
  })

  it('reads a stick past its dead zone, and the stronger of a stick and the keys', () => {
    const actions = played()
    actions.sample({ held: new Set(), gamepads: [pad([0.1, 0, 0, 0])] })
    expect(actions.axis('steer')).toBe(0)
    actions.sample({ held: new Set(), gamepads: [pad([-0.6, 0, 0, 0])] })
    expect(actions.axis('steer')).toBe(-0.6)
    actions.sample({ held: new Set(['KeyD']), gamepads: [pad([-0.6, 0, 0, 0])] })
    expect(actions.axis('steer')).toBe(1)
  })

  it('reads triggers as a throttle lever, scaled apart', () => {
    const actions = played()
    actions.sample({ held: new Set(), gamepads: [pad([0, 0, 0, 0], { 6: 1 })] })
    expect(actions.axis('throttle')).toBe(-1)
  })

  it('gives a button its edges, and a tap between two frames still presses it', () => {
    const actions = played()
    actions.sample(keys())
    actions.sample({ held: new Set(), tapped: new Set(['Space']) })
    expect(actions.pressed('jump')).toBe(true)
    expect(actions.button('jump')).toBe(false)
    actions.sample(keys('Space'))
    actions.sample(keys())
    expect(actions.released('jump')).toBe(true)
  })

  it('lets a pushed context of higher priority overwrite an action, and says so once', () => {
    const said: string[] = []
    const menu: InputMap = {
      version: INPUT_MAP_VERSION,
      id: 'menu',
      priority: 20,
      defaultActive: false,
      actions: [{ id: 'jump', kind: 'button', bindings: [{ device: 'keyboard', code: 'Enter' }] }],
    }
    const actions = createInputActions(withDefaultInputMaps([menu]), text => said.push(text))
    actions.push('menu')
    actions.sample(keys('Space'))
    expect(actions.button('jump')).toBe(false)
    actions.pop('menu')
    actions.sample(keys('Space'))
    expect(actions.button('jump')).toBe(true)
    actions.push('menu')
    actions.push('nowhere')
    expect(said.filter(text => text.includes('overwritten'))).toHaveLength(1)
    expect(said.some(text => text.includes('nowhere'))).toBe(true)
  })
})
