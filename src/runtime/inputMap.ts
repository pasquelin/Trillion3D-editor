import { z } from 'zod'
import type { DocumentSource } from './build'
import { isOnFoot, type PlayerMode } from '@/model/level'

/**
 * AI Desktop Studio's control maps (`src/game/runtime/inputMap.ts` and `inputDefaults.ts`, MIT):
 * what a `Controls/<context>.input.json` holds, how one is read, and the three contexts a
 * game plays with no file — the very maps ADS ships, so a project moves between the two apps.
 */

export const INPUT_MAP_VERSION = 2
export const INPUT_MAP_EXTENSION = '.input.json'

/**
 * 🛑 A map written under version 1 is READ, never refused: those files predate the day the
 * built-in contexts became active by default, and `completedAgainst` upgrades them. Any other
 * version is refused, here as in ADS (`INPUT_MAP_VERSIONS`).
 */
const INPUT_MAP_VERSIONS: readonly number[] = [1, INPUT_MAP_VERSION]

const InputMapVersion = z
  .number()
  .refine(version => INPUT_MAP_VERSIONS.includes(version), 'unsupported input map version')

/** The standard mapping's stick order. */
const GamepadAxis = z.enum(['leftStickX', 'leftStickY', 'rightStickX', 'rightStickY'])

/** The standard mapping's button order. */
const GamepadButton = z.enum([
  'south',
  'east',
  'west',
  'north',
  'leftShoulder',
  'rightShoulder',
  'leftTrigger',
  'rightTrigger',
  'select',
  'start',
  'leftStickButton',
  'rightStickButton',
  'dpadUp',
  'dpadDown',
  'dpadLeft',
  'dpadRight',
  'home',
])

/** Every control a binding names: the two sticks whole, then each axis and each button. */
const GamepadControl = z.enum([
  'leftStick',
  'rightStick',
  ...GamepadAxis.options,
  ...GamepadButton.options,
])
export type GamepadControl = z.infer<typeof GamepadControl>

/** Every control, in the order a picker lists them: the sticks whole, then the axes, the buttons. */
export const GAMEPAD_CONTROLS: readonly GamepadControl[] = GamepadControl.options
/** The standard mapping's axes, in its order: `Gamepad.axes` is read by position in this list. */
export const GAMEPAD_AXES: readonly GamepadControl[] = GamepadAxis.options
/** The standard mapping's buttons, in its order: `Gamepad.buttons` is read by position here. */
export const GAMEPAD_BUTTONS: readonly GamepadControl[] = GamepadButton.options

const KeyboardBinding = z.object({
  device: z.literal('keyboard'),
  code: z.string().min(1),
  axis: z.enum(['x', 'y']).optional(),
  scale: z.number().optional(),
})

/** One binding, as a device answers it. The runtime drops one that fails; a document refuses it. */
export const InputBinding = z.discriminatedUnion('device', [
  KeyboardBinding,
  z.object({ device: z.literal('mouse'), control: z.literal('primary') }),
  z.object({
    device: z.literal('gamepad'),
    control: GamepadControl,
    deadZone: z.number().min(0).lt(1).optional(),
    invert: z.boolean().optional(),
    scale: z.number().optional(),
  }),
])
export type InputBinding = z.infer<typeof InputBinding>
export type KeyboardBinding = z.infer<typeof KeyboardBinding>
export type GamepadBinding = Extract<InputBinding, { device: 'gamepad' }>

export const InputActionKind = z.enum(['button', 'axis1', 'axis2'])
export type InputActionKind = z.infer<typeof InputActionKind>

export type InputAction = { id: string; kind: InputActionKind; bindings: readonly InputBinding[] }

export type InputMap = {
  version: number
  id: string
  priority: number
  defaultActive: boolean
  actions: readonly InputAction[]
}

/** What a map is, bindings aside: the frame both readers check whole. */
export const InputMapHead = z.object({
  version: InputMapVersion,
  id: z.string().min(1, 'input map id is required'),
  priority: z.number(),
  defaultActive: z.boolean(),
  actions: z.array(z.unknown()),
})

const ActionHead = z.object({
  id: z.string().min(1, 'input action id is required'),
  kind: InputActionKind,
  bindings: z.array(z.unknown()),
})

