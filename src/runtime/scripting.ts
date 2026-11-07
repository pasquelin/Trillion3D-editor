/// <reference path="./game.d.ts" />
// With `game.ts` beside it, TypeScript takes `game.d.ts` for that file's output and leaves it
// out of the program; this reference brings the `@game` declarations back.
import type { ActorHandle, ScriptDefinition } from '@game'
import { messageOf } from '@shared/guards'
import type { GameLogLevel, ScriptModule } from './contract'

/**
 * The scripts' side of the runtime: the `@game` module a compiled script reads, and the guarded
 * call of a script's hooks. A hook that throws is logged with its file, actor and line; after
 * `MAX_FAULTS` the script is disarmed, so one broken script never stops the game.
 */

export const GAME_MODULE = '@game'
/** Where compiled scripts read `@game` from (`compile.ts` rewrites their imports to it). */
export const GAME_GLOBAL = '__t3dGame'
export const MAX_FAULTS = 3

/** Publishes the module's runtime values; a script's top level reads them when it is imported. */
export function installGameModule(): void {
  Object.assign(globalThis, {
    [GAME_GLOBAL]: { defineScript: (definition: ScriptDefinition) => definition },
  })
}

type Hooks = Required<Omit<ScriptDefinition, 'props'>>
export type HookName = keyof Hooks

export type ScriptLog = (level: GameLogLevel, text: string) => void

/** One script on one actor. */
export type ScriptInstance = {
  readonly path: string
  readonly actor: string
  readonly definition: ScriptDefinition
  readonly self: ActorHandle
  faults: number
  armed: boolean
}

export function hasHook(instance: ScriptInstance, hook: HookName): boolean {
  return instance.armed && typeof instance.definition[hook] === 'function'
}

/** Runs a hook of the script; whatever it throws (or its promise rejects with) is a fault. */
export function callHook<K extends HookName>(
  instance: ScriptInstance,
  hook: K,
  args: Parameters<Hooks[K]>,
  log: ScriptLog,
): void {
  const fn = instance.definition[hook]
  if (!instance.armed || typeof fn !== 'function') return
  try {
    const result: unknown = Reflect.apply(fn, instance.definition, args)
    if (result instanceof Promise) void settle(result, instance, hook, log)
  } catch (error) {
    fault(instance, hook, error, log)
  }
}

async function settle(
  result: Promise<unknown>,
  instance: ScriptInstance,
  hook: string,
  log: ScriptLog,
) {
  try {
    await result
  } catch (error) {
    fault(instance, hook, error, log)
  }
}

export function fault(
  instance: ScriptInstance,
  hook: string,
  error: unknown,
  log: ScriptLog,
): void {
  if (!instance.armed) return
  instance.faults += 1
  const at = faultLocation(error, instance.path)
  const where = at ? `${instance.path}:${at.line}:${at.column}` : instance.path
  log('error', `${where} (${instance.actor}, ${hook}): ${messageOf(error)}`)
  if (instance.faults < MAX_FAULTS) return
  instance.armed = false
  log('warning', `${instance.path} on ${instance.actor} is stopped after ${MAX_FAULTS} errors`)
}

/** Runs runtime-held callbacks (a timer, an event listener) of a script without letting them out. */
export function guarded(label: string, run: () => void, log: ScriptLog): void {
  try {
    run()
  } catch (error) {
    const at = faultLocation(error, '')
    log('error', `${label}${at ? ` (line ${at.line})` : ''}: ${messageOf(error)}`)
  }
}

/**
 * The script line a stack points at: the first frame in the script's file (its `sourceURL`, or
 * a `.js` of the same name in an exported game) or in a Blob URL module.
 */
export function faultLocation(
  error: unknown,
  path: string,
): { line: number; column: number } | null {
  const stack = error instanceof Error ? (error.stack ?? '') : ''
  const stem = path.replace(/\.[jt]s$/, '')
  for (const frame of stack.split('\n').slice(1)) {
    const mine = (stem && frame.includes(stem)) || frame.includes('blob:')
    const match = mine ? /:(\d+):(\d+)\)?\s*$/.exec(frame) : null
    if (match) return { line: Number(match[1]), column: Number(match[2]) }
  }
  return null
}

/** A loaded module's definition, or why it cannot run. */
export function definitionOf(loaded: ScriptModule, path: string): ScriptDefinition {
  const definition = loaded.default
  if (typeof definition !== 'object' || definition === null)
    throw new Error(`${path} has no default export: end it with export default defineScript({ … })`)
  return definition
}
