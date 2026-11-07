import type { GameInput } from './input'

/**
 * The engine's `character` controls walk and jump off the keyboard alone, keys fixed
 * (`characterControls.ts`: W A S D, the arrows, Space), with no way to hand them a direction. So
 * the game takes those keys from them (`GameInput.withhold`) and hands them, each frame, the keys
 * that say what the control map's `move` and `jump` say — a gamepad, a rebinding, a script's
 * `walk` and `jump` — the way ADS's character controller reads its actions
 * (docs/fr/ecarts-moteur.md).
 */

/** Every key the engine's character reads to walk and jump. */
export const CHARACTER_KEYS = [
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]

/** A stick pushed past this share of its travel holds the key: the engine walks at one pace. */
const PUSHED = 0.35

/** The keys that walk the way a stick points, ahead being negative on y. */
export function keysOfWalk(x: number, y: number): string[] {
  const keys: string[] = []
  if (y < -PUSHED) keys.push('KeyW')
  if (y > PUSHED) keys.push('KeyS')
  if (x < -PUSHED) keys.push('KeyA')
  if (x > PUSHED) keys.push('KeyD')
  return keys
}

type CharacterKeys = {
  /** The keys held from now on: those of `walk`, and Space while `jump` holds. */
  hold(walk: { x: number; y: number }, jump: boolean): void
  dispose(): void
}

export function createCharacterKeys(
  input: Pick<GameInput, 'feed' | 'withhold'>,
  view: Window | null,
): CharacterKeys {
  input.withhold(CHARACTER_KEYS)
  const fed = new Set<string>()
  const release = () => {
    for (const code of fed) input.feed('keyup', code)
    fed.clear()
  }
  // The window let go of the keys: the controls are let go of them too, whatever they make of it.
  view?.addEventListener('blur', release)
  return {
    hold(walk, jump) {
      const wanted = new Set(keysOfWalk(walk.x, walk.y))
      if (jump) wanted.add('Space')
      for (const code of [...fed])
        if (!wanted.has(code)) {
          input.feed('keyup', code)
          fed.delete(code)
        }
      for (const code of wanted)
        if (!fed.has(code)) {
          input.feed('keydown', code)
          fed.add(code)
        }
    },
    dispose() {
      view?.removeEventListener('blur', release)
      release()
      input.withhold([])
    },
  }
}
