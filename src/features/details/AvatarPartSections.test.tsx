// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeAll, describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { act, render, waitFor } from '@/testing/library-fixtures'
import { ArmCameraSections } from './AvatarPartSections'

beforeAll(async () => {
  // The arm's rows are drawn from the engine's schema.
  await serveEngineSchema()
})

/** An arm camera holding `character`, open in its scene. */
function armOf(character: Record<string, boolean>): ActorOf<'armCamera'> {
  const arm = { ...createActor('armCamera'), id: 'arm', character }
  if (arm.kind !== 'armCamera') throw new Error('no arm camera')
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [arm] })
  return arm
}

/** Whether the lag's row `name` takes a change: the editor greys a row by `aria-disabled`. */
function live(name: string): boolean {
  const row = document.querySelector(`[data-sc="field:armCamera.lag.${name}"]`)
  if (!row) throw new Error(`no row ${name}`)
  return row.getAttribute('aria-disabled') !== 'true'
}

describe('an arm camera’s lag rows', () => {
  // The reference greys a lag's settings until that lag is on, and the sub-step's length until
  // the sub-steps are, which the engine has on unless told otherwise.
  it('wait on their lag, and the sub-step’s length on the sub-steps too', async () => {
    render(<ArmCameraSections actor={armOf({ armLag: true, armLagSubstepping: false })} />)
    await waitFor(() => expect(live('armLagSpeed')).toBe(true))
    expect(live('armRotationLagSpeed')).toBe(false)
    expect(live('armLagMaxTimeStep')).toBe(false)
  })

  it('take the sub-step’s length once a lag is on, the sub-steps on by default', async () => {
    render(<ArmCameraSections actor={armOf({ armRotationLag: true })} />)
    await waitFor(() => expect(live('armLagMaxTimeStep')).toBe(true))
    expect(live('armLagSpeed')).toBe(false)
  })
})

describe('an arm camera’s collision rows', () => {
  const row = (category: string, name: string) =>
    document.querySelector(`[data-sc="field:armCamera.${category}.${name}"]`)

  // The arm's sweep against the world is a query of the physics: none to set without it.
  it('are not drawn while the project switches the physics off, and come back with it', async () => {
    act(() => useProjectStore.setState({ project: projectOfModules({ physics: false }) }))
    render(<ArmCameraSections actor={armOf({})} />)
    await waitFor(() => expect(row('camera', 'armLength')).not.toBeNull())
    expect(row('collision', 'armCollision')).toBeNull()

    act(() => useProjectStore.setState({ project: projectOfModules({}) }))
    await waitFor(() => expect(row('collision', 'armCollision')).not.toBeNull())
  })
})
