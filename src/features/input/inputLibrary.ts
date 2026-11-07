import { z } from 'zod'
import {
  INPUT_MAP_VERSION,
  type GamepadControl,
  type InputAction,
  type InputBinding,
  type InputMap,
} from '@shared/domain/inputMap'
import { INPUT_PRESET_IDS, inputMapPreset, type InputPresetId } from '@shared/domain/inputPresets'
import { AHEAD, BACK, forward, key, keyAxis, keyVector, LEFT, pad, RIGHT } from '@/runtime/inputMap'
import { familiesFrom, idsOf, mergedFamilies, type TemplateFamily } from '@/model/templateFamily'

/**
 * Every starting point of a control map: AI Desktop Studio's five (`inputPresets`), read from
 * there, and one map per kind of game around them.
 *
 * A new template is a map of its own, which a script reads through its actions. Where one shares an
 * action id with a played context (`move`, `jump`, `steer`…) it keeps that action's kind, so the
 * built-in walker, car or aircraft follows its keys: the higher priority wins the action.
 */

/** A map before its file names it. */
type Written = Omit<InputMap, 'id'>

/** What a game plays with: above the built-in contexts, under a menu pushed over it (100). */
const GAME_PRIORITY = 20

const played = (actions: readonly InputAction[]): Written => ({
  version: INPUT_MAP_VERSION,
  priority: GAME_PRIORITY,
  defaultActive: true,
  actions,
})

/** Off until a script pushes it, then over everything, as AI Desktop Studio's `menu` context is. */
const pushed = (actions: readonly InputAction[]): Written => ({
  version: INPUT_MAP_VERSION,
  priority: 100,
  defaultActive: false,
  actions,
})

const CLICK: InputBinding = { device: 'mouse', control: 'primary' }

const button = (id: string, ...bindings: readonly InputBinding[]): InputAction => ({
  id,
  kind: 'button',
  bindings,
})

const axis1 = (id: string, ...bindings: readonly InputBinding[]): InputAction => ({
  id,
  kind: 'axis1',
  bindings,
})

const axis2 = (id: string, ...bindings: readonly InputBinding[]): InputAction => ({
  id,
  kind: 'axis2',
  bindings,
})

/** W A S D, the arrows and the left stick. Ahead is negative on y, as a stick pushed forward. */
const stick = (id = 'move'): InputAction =>
  axis2(id, ...keyVector(LEFT, RIGHT, 'x'), ...keyVector(AHEAD, BACK, 'y'), pad('leftStick'))

/** I J K L and the right stick: a map cannot bind the mouse's movement, only its button. */
const rightStick = (id = 'look'): InputAction =>
  axis2(
    id,
    ...keyVector(['KeyJ'], ['KeyL'], 'x'),
    ...keyVector(['KeyI'], ['KeyK'], 'y'),
    pad('rightStick'),
  )

const jump = (): InputAction => button('jump', key('Space'), pad('south'))

const run = (): InputAction =>
  button('run', key('ShiftLeft'), key('ShiftRight'), pad('leftStickButton'))

const interact = (control: GamepadControl = 'west'): InputAction =>
  button('interact', key('KeyE'), pad(control))

const pause = (): InputAction => button('pause', key('Escape'), pad('start'))

const steer = (id = 'steer'): InputAction => axis1(id, ...keyAxis(LEFT, RIGHT), pad('leftStickX'))

const climb = (): InputAction => axis1('climb', ...keyAxis(AHEAD, BACK), pad('leftStickY'))

const accelerate = (): InputAction => axis1('accelerate', ...forward(AHEAD), pad('rightTrigger'))

const brake = (): InputAction => axis1('brake', ...forward(BACK), pad('leftTrigger'))

const exit = (): InputAction => button('exit', key('KeyF'), pad('west'))

const changeCamera = (control: GamepadControl = 'north'): InputAction =>
  button('changeCamera', key('KeyV'), pad(control))

/** Two keys and the triggers, one pushing each way. */
const onTriggers = (id: string, negative: string, positive: string): InputAction =>
  axis1(id, ...keyAxis([negative], [positive]), pad('leftTrigger', -1), pad('rightTrigger', 1))

/** Two keys and the shoulders, one pushing each way. */
const onShoulders = (id: string, negative: string, positive: string): InputAction =>
  axis1(id, ...keyAxis([negative], [positive]), pad('leftShoulder', -1), pad('rightShoulder', 1))

