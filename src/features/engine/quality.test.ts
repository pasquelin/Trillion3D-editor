import type { World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { applyEngineSettings, worldOptionsFor } from '@/engine/engineSettings'
import { EngineSettings } from '@/model/level'
import { nextQuality, qualityProblems, ResolutionChange, type QualityChange } from './quality'

/** The quality part of `public/engine/schema.json`, which `pnpm engine:schema` writes. */
const QUALITY: EngineSchema['quality'] = {
  presets: ['auto', 'smooth', 'balanced', 'fine', 'max', 'cinematic'],
  groups: ['viewDistance', 'shadows'],
  levels: ['preset', 'smooth', 'balanced', 'fine', 'max', 'cinematic'],
  resolutionModes: ['native', 'sharp', 'mixed', 'fast', 'turbo'],
}

const problemsOf = (change: QualityChange, current = {}) =>
  qualityProblems(QUALITY, change, nextQuality(current, change))

describe('the quality settings', () => {
  it('still reads a file written before the resolution, and one that named a mode alone', () => {
    expect(
      EngineSettings.parse({ quality: { preset: 'fine' } }).quality?.resolution,
    ).toBeUndefined()
    expect(EngineSettings.parse({ quality: { resolution: 'fast' } }).quality?.resolution).toEqual({
      mode: 'fast',
    })
  })

  it('refuses a scale above the display', () => {
    const settings = { quality: { resolution: { mode: 'native', scale: 1.5 } } }
    expect(EngineSettings.safeParse(settings).success).toBe(false)
  })
})

describe('engine.setQuality', () => {
  it('merges a resolution into the one in place, and asks the native mode when none is', () => {
    expect(nextQuality(undefined, { resolution: { dynamic: true } }).resolution).toEqual({
      mode: 'native',
      dynamic: true,
    })
    const current = { resolution: { mode: 'fast', scale: 0.6 } }
    expect(nextQuality(current, { resolution: { dynamic: true } }).resolution).toEqual({
      mode: 'fast',
      scale: 0.6,
      dynamic: true,
    })
  })

  it('gives the mode its own scale back on a null scale, and the engine its own on null', () => {
    const current = { resolution: { mode: 'fast', scale: 0.6 } }
    expect(nextQuality(current, { resolution: { scale: null } }).resolution).toEqual({
      mode: 'fast',
    })
    expect(nextQuality(current, { resolution: null })).not.toHaveProperty('resolution')
  })

  it('keeps the resolution, the preset and the other groups when it sets one group', () => {
    const current = { preset: 'fine', groups: { shadows: 'max' }, resolution: { mode: 'sharp' } }
    expect(nextQuality(current, { groups: { viewDistance: 'smooth' } })).toEqual({
      preset: 'fine',
      groups: { shadows: 'max', viewDistance: 'smooth' },
      resolution: { mode: 'sharp' },
    })
  })

  it('refuses a name the engine does not have, saying which it has', () => {
    expect(problemsOf({ preset: 'epic' })).toEqual([
      'preset must be one of auto, smooth, balanced, fine, max, cinematic',
    ])
    expect(problemsOf({ groups: { foliage: 'max' } })[0]).toMatch(/^No quality group foliage/)
    expect(problemsOf({ groups: { shadows: 'auto' } })[0]).toMatch(/^shadows must be one of/)
    expect(problemsOf({ resolution: { mode: 'quality' } })[0]).toMatch(/^resolution.mode/)
  })

  it('takes every name of the schema', () => {
    expect(
      problemsOf({
        preset: 'cinematic',
        groups: { shadows: 'preset', viewDistance: 'smooth' },
        resolution: { mode: 'turbo', dynamic: true },
      }),
    ).toEqual([])
  })

  it('refuses a scale the engine would draw at its floor anyway', () => {
    expect(ResolutionChange.safeParse({ scale: 0.4 }).success).toBe(false)
    expect(ResolutionChange.safeParse({ scale: 0.5 }).success).toBe(true)
  })
})

describe('the resolution on a world', () => {
  it('is asked at creation, beside the groups the preset does not decide', () => {
    const project = {
      engine: {
        quality: {
          groups: { shadows: 'fine', viewDistance: 'preset' },
          resolution: { mode: 'fast', dynamic: true },
        },
      },
    }
    expect(worldOptionsFor(project, null).quality).toEqual({
      groups: { shadows: 'fine' },
      resolution: { mode: 'fast', dynamic: true },
    })
  })

  it('is written when it changes, and put back to the engine’s own once removed', () => {
    const written: unknown[] = []
    const quality = {
      set resolution(next: unknown) {
        written.push(next)
      },
    }
    // Only `world.quality.resolution` is read when the settings hold nothing else.
    const world = { quality } as unknown as World
    // No family is read either: the settings hold no field by name.
    const schema = { families: [] } as unknown as EngineSchema
    const fast = { quality: { resolution: { mode: 'fast' } } }
    applyEngineSettings(world, schema, fast)
    applyEngineSettings(world, schema, fast)
    applyEngineSettings(world, schema, {})
    expect(written).toEqual([{ mode: 'fast' }, { mode: 'native', standard: true }])
  })
})