const isAxisBinding = (binding: InputBinding): boolean =>
  (binding.device === 'keyboard' && (binding.axis !== undefined || binding.scale !== undefined)) ||
  (binding.device === 'gamepad' && /Stick[XY]?$/.test(binding.control))

/** Whether a binding can answer for an action of this kind (ADS `inputBindingFits`). */
export function inputBindingFits(kind: InputActionKind, binding: InputBinding): boolean {
  if (kind === 'button') return !isAxisBinding(binding)
  if (binding.device === 'mouse') return false
  if (kind === 'axis1') {
    if (binding.device === 'keyboard') return binding.axis === undefined
    // Anything but a two-way stick: a button pushes one way, which is what a half-axis is.
    return binding.control !== 'leftStick' && binding.control !== 'rightStick'
  }
  if (binding.device === 'keyboard') return binding.axis !== undefined
  return binding.control === 'leftStick' || binding.control === 'rightStick'
}

/** A map read off a file: refused whole when its frame is wrong, a binding dropped when it is. */
type ReadInputMap = { ok: true; map: InputMap; dropped: number } | { ok: false; error: string }

export function readInputMap(value: unknown): ReadInputMap {
  const head = InputMapHead.safeParse(value)
  if (!head.success) return { ok: false, error: z.prettifyError(head.error) }
  let dropped = 0
  const actions: InputAction[] = []
  for (const raw of head.data.actions) {
    const action = ActionHead.safeParse(raw)
    if (!action.success) {
      dropped++
      continue
    }
    const bindings: InputBinding[] = []
    for (const one of action.data.bindings) {
      const binding = InputBinding.safeParse(one)
      if (binding.success && inputBindingFits(action.data.kind, binding.data))
        bindings.push(binding.data)
      else dropped++
    }
    actions.push({ id: action.data.id, kind: action.data.kind, bindings })
  }
  return { ok: true, map: { ...head.data, actions }, dropped }
}

export const keyAxis = (
  negative: readonly string[],
  positive: readonly string[],
): KeyboardBinding[] => [
  ...negative.map((code): KeyboardBinding => ({ device: 'keyboard', code, scale: -1 })),
  ...positive.map((code): KeyboardBinding => ({ device: 'keyboard', code, scale: 1 })),
]

export const keyVector = (
  negative: readonly string[],
  positive: readonly string[],
  axis: 'x' | 'y',
) => keyAxis(negative, positive).map((binding): KeyboardBinding => ({ ...binding, axis }))

export const key = (code: string): InputBinding => ({ device: 'keyboard', code })

export const pad = (control: GamepadControl, scale?: number): InputBinding =>
  scale === undefined ? { device: 'gamepad', control } : { device: 'gamepad', control, scale }

export const forward = (codes: readonly string[]): KeyboardBinding[] =>
  codes.map((code): KeyboardBinding => ({ device: 'keyboard', code, scale: 1 }))

export const LEFT = ['KeyA', 'ArrowLeft']
export const RIGHT = ['KeyD', 'ArrowRight']
export const AHEAD = ['KeyW', 'ArrowUp']
export const BACK = ['KeyS', 'ArrowDown']

/** The three contexts a game plays with no file and no script. */
export type PlayedContext = 'character' | 'vehicle' | 'flight'