/** The camera of a game played from above: its zoom, and its turn around what it looks at. */
const viewFromAbove = (): readonly InputAction[] => [
  stick('pan'),
  onTriggers('zoom', 'KeyF', 'KeyR'),
  axis1('rotate', ...keyAxis(['KeyQ'], ['KeyE']), pad('rightStickX')),
]

const ON_FOOT = {
  firstPersonShooter: played([
    stick(),
    rightStick(),
    jump(),
    run(),
    button('crouch', key('ControlLeft'), key('KeyC'), pad('rightStickButton')),
    button('fire', CLICK, key('KeyF'), pad('rightTrigger')),
    button('aim', key('KeyQ'), pad('leftTrigger')),
    button('reload', key('KeyR'), pad('east')),
    interact(),
    button('melee', key('KeyV'), pad('north')),
    button('grenade', key('KeyG'), pad('leftShoulder')),
    button('nextWeapon', key('Digit2'), pad('rightShoulder')),
    button('previousWeapon', key('Digit1'), pad('dpadLeft')),
    pause(),
  ]),
  thirdPersonAction: played([
    stick(),
    rightStick(),
    jump(),
    run(),
    button('attack', CLICK, key('KeyF'), pad('rightShoulder')),
    button('heavyAttack', key('KeyR'), pad('rightTrigger')),
    button('block', key('KeyQ'), pad('leftShoulder')),
    button('dodge', key('ControlLeft'), pad('east')),
    button('lockOn', key('Tab'), pad('rightStickButton')),
    button('useItem', key('KeyG'), pad('north')),
    interact(),
    pause(),
  ]),
  stealth: played([
    stick(),
    rightStick(),
    run(),
    button('crouch', key('KeyC'), pad('east')),
    button('sneak', key('ControlLeft'), pad('dpadDown')),
    button('takedown', CLICK, key('KeyF'), pad('rightTrigger')),
    button('distract', key('KeyG'), pad('leftShoulder')),
    button('peek', key('KeyQ'), pad('leftTrigger')),
    button('useGadget', key('KeyR'), pad('north')),
    interact(),
    pause(),
  ]),
  survivalCraft: played([
    stick(),
    rightStick(),
    jump(),
    run(),
    button('crouch', key('ControlLeft'), pad('east')),
    button('useTool', CLICK, key('KeyF'), pad('rightTrigger')),
    button('place', key('KeyR'), pad('leftTrigger')),
    interact(),
    button('inventory', key('Tab'), pad('north')),
    button('craft', key('KeyC'), pad('dpadUp')),
    button('nextItem', key('KeyX'), pad('rightShoulder')),
    button('previousItem', key('KeyZ'), pad('leftShoulder')),
    pause(),
  ]),
  topDownRpg: played([
    stick(),
    button('attack', CLICK, key('Space'), pad('south')),
    interact(),
    button('skill1', key('Digit1'), pad('leftShoulder')),
    button('skill2', key('Digit2'), pad('rightShoulder')),
    button('skill3', key('Digit3'), pad('leftTrigger')),
    button('skill4', key('Digit4'), pad('rightTrigger')),
    button('dodge', key('ShiftLeft'), pad('east')),
    button('inventory', key('KeyI'), pad('north')),
    button('map', key('KeyM'), pad('select')),
    button('quests', key('KeyJ'), pad('dpadUp')),
    pause(),
  ]),
  // One hand on W A S D, the other on the arrows, as a keyboard plays two sticks.
  twinStick: played([
    axis2(
      'move',
      ...keyVector(['KeyA'], ['KeyD'], 'x'),
      ...keyVector(['KeyW'], ['KeyS'], 'y'),
      pad('leftStick'),
    ),
    axis2(
      'aim',
      ...keyVector(['ArrowLeft'], ['ArrowRight'], 'x'),
      ...keyVector(['ArrowUp'], ['ArrowDown'], 'y'),
      pad('rightStick'),
    ),
    button('fire', CLICK, key('Space'), pad('rightTrigger')),
    button('dash', key('ShiftLeft'), pad('leftTrigger')),
    button('bomb', key('KeyQ'), pad('rightShoulder')),
    button('nextWeapon', key('KeyE'), pad('leftShoulder')),
    pause(),
  ]),
  // `walk` and not `move`: a side view reads one axis, and the built-in `move` holds two.
  platformer2d: played([
    steer('walk'),
    climb(),
    jump(),
    run(),
    button('attack', key('KeyF'), pad('west')),
    interact('north'),
    pause(),
  ]),
  metroidvania: played([
    steer('walk'),
    climb(),
    jump(),
    button('dash', key('ShiftLeft'), pad('rightTrigger')),
    button('attack', key('KeyF'), pad('west')),
    button('special', key('KeyR'), pad('north')),
    button('heal', key('KeyH'), pad('leftTrigger')),
    interact('dpadUp'),
    button('map', key('KeyM'), pad('select')),
    button('inventory', key('Tab'), pad('rightShoulder')),
    pause(),
  ]),
} satisfies Record<string, Written>

