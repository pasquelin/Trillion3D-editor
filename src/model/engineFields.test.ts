import { describe, expect, it } from 'vitest'
import { engineFieldsRefused } from './engineFields'
import { createActor } from './factory'

describe('the IES profile of a light', () => {
  const spot = createActor('light', { light: 'spot' })

  it('is the actor’s own field: the engine field of that name is refused, and says where', () => {
    expect(engineFieldsRefused(spot, { light: { iesProfile: 'x' } })).toContain('level.updateActor')
  })

  it('may still be taken away from an older file’s engine fields, with null', () => {
    expect(engineFieldsRefused(spot, { light: { iesProfile: null, intensity: 2 } })).toBeNull()
  })

  it('leaves a mesh sending it the refusal of its kind, which comes first', () => {
    const mesh = createActor('mesh', { shape: 'box' })
    expect(engineFieldsRefused(mesh, { light: { iesProfile: 'x' } })).toContain('takes object')
  })
})
