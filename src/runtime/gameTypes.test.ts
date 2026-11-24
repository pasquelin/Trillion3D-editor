import { describe, expect, it } from 'vitest'
import schemaText from '../../public/engine/schema.json?raw'
import gameTypes from './game.d.ts?raw'

/**
 * The scripts' types (`game.d.ts`, what the code editor checks a script against) beside what the
 * engine's schema lists: written by hand, they are read here so that none falls behind.
 */

/** The members `game.d.ts` types under `type`, as the code editor completes them. */
function membersOf(type: string): string[] {
  const body = gameTypes.split(`export type ${type} = {`)[1]?.split('\n  }')[0] ?? ''
  return [...body.matchAll(/^ {4}(\w+)\??:/gm)].flatMap(([, name]) => (name ? [name] : []))
}

describe("the scripts' types", () => {
  // Six of the nine were typed: `self.ragdoll.reflexes.teeter = 0` was an error in the code editor.
  it('type every reflex the engine lists', () => {
    const reflexes: Record<string, unknown> = JSON.parse(schemaText).ragdoll.reflexes
    expect(membersOf('RagdollReflexes').sort()).toEqual(Object.keys(reflexes).sort())
  })
})
