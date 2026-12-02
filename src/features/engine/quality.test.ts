import type { World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { applyEngineSettings, mergedSettings, worldOptionsOf } from '@/engine/engineSettings'
import { EngineSettings } from '@/model/level'
import { nextQuality, qualityProblems, ResolutionChange, type QualityChange } from './quality'

/** The quality part of `public/engine/schema.json`, which `pnpm engine:schema` writes. */
const QUALITY: EngineSchema['quality'] = {
  presets: ['auto', 'smooth', 'balanced', 'fine', 'max', 'cinematic'],
  groups: ['viewDistance', 'shadows'],
  levels: ['preset', 'smooth', 'balanced', 'fine', 'max', 'cinematic'],
  resolutionModes: ['native', 'sharp', 'mixed', 'fast', 'turbo'],
  resolutionShares: { native: 1, sharp: 1 / 1.5, mixed: 1 / 1.7, fast: 1 / 2, turbo: 1 / 3 },
}

const SHARES = QUALITY.resolutionShares

const problemsOf = (change: QualityChange, current = {}) =>
  qualityProblems(QUALITY, change, nextQuality(SHARES, current, change))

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
  it('makes the engine’s own resolution dynamic, and fixed again, without asking a mode', () => {
    const auto = nextQuality(SHARES, undefined, { resolution: { dynamic: true } })
    expect(auto.resolution).toEqual({ mode: 'native', standard: true, dynamic: true })
    expect(nextQuality(SHARES, auto, { resolution: { dynamic: false } })).not.toHaveProperty(
      'resolution',
    )
    // A mode or a scale asked on it leaves the engine's own.
    expect(nextQuality(SHARES, auto, { resolution: { scale: 0.8 } }).resolution).toEqual({
      mode: 'native',
      scale: 0.8,
      dynamic: true,
    })
    expect(nextQuality(SHARES, auto, { resolution: { mode: 'fast' } }).resolution).toEqual({
      mode: 'fast',
      dynamic: true,
    })
  })

  it('gives the engine its own back, Dynamic kept, and takes a whole 33 % for the third’s mode', () => {
    const fast = { resolution: { mode: 'fast', scale: 0.6, dynamic: true } }
    expect(nextQuality(SHARES, fast, { resolution: { standard: true } }).resolution).toEqual({
      mode: 'native',
      standard: true,
      dynamic: true,
    })
    expect(nextQuality(SHARES, undefined, { resolution: { scale: 0.33 } }).resolution).toEqual({
      mode: 'turbo',
    })
  })

  it('merges a resolution into the one in place, and asks the native mode for a scale alone', () => {
    expect(nextQuality(SHARES, undefined, { resolution: { scale: 0.7 } }).resolution).toEqual({
      mode: 'native',
      scale: 0.7,
    })
    const current = { resolution: { mode: 'fast', scale: 0.6 } }
    expect(nextQuality(SHARES, current, { resolution: { dynamic: true } }).resolution).toEqual({
      mode: 'fast',
      scale: 0.6,
      dynamic: true,
    })
  })

  it('gives the mode its own scale back on a null scale, and the engine its own on null', () => {
    const current = { resolution: { mode: 'fast', scale: 0.6 } }
    expect(nextQuality(SHARES, current, { resolution: { scale: null } }).resolution).toEqual({
      mode: 'fast',
    })
    expect(nextQuality(SHARES, current, { resolution: null })).not.toHaveProperty('resolution')
  })

  it('stores what the project asks as asked, with nothing over it to follow', () => {
    const fast = { resolution: { mode: 'fast', dynamic: true } }
    expect(nextQuality(SHARES, fast, { resolution: { dynamic: false } }).resolution).toEqual({
      mode: 'fast',
      dynamic: false,
    })
  })

  it('stores a scale on a mode’s share as that mode, with no scale, Dynamic kept', () => {
    const custom = { resolution: { mode: 'native', scale: 0.8, dynamic: true } }
    const shares: [number, string][] = [
      [1, 'native'],
      [0.67, 'sharp'],
      [0.59, 'mixed'],
      [0.5, 'fast'],
      [0.33, 'turbo'],
    ]
    for (const [scale, mode] of shares)
      expect(nextQuality(SHARES, custom, { resolution: { scale } }).resolution).toEqual({
        mode,
        dynamic: true,
      })
    // Whatever mode it was asked over: the share is all a mode asks of the engine.
    expect(
      nextQuality(SHARES, undefined, { resolution: { mode: 'sharp', scale: 0.5 } }).resolution,
    ).toEqual({ mode: 'fast' })
  })

  it('keeps a scale that is no mode’s share as a scale of one’s own', () => {
    expect(
      nextQuality(SHARES, { resolution: { mode: 'fast' } }, { resolution: { scale: 0.4 } }),
    ).toEqual({
      groups: {},
      resolution: { mode: 'fast', scale: 0.4 },
    })
    expect(nextQuality(SHARES, undefined, { resolution: { scale: 0.66 } }).resolution).toEqual({
      mode: 'native',
      scale: 0.66,
    })
  })

  it('stores a mode’s share on a level as that mode, over the project’s, or follows it', () => {
    const project = { mode: 'sharp', dynamic: true }
    expect(
      nextQuality(SHARES, undefined, { resolution: { scale: 0.33 } }, project).resolution,
    ).toEqual({
      mode: 'turbo',
      dynamic: true,
    })
    // The project's own share: the level follows the project again.
    const level = { resolution: { mode: 'fast', dynamic: true } }
    expect(nextQuality(SHARES, level, { resolution: { scale: 0.67 } }, project)).not.toHaveProperty(
      'resolution',
    )
  })

  it('keeps the resolution, the preset and the other groups when it sets one group', () => {
    const current = { preset: 'fine', groups: { shadows: 'max' }, resolution: { mode: 'sharp' } }
    expect(nextQuality(SHARES, current, { groups: { viewDistance: 'smooth' } })).toEqual({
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
    // Asked with a scale on a mode's share, stored as that mode: the name asked is checked still.
    expect(problemsOf({ resolution: { mode: 'fsat', scale: 0.5 } })[0]).toMatch(/^resolution.mode/)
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

  it('refuses a scale under the coarsest mode’s, 33 % of the display', () => {
    expect(problemsOf({ resolution: { scale: 0.3 } })).toEqual([
      'resolution.scale must be from 0.33 to 1',
    ])
    expect(problemsOf({ resolution: { scale: 0.33 } })).toEqual([])
    expect(ResolutionChange.safeParse({ scale: 0 }).success).toBe(false)
    expect(ResolutionChange.safeParse({ scale: 1.5 }).success).toBe(false)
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
    expect(worldOptionsOf(mergedSettings(project, null)).quality).toEqual({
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

  it('asks the engine’s own made dynamic as the engine names it', () => {
    const project: Parameters<typeof mergedSettings>[0] = {
      engine: { quality: { resolution: { mode: 'native', standard: true, dynamic: true } } },
    }
    expect(worldOptionsOf(mergedSettings(project, null)).quality).toEqual({
      groups: {},
      resolution: { mode: 'native', standard: true, dynamic: true },
    })
  })
})