/** ADS's `PLAYED_INPUT_PRESETS`, binding for binding. */
export const PLAYED_INPUT_PRESETS: Record<PlayedContext, InputMap> = {
  character: {
    version: INPUT_MAP_VERSION,
    id: 'character',
    priority: 0,
    defaultActive: true,
    actions: [
      {
        id: 'move',
        kind: 'axis2',
        // Ahead is NEGATIVE on y, which is what a stick pushed forward reads.
        bindings: [
          ...keyVector(LEFT, RIGHT, 'x'),
          ...keyVector(AHEAD, BACK, 'y'),
          pad('leftStick'),
        ],
      },
      { id: 'look', kind: 'axis2', bindings: [pad('rightStick')] },
      { id: 'jump', kind: 'button', bindings: [key('Space'), pad('south')] },
      {
        id: 'run',
        kind: 'button',
        bindings: [key('ShiftLeft'), key('ShiftRight'), pad('leftStickButton')],
      },
      { id: 'interact', kind: 'button', bindings: [key('KeyE'), pad('west')] },
    ],
  },
  vehicle: {
    version: INPUT_MAP_VERSION,
    id: 'vehicle',
    priority: 10,
    defaultActive: true,
    actions: [
      { id: 'steer', kind: 'axis1', bindings: [...keyAxis(LEFT, RIGHT), pad('leftStickX')] },
      { id: 'accelerate', kind: 'axis1', bindings: [...forward(AHEAD), pad('rightTrigger')] },
      { id: 'brake', kind: 'axis1', bindings: [...forward(BACK), pad('leftTrigger')] },
      { id: 'handBrake', kind: 'button', bindings: [key('Space'), pad('south')] },
      { id: 'exit', kind: 'button', bindings: [key('KeyF'), pad('west')] },
    ],
  },
  flight: {
    version: INPUT_MAP_VERSION,
    id: 'flight',
    priority: 10,
    defaultActive: true,
    actions: [
      // Pulled back is nose up: positive y, no inversion.
      { id: 'pitch', kind: 'axis1', bindings: [...keyAxis(AHEAD, BACK), pad('leftStickY')] },
      { id: 'roll', kind: 'axis1', bindings: [...keyAxis(LEFT, RIGHT), pad('leftStickX')] },
      {
        id: 'yaw',
        kind: 'axis1',
        bindings: [
          ...keyAxis(['KeyQ'], ['KeyE']),
          pad('leftShoulder', -1),
          pad('rightShoulder', 1),
        ],
      },
      // A rate, not a position: the lever is nudged and stays where it was left.
      {
        id: 'throttle',
        kind: 'axis1',
        bindings: [
          ...keyAxis(['ControlLeft'], ['ShiftLeft']),
          pad('leftTrigger', -1),
          pad('rightTrigger', 1),
        ],
      },
    ],
  },
}

const isPlayed = (id: string): id is PlayedContext => Object.hasOwn(PLAYED_INPUT_PRESETS, id)

/**
 * A played context's map completed action by action against the built-in one: an action it does
 * not name is added, and the KIND is the built-in's whatever the file says (a `move` written as
 * `axis1` would leave the walker reading zero). A map older than version 2 takes the built-in's
 * `defaultActive`, as ADS upgrades it.
 */
export function completedAgainst(map: InputMap, built: InputMap): InputMap {
  const kinds = new Map(built.actions.map(action => [action.id, action]))
  const kept = map.actions.map(action => {
    const own = kinds.get(action.id)
    return own && own.kind !== action.kind ? own : action
  })
  const declared = new Set(map.actions.map(action => action.id))
  const missing = built.actions.filter(action => !declared.has(action.id))
  const upgraded =
    map.version === INPUT_MAP_VERSION
      ? {}
      : { version: INPUT_MAP_VERSION, defaultActive: built.defaultActive }
  return { ...map, ...upgraded, actions: [...kept, ...missing] }
}

/** The maps given, completed by the played contexts they leave out. What is given always wins. */
export function withDefaultInputMaps(maps: readonly InputMap[]): InputMap[] {
  const declared = new Set(maps.map(map => map.id))
  const built = Object.values(PLAYED_INPUT_PRESETS).filter(map => !declared.has(map.id))
  return [
    ...maps.map(map =>
      isPlayed(map.id) ? completedAgainst(map, PLAYED_INPUT_PRESETS[map.id]) : map,
    ),
    ...built.map(map => structuredClone(map)),
  ]
}

/** A control map with the file it was read from. */
export type InputMapModule = { path: string; map: InputMap }

/**
 * The control maps of a game: every file listed, and the maps read from them — a file listed
 * whose map was not read is one the reader said it refused, not a missing one.
 */
export type ControlMaps = { listed: readonly string[]; maps: readonly InputMapModule[] }

