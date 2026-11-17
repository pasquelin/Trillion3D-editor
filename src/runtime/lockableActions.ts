import type { InputActions } from './inputActions'

const REST = { x: 0, y: 0 }

/**
 * The control map's actions as the player's avatar reads them (`character.ts`, `avatarRig.ts`): at
 * rest while `locked` says so — no walk, jump, drive nor flight of the player's —, else the game's
 * own as they stand, the maps a scene plays read anew (`useMaps`). Scripts read the keys as ever.
 */
export function lockableActions(
  input: { readonly actions: InputActions },
  locked: () => boolean,
): { readonly actions: InputActions } {
  const resting: InputActions = {
    sample: raw => input.actions.sample(raw),
    button: () => false,
    pressed: () => false,
    released: () => false,
    axis: () => 0,
    axis2: () => REST,
    push: id => input.actions.push(id),
    pop: id => input.actions.pop(id),
    active: () => input.actions.active(),
  }
  return {
    get actions() {
      return locked() ? resting : input.actions
    },
  }
}
