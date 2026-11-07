import { clamp } from '@shared/numeric'
import {
  GAMEPAD_AXES,
  GAMEPAD_BUTTONS,
  type GamepadBinding,
  type InputAction,
  type InputBinding,
  type InputMap,
} from './inputMap'

/**
 * Named actions over the active control maps, as AI Desktop Studio resolves them
 * (`src/game/runtime/inputMaps.ts`, `inputActions.ts`, `inputContexts.ts`, MIT): the maps of the
 * active contexts folded lowest priority first, so the highest writes last and wins; half-axes
 * summed, a stick winning by magnitude; and the edge of a button, which a held value cannot carry.
 */

export type Vector2 = { x: number; y: number }

/** One standard gamepad as `navigator.getGamepads()` reads it. */
export type GamepadState = {
  mapping: string
  axes: readonly number[]
  /** Each button's value, 0 to 1. */
  buttons: readonly number[]
}

/** What the maps are resolved against, once a frame. */
type RawInput = {
  held: ReadonlySet<string>
  /** Keys that went down since the last frame, even if already up again: a 20 ms tap counts. */
  tapped?: ReadonlySet<string>
  pointerDown?: boolean
  gamepads?: readonly GamepadState[]
}

type ActionValue = boolean | number | Vector2

export type InputActions = {
  /** Reads the frame's input: called once a frame, what the edges are measured against. */
  sample(input: RawInput): void
  button(id: string): boolean
  pressed(id: string): boolean
  released(id: string): boolean
  axis(id: string): number
  axis2(id: string): Vector2
  push(id: string): void
  pop(id: string): void
  active(): readonly string[]
}

const ZERO: Vector2 = { x: 0, y: 0 }
/** What a gamepad binding reads as rest below, when it names no dead zone of its own. */
export const DEFAULT_GAMEPAD_DEAD_ZONE = 0.15

const BUTTON_INDEX = new Map(GAMEPAD_BUTTONS.map((control, index) => [control, index]))
const AXIS_INDEX = new Map(GAMEPAD_AXES.map((control, index) => [control, index]))

const stronger = (one: number, other: number) => (Math.abs(other) > Math.abs(one) ? other : one)

/** Across controllers only: two equal opposite pushes cancel rather than the first one winning. */
function strongestAcross(one: number, other: number): number {
  if (Math.abs(other) === Math.abs(one)) return one === -other ? 0 : one
  return stronger(one, other)
}

const strongerVector = (one: Vector2, other: Vector2): Vector2 => ({
  x: stronger(one.x, other.x),
  y: stronger(one.y, other.y),
})

/** A key, a button, a trigger: what can only push one way. Halves sum where sticks compete. */
const isHalfAxis = (binding: InputBinding) =>
  binding.device !== 'gamepad' || BUTTON_INDEX.has(binding.control)

function rawGamepadAxis(gamepad: GamepadState, binding: GamepadBinding): number {
  if (gamepad.mapping !== 'standard') return 0
  const button = BUTTON_INDEX.get(binding.control)
  if (button !== undefined) return gamepad.buttons[button] ?? 0
  const axis = AXIS_INDEX.get(binding.control)
  return axis === undefined ? 0 : (gamepad.axes[axis] ?? 0)
}

function rawGamepadVector(gamepad: GamepadState, binding: GamepadBinding): Vector2 {
  if (gamepad.mapping !== 'standard') return ZERO
  if (binding.control !== 'leftStick' && binding.control !== 'rightStick') return ZERO
  const offset = binding.control === 'leftStick' ? 0 : 2
  return { x: gamepad.axes[offset] ?? 0, y: gamepad.axes[offset + 1] ?? 0 }
}

/** Dead zone, then invert, then scale. */
function shaped(raw: number, binding: GamepadBinding): number {
  if (Math.abs(raw) <= (binding.deadZone ?? DEFAULT_GAMEPAD_DEAD_ZONE)) return 0
  return (binding.invert ? -raw : raw) * (binding.scale ?? 1)
}

function axisOf(binding: InputBinding, input: RawInput): number {
  if (binding.device === 'keyboard') return input.held.has(binding.code) ? (binding.scale ?? 1) : 0
  if (binding.device !== 'gamepad') return 0
  const raw = (input.gamepads ?? []).reduce(
    (strongest, gamepad) => strongestAcross(strongest, rawGamepadAxis(gamepad, binding)),
    0,
  )
  return shaped(raw, binding)
}

function vectorOf(binding: InputBinding, input: RawInput): Vector2 {
  if (binding.device === 'keyboard') {
    if (!input.held.has(binding.code)) return ZERO
    const value = binding.scale ?? 1
    return binding.axis === 'x' ? { x: value, y: 0 } : { x: 0, y: value }
  }
  if (binding.device !== 'gamepad') return ZERO
  const vector = (input.gamepads ?? []).reduce<Vector2>((strongest, gamepad) => {
    const raw = rawGamepadVector(gamepad, binding)
    return { x: strongestAcross(strongest.x, raw.x), y: strongestAcross(strongest.y, raw.y) }
  }, ZERO)
  return { x: shaped(vector.x, binding), y: shaped(vector.y, binding) }
}