/** Every control map of the project with its file; one that cannot be read is said and left out. */
export async function readInputMaps(
  source: DocumentSource,
  warn: (text: string) => void,
): Promise<ControlMaps> {
  const paths = await source.list().catch(error => {
    warn(`Control maps could not be listed: ${error instanceof Error ? error.message : error}`)
    return []
  })
  const maps = await Promise.all(
    paths.map(async (path): Promise<InputMapModule[]> => {
      try {
        const read = readInputMap(await source.read(path))
        if (read.ok) {
          if (read.dropped) warn(`${path}: ${read.dropped} binding(s) or action(s) not understood`)
          return [{ path, map: read.map }]
        }
        warn(`${path} is not a control map: ${read.error}`)
      } catch (error) {
        warn(`${path} could not be read: ${error instanceof Error ? error.message : error}`)
      }
      return []
    }),
  )
  return { listed: paths, maps: maps.flat() }
}

/**
 * The maps a game is handed, with any id already taken left out — the FIRST file wins (ADS's
 * `withoutDuplicateInputMapIds`). A duplicate pushed the id twice, and the later file silently
 * decided every action the earlier one declared.
 */
function withoutDuplicateInputMapIds(maps: readonly InputMapModule[]): readonly InputMapModule[] {
  const ids = new Set<string>()
  return maps.filter(one => {
    if (ids.has(one.map.id)) return false
    ids.add(one.map.id)
    return true
  })
}

/**
 * The control maps of a game, with their files — every file read, what a scene's player map is
 * chosen by (`playedInputMaps`) —, a file the game leaves out for a context id another declares
 * first said once.
 */
export async function loadInputMaps(
  source: DocumentSource | undefined,
  warn: (text: string) => void,
): Promise<ControlMaps> {
  if (!source) return { listed: [], maps: [] }
  const read = await readInputMaps(source, warn)
  const kept = withoutDuplicateInputMapIds(read.maps)
  for (const dropped of read.maps.filter(one => !kept.includes(one)))
    warn(`${dropped.path} is left out: another file already declares context ${dropped.map.id}`)
  return read
}

/** The built-in context a player mode plays: on foot the character's, else its machine's. */
function playedContextOf(mode: PlayerMode): PlayedContext {
  if (isOnFoot(mode)) return 'character'
  return mode === 'vehicle' ? 'vehicle' : 'flight'
}

/** A map a scene plays, with the file it came from: none for a built-in context. */
type PlayedInputMap = { map: InputMap; path: string | null }

/**
 * The maps a scene plays, each with its file — what the game folds, and what the Problems panel
 * reads, so it says what Play does. The project's (the first file of a context id), then the
 * built-in contexts they leave out (`withDefaultInputMaps`). `controls`, the scene's game mode's
 * (`gameModeOf`), is the player's map: it stands for the context `mode` plays — active from the
 * start, completed by that context's built-in actions — and every other map of that context is
 * declared but not active, so nothing it binds is overwritten. The other files stay as they are:
 * a script still activates `menu` by name. Null, a file the game does not hold — told to
 * `missing` —, one its reader refused or one left out for a context id an earlier file declares —
 * which the reader and the duplicate already say (`readInputMaps`, `loadInputMaps`, the Problems
 * panel): the project's maps as they come.
 */
export function playedInputMaps(
  { listed, maps }: ControlMaps,
  player: { controls: string | null; mode: PlayerMode },
  missing: (controls: string) => void,
): PlayedInputMap[] {
  const kept = withoutDuplicateInputMapIds(maps)
  const context = playedContextOf(player.mode)
  const chosen = player.controls === null ? null : kept.find(one => one.path === player.controls)
  if (player.controls !== null && !listed.includes(player.controls)) missing(player.controls)
  // A file declaring the context itself already stands for it.
  const standing = chosen && chosen.map.id !== context ? chosen : null
  const given = kept.map(one =>
    one === standing
      ? {
          path: one.path,
          map: {
            ...completedAgainst(one.map, PLAYED_INPUT_PRESETS[context]),
            version: INPUT_MAP_VERSION,
            defaultActive: true,
          },
        }
      : one,
  )
  // Handed back first and in their order, the built-in contexts after them.
  return withDefaultInputMaps(given.map(one => one.map)).map((map, at) => ({
    map: standing && map.id === context ? { ...map, defaultActive: false } : map,
    path: given[at]?.path ?? null,
  }))
}
