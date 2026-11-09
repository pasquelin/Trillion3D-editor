import type { BindingOverrides } from './command'

/**
 * How each 3D application people already know drives its viewport, as data — ported from AI
 * Desktop Studio, whose own scheme is `studio`.
 *
 * A preset is a PARTIAL layer: it declares only what its application does differently, and
 * everything it says nothing about falls back to the studio's own. That is what lets the editor
 * keep the commands the others have no equivalent for, whichever preset is chosen.
 *
 * Resolution, in order: the studio's default, then the preset, then what the person remapped —
 * which always wins. See `resolveBindings`.
 */
export type NavigationPreset = 'studio' | 'unreal' | 'unity' | 'blender' | 'roblox' | 'custom'

export const NAVIGATION_PRESETS: readonly NavigationPreset[] = [
  'studio',
  'unreal',
  'unity',
  'blender',
  'roblox',
  'custom',
]

/**
 * When the movement keys belong to the camera. `always` is Roblox's, and it is the one that COSTS
 * something: the letters stop being available to the level's commands, which is precisely why
 * Unity and Unreal gate theirs behind a button.
 */
type FlyMode = 'anyButton' | 'rightButton' | 'always'

/** Every scheme but one's own, which is composed rather than declared — see `schemeFor`. */
type DeclaredPreset = Exclude<NavigationPreset, 'custom'>

/** A mouse gesture, spelled as the parts a `PointerEvent` carries. */
export type GestureChord = {
  /** 0 left, 1 middle, 2 right — as `PointerEvent.button` numbers them. */
  button: number
  /** Another button that must already be DOWN, read off `buttons`. */
  held?: number
  alt?: boolean
  shift?: boolean
  ctrl?: boolean
}

export type NavigationScheme = {
  orbit: readonly GestureChord[]
  pan: readonly GestureChord[]
  /** Read BEFORE the two above: a chord that adds a button or a modifier to one of theirs. */
  dolly: readonly GestureChord[]
  /** Read after the three: the left drag that walks a perspective view along the ground — the
   *  vertical motion goes forward and back, the horizontal one turns the head. */
  walk: readonly GestureChord[]
  /** Read FIRST, so its chords stay clear of the others': the rectangle selection. A flat view,
   *  which a walk cannot move, draws it on the walk's chord too. */
  marquee: readonly GestureChord[]
  fly: FlyMode
  /** Only what THIS application binds differently. Everything absent keeps the studio's key. */
  bindings: BindingOverrides
}

/**
 * What a flight with nothing held has to move out of its way. `scene.scale` sits on `S`, which
 * is `back` the moment the letters are the camera's.
 */
const DISPLACED_BY_A_PERMANENT_FLIGHT: BindingOverrides = {
  'scene.scale': 'KeyT',
  // AZERTY's Z sits where QWERTY's W flies forward (ADS's key).
  'scene.display': 'KeyK',
  // Shift is BOOST, so a flight reads ⇧Q as a boosted descent and swallows it whole (ADS's key).
  'scene.quad': 'Shift+KeyU',
}

/** The chords the five schemes are built from, spelled once. */
const ALT_LEFT: readonly GestureChord[] = [{ button: 0, alt: true }]
const ANY_LEFT: readonly GestureChord[] = [{ button: 0 }, { button: 0, alt: true }]
const MIDDLE: readonly GestureChord[] = [{ button: 1 }]
const SHIFT_MIDDLE: readonly GestureChord[] = [{ button: 1, shift: true }]
const ALT_MIDDLE: readonly GestureChord[] = [{ button: 1 }, { button: 1, alt: true }]
const SHIFT_ALT_LEFT: readonly GestureChord[] = [{ button: 0, alt: true, shift: true }]
const ALT_RIGHT: readonly GestureChord[] = [{ button: 2, alt: true }]
const CTRL_MIDDLE: readonly GestureChord[] = [{ button: 1, ctrl: true }]
/** The left button with no Alt: what every scheme orbits with is left to the orbit. */
const PLAIN_LEFT: readonly GestureChord[] = [{ button: 0, alt: false }]
const CTRL_ALT_LEFT: readonly GestureChord[] = [{ button: 0, alt: true, ctrl: true }]
/** The left button whatever is held: for a scheme that spends nothing else on it. */
const ANY_LEFT_ALONE: readonly GestureChord[] = [{ button: 0 }]
/** Available to custom schemes; Unreal itself does not call its two-button vertical move a pan. */
const RIGHT_ONTO_LEFT: readonly GestureChord[] = [{ button: 2, held: 0 }]
/** The three verbs Unity and Unreal put on the same three keys. */
const UNITY_TOOLS: BindingOverrides = {
  'scene.translate': 'KeyW',
  'scene.rotate': 'KeyE',
  'scene.scale': 'KeyR',
}