function buttonOf(binding: InputBinding, input: RawInput): boolean {
  if (binding.device === 'keyboard') return input.held.has(binding.code)
  if (binding.device === 'mouse') return input.pointerDown === true
  return axisOf(binding, input) > 0.5
}

function valueOf(action: InputAction, input: RawInput): ActionValue {
  if (action.kind === 'button') return action.bindings.some(binding => buttonOf(binding, input))
  if (action.kind === 'axis1') {
    let halves = 0
    let axes = 0
    for (const binding of action.bindings) {
      const value = axisOf(binding, input)
      if (isHalfAxis(binding)) halves += value
      else axes = stronger(axes, value)
    }
    return stronger(clamp(halves, -1, 1), axes)
  }
  const halves = { x: 0, y: 0 }
  let axes = ZERO
  for (const binding of action.bindings) {
    const value = vectorOf(binding, input)
    if (isHalfAxis(binding)) {
      halves.x += value.x
      halves.y += value.y
    } else axes = strongerVector(axes, value)
  }
  return strongerVector({ x: clamp(halves.x, -1, 1), y: clamp(halves.y, -1, 1) }, axes)
}

/** The contexts in service when a game starts: those their maps declare active by default. */
export const defaultActiveContexts = (maps: readonly InputMap[]): string[] =>
  maps.filter(map => map.defaultActive).map(map => map.id)

/**
 * The active maps, lowest priority first: the order they are folded in. The sort is stable, so
 * at equal priority the maps keep the order they were given — the project's — and the later wins.
 */
export function orderedMaps(maps: readonly InputMap[], active: readonly string[]): InputMap[] {
  return maps
    .filter(map => active.includes(map.id))
    .sort((one, other) => one.priority - other.priority)
}

/** An action two active maps declare: `by`, folded later, writes it over `overwritten`. */
type InputOverwrite = { action: string; overwritten: InputMap; by: InputMap }

/**
 * Every action the fold of `ordered` overwrites, in the order it happens — the ONE spelling of the
 * rule: the game says the first of each action, the editor's Problems panel shows them all before
 * a game runs.
 */
export function inputOverwrites(ordered: readonly InputMap[]): InputOverwrite[] {
  const owner = new Map<string, InputMap>()
  const overwrites: InputOverwrite[] = []
  for (const map of ordered)
    for (const action of map.actions) {
      const before = owner.get(action.id)
      if (before) overwrites.push({ action: action.id, overwritten: before, by: map })
      owner.set(action.id, map)
    }
  return overwrites
}

function resolveMaps(ordered: readonly InputMap[], input: RawInput): Record<string, ActionValue> {
  const values: Record<string, ActionValue> = {}
  for (const map of ordered)
    for (const action of map.actions) values[action.id] = valueOf(action, input)
  return values
}

const isVector = (value: ActionValue | undefined): value is Vector2 =>
  typeof value === 'object' && value !== null

/**
 * `report` hears, once each, what an author would otherwise never learn: a context pushed that no
 * map declares, and an action a higher context overwrites.
 */
export function createInputActions(
  maps: readonly InputMap[],
  report?: (text: string) => void,
): InputActions {
  const known = new Set(maps.map(map => map.id))
  const said = new Set<string>()
  const say = (key: string, text: string) => {
    if (!report || said.has(key)) return
    said.add(key)
    report(text)
  }
  let active: readonly string[] = defaultActiveContexts(maps)
  let ordered = orderedMaps(maps, active)
  let current: Record<string, ActionValue> = {}
  let previous: Record<string, ActionValue> = {}
  let touched: Record<string, ActionValue> = {}

  const reorder = () => {
    ordered = orderedMaps(maps, active)
    for (const { action, overwritten, by } of inputOverwrites(ordered))
      say(
        `over:${action}`,
        `action ${action} of context ${overwritten.id} is overwritten by context ${by.id}`,
      )
  }
  reorder()

  const held = (values: Record<string, ActionValue>, id: string) => values[id] === true

  return {
    sample(input) {
      previous = current
      current = resolveMaps(ordered, input)
      touched = input.tapped?.size
        ? resolveMaps(ordered, { ...input, held: new Set([...input.held, ...input.tapped]) })
        : current
    },
    button: id => held(current, id),
    pressed: id => (held(current, id) || held(touched, id)) && !held(previous, id),
    released: id => !held(current, id) && (held(previous, id) || held(touched, id)),
    axis(id) {
      const value = current[id]
      return typeof value === 'number' ? value : 0
    },
    axis2(id) {
      const value = current[id]
      return isVector(value) ? { ...value } : { ...ZERO }
    },
    push(id) {
      if (!known.has(id))
        return say(
          `push:${id}`,
          `input context ${id} is not declared by any control map, so pushing it does nothing`,
        )
      if (active.includes(id)) return
      active = [...active, id]
      reorder()
    },
    pop(id) {
      if (!active.includes(id)) return
      active = active.filter(one => one !== id)
      reorder()
    },
    active: () => active,
  }
}
