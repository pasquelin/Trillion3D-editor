import { vi } from 'vitest'

/**
 * The setup of the files that share one worker (`vitest.config.shared.ts`): each starts as if the
 * worker were new. Its modules are evaluated again, so no store, registry or half-mocked importer
 * comes from the file before — vitest forgets a file's mocks, not the modules that took them. The
 * clock is the real one, no timer of an earlier file is pending, and `globalThis` and `navigator`
 * hold what the worker's first file found.
 * What stays shared is Node itself and the packages of `node_modules`: the time the run saves.
 */

type Members = Map<PropertyKey, PropertyDescriptor>
type Kept = { members: Map<object, Members>; timers: Set<Timer> }
type Timer = ReturnType<typeof setTimeout>

/** On `globalThis`, because this module is evaluated again for every file. */
const KEPT = Symbol.for('t3d.sharedWorker.kept')

/** The runner's own members live from file to file: they are named after it, or symbols. */
const isRunners = (key: PropertyKey): boolean => typeof key === 'symbol' || /vitest/i.test(`${key}`)

function membersOf(object: object): Members {
  const members: Members = new Map()
  for (const key of Reflect.ownKeys(object)) {
    const descriptor = Reflect.getOwnPropertyDescriptor(object, key)
    if (descriptor && !isRunners(key)) members.set(key, descriptor)
  }
  return members
}

const sameMember = (a: PropertyDescriptor | undefined, b: PropertyDescriptor): boolean =>
  a !== undefined && a.value === b.value && a.get === b.get && a.set === b.set

function restore(object: object, before: Members): void {
  const now = membersOf(object)
  for (const key of now.keys()) if (!before.has(key)) Reflect.deleteProperty(object, key)
  for (const [key, descriptor] of before) {
    if (!sameMember(now.get(key), descriptor)) Object.defineProperty(object, key, descriptor)
  }
}

/**
 * Records every timer set from now on: a worker of its own dies with its file, and a wait that file
 * gave up on with it. Here it would end in the middle of another file, as an error of that one.
 */
function recordTimers(): Set<Timer> {
  const timers = new Set<Timer>()
  for (const name of ['setTimeout', 'setInterval']) {
    const recorded = new Proxy(Reflect.get(globalThis, name), {
      apply(set, self, args) {
        const timer: Timer = Reflect.apply(set, self, args)
        timers.add(timer)
        return timer
      },
    })
    Object.defineProperty(globalThis, name, {
      ...Reflect.getOwnPropertyDescriptor(globalThis, name),
      value: recorded,
    })
  }
  return timers
}

function firstFile(): Kept {
  const timers = recordTimers()
  return { members: new Map([globalThis, navigator].map(one => [one, membersOf(one)])), timers }
}

export function startAsNewWorker(): void {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  // `as`: only this function writes the member, and always a `Kept`.
  const known = Reflect.get(globalThis, KEPT) as Kept | undefined
  const { members, timers } = known ?? firstFile()
  if (!known) Reflect.set(globalThis, KEPT, { members, timers })
  for (const [object, before] of members) restore(object, before)
  for (const timer of timers) clearTimeout(timer)
  timers.clear()
  vi.resetModules()
}

startAsNewWorker()