export const SCHEME_OF: Record<DeclaredPreset, NavigationScheme> = {
  /**
   * The studio's own. Its layer is empty by construction: it IS the fallback every other preset
   * falls back to, so choosing it resets the keys to what the registry declares.
   */
  studio: {
    // The left drag walks, as in the professional editors, and the rectangle moves to Ctrl+Alt: a
    // click still selects — the walk waits for the pointer to leave a click's reach.
    orbit: ALT_LEFT,
    pan: [...MIDDLE, ...SHIFT_ALT_LEFT],
    dolly: ALT_RIGHT,
    walk: PLAIN_LEFT,
    marquee: CTRL_ALT_LEFT,
    fly: 'anyButton',
    bindings: {},
  },
  unreal: {
    orbit: ALT_LEFT,
    // Unreal's middle drag and Maya-style Alt+middle are the same pan here: `MIDDLE` accepts the
    // modifiers it does not name. LMB+RMB moves vertically in Unreal, which is not a pan.
    pan: MIDDLE,
    dolly: ALT_RIGHT,
    walk: PLAIN_LEFT,
    marquee: CTRL_ALT_LEFT,
    fly: 'rightButton',
    // Alt+P is Unreal's Play In Editor, and the key this editor shipped with. W E R free the G
    // the studio translates with: Unreal's Game View takes it back, and its Ungroup ⇧G with it.
    bindings: {
      ...UNITY_TOOLS,
      'scene.play': 'Alt+KeyP',
      'scene.gameView': 'KeyG',
      'scene.ungroup': 'Shift+KeyG',
    },
  },
  unity: {
    orbit: ALT_LEFT,
    pan: ALT_MIDDLE,
    dolly: ALT_RIGHT,
    walk: [],
    marquee: PLAIN_LEFT,
    fly: 'rightButton',
    bindings: UNITY_TOOLS,
  },
  /**
   * The one that orbits on the MIDDLE button, where the others pan with it. Its transform verbs
   * are already the studio's — `G` `R` `S` came from here — so its layer only moves the walk mode
   * and puts the numbered views on the keypad.
   */
  blender: {
    orbit: MIDDLE,
    pan: SHIFT_MIDDLE,
    dolly: CTRL_MIDDLE,
    walk: [],
    // Nothing else of Blender's is on the left button: Alt+left draws the rectangle too.
    marquee: ANY_LEFT_ALONE,
    fly: 'anyButton',
    bindings: {
      'scene.navigate': 'Shift+Backquote',
      'scene.viewFront': 'Numpad1',
      'scene.viewBack': 'Ctrl+Numpad1',
      'scene.viewRight': 'Numpad3',
      'scene.viewLeft': 'Ctrl+Numpad3',
      'scene.viewTop': 'Numpad7',
      'scene.viewBottom': 'Ctrl+Numpad7',
      'scene.frame': 'NumpadDecimal',
      'scene.projection': 'Numpad5',
    },
  },
  /**
   * The only one where the letters are the camera's with nothing held — and so the only one that
   * has to MOVE the command they would otherwise take.
   */
  roblox: {
    orbit: ALT_LEFT,
    pan: MIDDLE,
    dolly: ALT_RIGHT,
    walk: [],
    marquee: PLAIN_LEFT,
    fly: 'always',
    bindings: DISPLACED_BY_A_PERMANENT_FLIGHT,
  },
}

/**
 * The three gestures a person may put where they like, each a NAMED chord rather than a free
 * capture: one gesture per row is all any of the five presets uses.
 */
type CustomOrbit = 'leftAlt' | 'left' | 'middle'
type CustomPan = 'middle' | 'middleShift' | 'leftAltShift'
type CustomDolly = 'altRight' | 'ctrlMiddle' | 'rightOntoLeft'
/** What the left drag does: the rectangle, or the walk with the rectangle on Ctrl+Alt. */
type CustomLeftDrag = 'walk' | 'select'

