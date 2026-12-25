// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { closeLevel, openLevel } from '@/stores/level'
import { act, render, screen } from '@/testing/library-fixtures'
import { WaterExclusionSections } from './WaterExclusionSection'

function exclusion(fields: Partial<ActorOf<'waterExclusion'>> = {}): ActorOf<'waterExclusion'> {
  const actor = createActor('waterExclusion')
  if (actor.kind !== 'waterExclusion') throw new Error('not an exclusion')
  return { ...actor, id: 'hull', ...fields }
}
const open = (hull: ActorOf<'waterExclusion'>, waters: number) => {
  const lakes = Array.from({ length: waters }, (_, rank) => ({
    ...createActor('water'),
    id: `lake${rank}`,
  }))
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [hull, ...lakes] })
}
const asks = () => screen.queryByText('Eaux coupées') !== null

afterEach(() => closeLevel())

it('asks which waters it cuts only where there are two', () => {
  open(exclusion(), 1)
  render(<WaterExclusionSections actor={exclusion()} />)
  expect(asks()).toBe(false)
  act(() => open(exclusion(), 2))
  expect(asks()).toBe(true)
})

it('never hides a choice made already', () => {
  const hull = exclusion({ mode: 'onlyListed' })
  open(hull, 1)
  render(<WaterExclusionSections actor={hull} />)
  expect(asks()).toBe(true)
})
