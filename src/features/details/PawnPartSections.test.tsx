// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { openLevel } from '@/stores/level'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { render, waitFor } from '@/testing/library-fixtures'
import { SpringArmSections } from './PawnPartSections'

beforeAll(async () => {
  // The arm's rows are drawn from the engine's schema.
  await serveEngineSchema()
})

/** A spring arm holding `character`, open in its scene. */
function armOf(character: Record<string, boolean>): ActorOf<'springArm'> {
  const arm = { ...createActor('springArm'), id: 'arm', character }
  if (arm.kind !== 'springArm') throw new Error('no spring arm')
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [arm] })
  return arm
}

/** Whether the lag's row `name` takes a change. */
function live(name: string): boolean {
  const row = document.querySelector(`[data-sc="field:springArm.lag.${name}"]`)
  const input = row instanceof HTMLInputElement ? row : row?.querySelector('input')
  if (!input) throw new Error(`no row ${name}`)
  // A greyed number stays readable, read-only: its value is still shown.
  return !input.disabled && !input.readOnly
}

describe('a spring arm’s lag rows', () => {
  // The reference greys a lag's settings until that lag is on, and the sub-step's length until
  // the sub-steps are, which the engine has on unless told otherwise.
  it('wait on their lag, and the sub-step’s length on the sub-steps too', async () => {
    render(<SpringArmSections actor={armOf({ armLag: true, armLagSubstepping: false })} />)
    await waitFor(() => expect(live('armLagSpeed')).toBe(true))
    expect(live('armRotationLagSpeed')).toBe(false)
    expect(live('armLagMaxTimeStep')).toBe(false)
  })

  it('take the sub-step’s length once a lag is on, the sub-steps on by default', async () => {
    render(<SpringArmSections actor={armOf({ armRotationLag: true })} />)
    await waitFor(() => expect(live('armLagMaxTimeStep')).toBe(true))
    expect(live('armLagSpeed')).toBe(false)
  })
})