export const CUSTOM_ORBITS: readonly CustomOrbit[] = ['leftAlt', 'left', 'middle']
export const CUSTOM_PANS: readonly CustomPan[] = ['middle', 'middleShift', 'leftAltShift']
export const CUSTOM_DOLLIES: readonly CustomDolly[] = ['altRight', 'ctrlMiddle', 'rightOntoLeft']
export const FLY_MODES: readonly FlyMode[] = ['anyButton', 'rightButton', 'always']
export const CUSTOM_LEFT_DRAGS: readonly CustomLeftDrag[] = ['walk', 'select']

const ORBIT_CHORD: Record<CustomOrbit, readonly GestureChord[]> = {
  leftAlt: ALT_LEFT,
  left: ANY_LEFT,
  middle: MIDDLE,
}

const PAN_CHORD: Record<CustomPan, readonly GestureChord[]> = {
  middle: MIDDLE,
  middleShift: SHIFT_MIDDLE,
  leftAltShift: SHIFT_ALT_LEFT,
}

const DOLLY_CHORD: Record<CustomDolly, readonly GestureChord[]> = {
  altRight: ALT_RIGHT,
  ctrlMiddle: CTRL_MIDDLE,
  rightOntoLeft: RIGHT_ONTO_LEFT,
}

/** What a person's own scheme is made of. Their KEYS need nothing here: the overrides already are
 * the layer above every preset. */
export type CustomNavigation = {
  orbit: CustomOrbit
  pan: CustomPan
  dolly: CustomDolly
  leftDrag: CustomLeftDrag
  fly: FlyMode
}

export const DEFAULT_CUSTOM: CustomNavigation = {
  orbit: 'leftAlt',
  pan: 'middle',
  dolly: 'altRight',
  leftDrag: 'walk',
  fly: 'anyButton',
}

function sameChord(one: GestureChord, other: GestureChord): boolean {
  return (
    one.button === other.button &&
    (one.alt ?? false) === (other.alt ?? false) &&
    (one.shift ?? false) === (other.shift ?? false) &&
    (one.ctrl ?? false) === (other.ctrl ?? false)
  )
}

/** What a pan keeps once the orbit has taken what they share — Blender's chord where nothing. */
function panApartFrom(
  pan: readonly GestureChord[],
  orbit: readonly GestureChord[],
): readonly GestureChord[] {
  const kept = pan.filter(chord => !orbit.some(other => sameChord(chord, other)))
  return kept.length > 0 ? kept : SHIFT_MIDDLE
}

/**
 * The scheme in force. `custom` is composed from what the person chose; every other preset is
 * the table declared above.
 */
export function schemeFor(preset: NavigationPreset, custom: CustomNavigation): NavigationScheme {
  if (preset !== 'custom') return SCHEME_OF[preset]
  const leftOrbit = custom.orbit === 'left'
  const walks = custom.leftDrag === 'walk' && !leftOrbit
  // Read first, the rectangle keeps off Alt+left wherever the orbit or the pan answers on it.
  const altLeftTaken = custom.orbit === 'leftAlt' || custom.pan === 'leftAltShift'

  return {
    orbit: ORBIT_CHORD[custom.orbit],
    // Orbit wins a chord both name, and the pan falls back rather than emptying: naming the
    // middle button for both is two clicks from the default, and it took panning away in silence.
    pan: panApartFrom(PAN_CHORD[custom.pan], ORBIT_CHORD[custom.orbit]),
    // Kept whole: a dolly is read BEFORE both, so a chord it shares is one it wins.
    dolly: DOLLY_CHORD[custom.dolly],
    // An orbit on the plain left button leaves no drag to walk with, and the rectangle — read
    // first — goes to Ctrl+Alt rather than take that button from it.
    walk: walks ? PLAIN_LEFT : [],
    marquee: walks || leftOrbit ? CTRL_ALT_LEFT : altLeftTaken ? PLAIN_LEFT : ANY_LEFT_ALONE,
    fly: custom.fly,
    // The cost of `always` follows the MODE, not the application that asked for it.
    bindings: custom.fly === 'always' ? DISPLACED_BY_A_PERMANENT_FLIGHT : {},
  }
}
