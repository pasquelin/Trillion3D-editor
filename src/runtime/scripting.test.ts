import type { ActorHandle, Game, ScriptDefinition } from '@game'
import { describe, expect, it } from 'vitest'
import type { GameLogLevel } from './contract'
import { callHook, faultLocation, guarded, MAX_FAULTS, type ScriptInstance } from './scripting'

// The hooks under test never touch their arguments: empty stand-ins are enough.
const self = {} as ActorHandle
const game = {} as Game

function instanceOf(definition: ScriptDefinition): ScriptInstance {
  return {
    path: 'Scripts/Broken.ts',
    actor: 'Crate',
    definition,
    self,
    faults: 0,
    armed: true,
  }
}

function recorder() {
  const lines: { level: GameLogLevel; text: string }[] = []
  return { lines, log: (level: GameLogLevel, text: string) => void lines.push({ level, text }) }
}

describe('script faults', () => {
  it('logs each fault with the script, the actor and the hook, then disarms the script', () => {
    let calls = 0
    const instance = instanceOf({
      onUpdate() {
        calls++
        throw new Error('boom')
      },
    })
    const { lines, log } = recorder()
    for (let frame = 0; frame < 10; frame++)
      callHook(instance, 'onUpdate', [self, game, 1 / 60], log)
    expect(calls).toBe(MAX_FAULTS)
    expect(instance.armed).toBe(false)
    expect(lines.filter(line => line.level === 'error')).toHaveLength(MAX_FAULTS)
    expect(lines[0]?.text).toMatch(/^Scripts\/Broken\.ts.*\(Crate, onUpdate\): boom$/)
    expect(lines.at(-1)).toEqual({ level: 'warning', text: expect.stringContaining('stopped') })
  })

  it('stops every hook of a disarmed script, not only the one that failed', () => {
    let started = false
    const instance = instanceOf({
      onStart() {
        started = true
      },
    })
    instance.armed = false
    callHook(instance, 'onStart', [self, game], recorder().log)
    expect(started).toBe(false)
  })

  it('counts a rejected async hook as a fault', async () => {
    const instance = instanceOf({
      async onStart() {
        throw new Error('later')
      },
    })
    const { lines, log } = recorder()
    callHook(instance, 'onStart', [self, game], log)
    await Promise.resolve()
    await Promise.resolve()
    expect(instance.faults).toBe(1)
    expect(lines[0]?.text).toContain('later')
  })

  it('keeps a throwing timer or listener from escaping', () => {
    const { lines, log } = recorder()
    expect(() =>
      guarded(
        'game.after',
        () => {
          throw new TypeError('nope')
        },
        log,
      ),
    ).not.toThrow()
    expect(lines[0]?.text).toContain('game.after')
  })

  it("reads the script's line from the stack, its sourceURL or a Blob URL", () => {
    const named = new Error('x')
    named.stack =
      'Error: x\n    at run (http://localhost/runtime/game.ts:40:3)\n    at onUpdate (Scripts/Coin.ts:14:9)'
    expect(faultLocation(named, 'Scripts/Coin.ts')).toEqual({ line: 14, column: 9 })
    const blob = new Error('y')
    blob.stack = 'Error: y\n    at Object.onStart (blob:http://localhost:5199/4f1c-9a:7:11)'
    expect(faultLocation(blob, 'Scripts/Other.ts')).toEqual({ line: 7, column: 11 })
    expect(faultLocation('not an error', 'Scripts/Coin.ts')).toBeNull()
  })
})