const DRIVING = {
  racing: played([
    steer(),
    accelerate(),
    brake(),
    button('handBrake', key('Space'), pad('south')),
    button('boost', key('ShiftLeft'), pad('east')),
    button('shiftUp', key('KeyE'), pad('rightShoulder')),
    button('shiftDown', key('KeyQ'), pad('leftShoulder')),
    button('lookBack', key('KeyC'), pad('rightStickButton')),
    changeCamera(),
    button('resetCar', key('KeyR'), pad('select')),
    exit(),
    pause(),
  ]),
  kart: played([
    steer(),
    accelerate(),
    brake(),
    button('drift', key('Space'), pad('rightShoulder')),
    button('useItem', key('ShiftLeft'), pad('leftShoulder')),
    button('lookBack', key('KeyC'), pad('north')),
    pause(),
  ]),
  motorbike: played([
    steer(),
    axis1('lean', ...keyAxis(['KeyQ'], ['KeyE']), pad('leftStickY')),
    accelerate(),
    brake(),
    button('rearBrake', key('Space'), pad('leftShoulder')),
    changeCamera(),
    exit(),
    pause(),
  ]),
  boat: played([
    steer('rudder'),
    axis1('throttle', ...keyAxis(BACK, AHEAD), pad('leftTrigger', -1), pad('rightTrigger', 1)),
    button('horn', key('KeyH'), pad('north')),
    button('anchor', key('Space'), pad('south')),
    changeCamera('rightStickButton'),
    exit(),
    pause(),
  ]),
  // A stick pushed forward reads negative, and `drive` runs forward on the positive side.
  tank: played([
    axis1('drive', ...keyAxis(BACK, AHEAD), pad('leftStickY', -1)),
    axis1('turn', ...keyAxis(LEFT, RIGHT), pad('leftStickX')),
    rightStick('turret'),
    button('fire', CLICK, key('Space'), pad('rightTrigger')),
    button('machineGun', key('ShiftLeft'), pad('leftTrigger')),
    button('zoomSight', key('KeyZ'), pad('rightStickButton')),
    exit(),
    pause(),
  ]),
} satisfies Record<string, Written>

