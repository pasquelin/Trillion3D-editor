import { z } from 'zod'
import {
  InputActionKind,
  InputBinding,
  inputBindingFits,
  InputMapHead,
  type InputMap,
} from '@/runtime/inputMap'

/**
 * The editor's half of the control-map domain — AI Desktop Studio's `shared/domain/inputMap.ts`:
 * what a document is called, and a reader that REFUSES rather than dropping.
 *
 * 🛑 The shape, the version, the bindings and `inputBindingFits` are the game runtime's
 * (`runtime/inputMap.ts`), read from there and never copied: the runtime drops a binding it cannot
 * play and plays on, a document says so and keeps the file off disk. One schema, two answers.
 */
export {
  INPUT_MAP_EXTENSION,
  INPUT_MAP_VERSION,
  inputBindingFits,
  type GamepadBinding,
  type GamepadControl,
  type InputAction,
  type InputActionKind,
  type InputBinding,
  type InputMap,
  type InputMapModule,
  type KeyboardBinding,
} from '@/runtime/inputMap'

const InputActionFile = z
  .object({
    id: z.string().min(1, 'input action id is required'),
    kind: InputActionKind,
    bindings: z.array(InputBinding),
  })
  .refine(
    action => action.bindings.every(binding => inputBindingFits(action.kind, binding)),
    'input binding does not match its action kind',
  )

/** A `.input.json` as a document holds it: what an action takes and what a save writes. */
export const InputMapFile = InputMapHead.extend({
  actions: z
    .array(InputActionFile)
    .refine(
      actions => new Set(actions.map(action => action.id)).size === actions.length,
      'input action ids must be unique',
    ),
})

/**
 * The runtime's frame, turned into a refusal.
 *
 * A file the editor opens is one a person can be told about; the game reads the same bytes at
 * launch and has nobody to tell, so it drops the binding and plays on. One rule, two answers.
 */
export function inputMapOf(value: unknown): InputMap {
  const read = InputMapFile.safeParse(value)
  if (!read.success) throw new Error(z.prettifyError(read.error))
  return read.data
}
