import { describe, expect, it } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { boundedFields } from './engineFieldBounds'

describe('the ranges known where the engine declares none', () => {
  it('give a part’s capsule and weight, and the look speed, a notch finer than a whole one', () => {
    const part: Record<string, FieldSchema> = {
      radius: { type: 'number', exclusiveMinimum: 0, unit: 'metres' },
      mass: { type: 'number', exclusiveMinimum: 0, unit: 'kilograms' },
    }
    const bounded = boundedFields('ragdoll.part', part)
    expect(bounded.radius).toMatchObject({ step: 0.005, exclusiveMinimum: 0, unit: 'metres' })
    expect(bounded.mass?.step).toBe(0.1)

    const look = boundedFields('objects.character', { lookSpeed: { type: 'number' } })
    expect(look.lookSpeed).toMatchObject({ minimum: 0, step: 0.0001 })
  })

  it('leave a scope they know nothing of as it is', () => {
    const fields: Record<string, FieldSchema> = { size: { type: 'number' } }
    expect(boundedFields('objects.unknown', fields)).toBe(fields)
  })

  it('touch a section’s children by no bare name: they keep the schema’s own range', () => {
    const fields: Record<string, FieldSchema> = {
      cone: { type: 'object', properties: { radius: { type: 'number' } } },
    }
    const bounded = boundedFields('objects.light', fields)
    expect(bounded.cone?.properties?.radius).toEqual({ type: 'number' })
  })
})