const FLYING = {
  helicopter: played([
    onTriggers('collective', 'ControlLeft', 'ShiftLeft'),
    axis1('pitch', ...keyAxis(AHEAD, BACK), pad('rightStickY')),
    axis1('roll', ...keyAxis(LEFT, RIGHT), pad('rightStickX')),
    axis1('yaw', ...keyAxis(['KeyQ'], ['KeyE']), pad('leftStickX')),
    button('engine', key('KeyR'), pad('north')),
    button('landingGear', key('KeyG'), pad('east')),
    changeCamera('rightStickButton'),
    pause(),
  ]),
  fighterJet: played([
    axis1('pitch', ...keyAxis(AHEAD, BACK), pad('leftStickY')),
    axis1('roll', ...keyAxis(LEFT, RIGHT), pad('leftStickX')),
    onShoulders('yaw', 'KeyQ', 'KeyE'),
    onTriggers('throttle', 'ControlLeft', 'ShiftLeft'),
    button('fire', CLICK, key('Space'), pad('south')),
    button('missile', key('KeyF'), pad('east')),
    button('countermeasures', key('KeyC'), pad('west')),
    button('landingGear', key('KeyG'), pad('dpadDown')),
    button('flaps', key('KeyV'), pad('dpadUp')),
    button('lockTarget', key('KeyT'), pad('north')),
    pause(),
  ]),
  spaceFlight: played([
    axis1('pitch', ...keyAxis(['ArrowUp'], ['ArrowDown']), pad('rightStickY')),
    axis1('yaw', ...keyAxis(['ArrowLeft'], ['ArrowRight']), pad('rightStickX')),
    onShoulders('roll', 'KeyQ', 'KeyE'),
    axis2(
      'strafe',
      ...keyVector(['KeyA'], ['KeyD'], 'x'),
      ...keyVector(['KeyR'], ['KeyF'], 'y'),
      pad('leftStick'),
    ),
    onTriggers('throttle', 'KeyS', 'KeyW'),
    button('boost', key('ShiftLeft'), pad('leftStickButton')),
    button('fire', CLICK, key('Space'), pad('south')),
    button('missile', key('KeyG'), pad('east')),
    button('nextTarget', key('KeyT'), pad('north')),
    button('dock', key('KeyL'), pad('west')),
    pause(),
  ]),
  // Mode 2, as drone pilots hold the sticks: height and turn on the left, the tilt on the right.
  drone: played([
    axis1('throttle', ...keyAxis(['KeyS'], ['KeyW']), pad('leftStickY', -1)),
    axis1('yaw', ...keyAxis(['KeyA'], ['KeyD']), pad('leftStickX')),
    axis1('pitch', ...keyAxis(['ArrowUp'], ['ArrowDown']), pad('rightStickY')),
    axis1('roll', ...keyAxis(['ArrowLeft'], ['ArrowRight']), pad('rightStickX')),
    onTriggers('gimbal', 'KeyF', 'KeyR'),
    button('takePhoto', key('Space'), pad('south')),
    button('speedMode', key('ShiftLeft'), pad('rightShoulder')),
    button('returnHome', key('KeyH'), pad('north')),
    pause(),
  ]),
} satisfies Record<string, Written>

const ARCADE = {
  fighting: played([
    stick(),
    button('lightPunch', key('KeyU'), pad('west')),
    button('heavyPunch', key('KeyI'), pad('north')),
    button('lightKick', key('KeyJ'), pad('south')),
    button('heavyKick', key('KeyK'), pad('east')),
    button('block', key('KeyL'), pad('leftShoulder')),
    button('special', key('KeyO'), pad('rightShoulder')),
    button('grab', key('KeyP'), pad('rightTrigger')),
    pause(),
  ]),
  sportsTeam: played([
    stick(),
    run(),
    button('pass', key('Space'), pad('south')),
    button('shoot', CLICK, key('KeyF'), pad('east')),
    button('throughBall', key('KeyR'), pad('north')),
    button('tackle', key('KeyQ'), pad('west')),
    button('switchPlayer', key('Tab'), pad('leftShoulder')),
    pause(),
  ]),
  rhythm: played([
    button('lane1', key('KeyD'), pad('dpadLeft')),
    button('lane2', key('KeyF'), pad('dpadRight')),
    button('lane3', key('KeyJ'), pad('west')),
    button('lane4', key('KeyK'), pad('east')),
    button('special', key('Space'), pad('rightShoulder')),
    pause(),
  ]),
  blockPuzzle: played([
    button('moveLeft', key('ArrowLeft'), key('KeyA'), pad('dpadLeft')),
    button('moveRight', key('ArrowRight'), key('KeyD'), pad('dpadRight')),
    button('softDrop', key('ArrowDown'), key('KeyS'), pad('dpadDown')),
    button('hardDrop', key('Space'), pad('dpadUp')),
    button('rotateClockwise', key('ArrowUp'), key('KeyX'), pad('south')),
    button('rotateCounter', key('KeyZ'), pad('east')),
    button('hold', key('KeyC'), pad('leftShoulder')),
    pause(),
  ]),
  pointAndClick: played([
    stick('cursor'),
    button('select', CLICK, key('Enter'), pad('south')),
    button('cancel', key('Backspace'), pad('east')),
    button('examine', key('KeyE'), pad('north')),
    button('inventory', key('KeyI'), pad('west')),
    button('hint', key('KeyH'), pad('select')),
    pause(),
  ]),
} satisfies Record<string, Written>

const MANAGING = {
  rtsCamera: played([
    ...viewFromAbove(),
    button('select', CLICK, key('Enter'), pad('south')),
    button('command', key('KeyC'), pad('east')),
    button('group1', key('Digit1'), pad('dpadUp')),
    button('group2', key('Digit2'), pad('dpadRight')),
    button('group3', key('Digit3'), pad('dpadDown')),
    button('group4', key('Digit4'), pad('dpadLeft')),
    button('selectAll', key('KeyT'), pad('north')),
    pause(),
  ]),
  tycoonBuilder: played([
    ...viewFromAbove(),
    button('place', CLICK, key('Enter'), pad('south')),
    button('remove', key('Delete'), pad('east')),
    button('rotateObject', key('KeyT'), pad('rightShoulder')),
    button('buildMenu', key('KeyB'), pad('north')),
    button('gameSpeed', key('Space'), pad('leftShoulder')),
    pause(),
  ]),
} satisfies Record<string, Written>

const CAMERA_AND_MENUS = {
  photoMode: pushed([
    stick('moveCamera'),
    onShoulders('raise', 'KeyQ', 'KeyE'),
    rightStick('lookCamera'),
    onTriggers('zoom', 'KeyF', 'KeyR'),
    axis1('tilt', ...keyAxis(['KeyZ'], ['KeyC']), pad('dpadLeft', -1), pad('dpadRight', 1)),
    button('capture', CLICK, key('Space'), pad('south')),
    button('hideInterface', key('KeyH'), pad('north')),
    button('exit', key('Escape'), pad('east')),
  ]),
  cinematicSkip: pushed([
    button('skip', key('Escape'), key('Space'), pad('south')),
    button('skipAll', key('Enter'), pad('start')),
    button('pauseCinematic', key('KeyP'), pad('select')),
  ]),
  dialogue: pushed([
    button('advance', CLICK, key('Space'), key('Enter'), pad('south')),
    button('choiceUp', key('ArrowUp'), key('KeyW'), pad('dpadUp')),
    button('choiceDown', key('ArrowDown'), key('KeyS'), pad('dpadDown')),
    button('skipLine', key('Tab'), pad('east')),
    button('history', key('KeyL'), pad('north')),
  ]),
  menuTabs: pushed([
    stick('navigate'),
    button('confirm', key('Enter'), pad('south')),
    button('back', key('Escape'), pad('east')),
    button('nextTab', key('KeyE'), pad('rightShoulder')),
    button('previousTab', key('KeyQ'), pad('leftShoulder')),
    button('useItem', key('KeyF'), pad('west')),
    button('dropItem', key('KeyX'), pad('north')),
    button('sort', key('KeyR'), pad('select')),
  ]),
  spectator: pushed([
    stick('moveCamera'),
    onTriggers('raise', 'KeyQ', 'KeyE'),
    rightStick('lookCamera'),
    button('fast', key('ShiftLeft'), pad('leftStickButton')),
    button('nextTarget', key('Space'), pad('rightShoulder')),
    button('previousTarget', key('Backspace'), pad('leftShoulder')),
    button('exit', key('Escape'), pad('east')),
  ]),
} satisfies Record<string, Written>

/** In the order they are browsed, past the essentials. */
const FAMILIES = {
  onFoot: ON_FOOT,
  driving: DRIVING,
  flying: FLYING,
  arcade: ARCADE,
  managing: MANAGING,
  cameraAndMenus: CAMERA_AND_MENUS,
}

const MAPS = mergedFamilies(FAMILIES)

export const InputMapTemplate = z.enum([...INPUT_PRESET_IDS, ...idsOf(MAPS)])
export type InputMapTemplate = z.infer<typeof InputMapTemplate>
export const INPUT_MAP_TEMPLATES: readonly InputMapTemplate[] = InputMapTemplate.options

/** The first family is what the « Nouveau document » window's row shows. */
export const INPUT_MAP_FAMILIES: readonly TemplateFamily<InputMapTemplate>[] = [
  { id: 'essentials', templates: INPUT_PRESET_IDS },
  ...familiesFrom(FAMILIES),
]

const isPreset = (id: InputMapTemplate): id is InputPresetId =>
  INPUT_PRESET_IDS.some(preset => preset === id)

/** A map of its own for a template: nothing in it is shared with the next one asked for. */
export function inputMapFromTemplate(id: InputMapTemplate): InputMap {
  return structuredClone(isPreset(id) ? inputMapPreset(id) : { ...MAPS[id], id })
}
