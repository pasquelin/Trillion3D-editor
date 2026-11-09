import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/model/level'
import type { Options } from './hlodModel'
import { stageBounds, stageEnd, withStageEnd } from './hlodStages'
import { MAX_LOADING_RANGE } from './loadingDistances'

const LEVELS = 4

/** The scene's main grid with these levels' own ranges, a level with none following the object. */
const scene = (object: number, own: (number | null)[]): Options => ({
  partitionGrids: [
    {
      loadingRange: object,
      hlodGrids: own.map((range): JsonValue => (range === null ? {} : { loadingRange: range })),
    },
  ],
})

describe('the HLOD stages', () => {
  it('read the object, then each level at its own range or 2 << level times the object', () => {
    const options = scene(100, [null, 1000])

    expect([0, 1, 2, 3, 4].map(stage => stageEnd(options, stage))).toEqual([
      100, 200, 1000, 800, 1600,
    ])
  })

  it('keep the scale in order: a level between its neighbours', () => {
    const options = scene(256, [null, 1000])

    expect(stageBounds(options, LEVELS, 2)).toEqual({ min: 512, max: 2048 })
    expect(stageBounds(options, LEVELS, 4)).toEqual({ min: 2048, max: MAX_LOADING_RANGE })
  })

  it('never pull in an end already past the farthest, the default of a far object', () => {
    // 16 times a 2 km object: 32 km, past the 20 km a field offers.
    expect(stageBounds(scene(2000, []), LEVELS, 4).max).toBe(32000)
    expect(stageBounds(scene(25000, []), LEVELS, 0).max).toBe(25000)
  })

  it('bound the object by every level with a range of its own', () => {
    // Level 1 at 1000 m after level 0 at twice the object: the object stops at 500 m.
    expect(stageBounds(scene(256, [null, 1000]), LEVELS, 0).max).toBe(500)
    // Level 0 at 300 m before level 1 at four times the object: the object starts at 75 m.
    expect(stageBounds(scene(256, [300]), LEVELS, 0)).toEqual({ min: 75, max: 300 })
  })

  it('read a stage on the grid an object loads on: each grid has stage ends of its own', () => {
    const options: Options = {
      partitionGrids: [{ loadingRange: 256 }, { name: 'Far', loadingRange: 1000 }],
    }

    expect(stageEnd(options, 4)).toBe(4096)
    expect(stageEnd(options, 4, 1)).toBe(16000)
  })

  it('read a level written as null by an earlier version as one with no setting', () => {
    const options: Options = {
      partitionGrids: [{ loadingRange: 256, hlodGrids: [null, { loadingRange: 1000 }] }],
    }

    expect(withStageEnd(options, 2, null)).toEqual({ partitionGrids: [{ loadingRange: 256 }] })
    expect(withStageEnd(options, 3, 900)).toEqual({
      partitionGrids: [
        {
          loadingRange: 256,
          hlodGrids: [{}, { loadingRange: 1000 }, { loadingRange: 900 }],
        },
      ],
    })
  })

  it('write a stage’s end, and give a level’s back to the default', () => {
    const options = withStageEnd(scene(256, []), 2, 900)

    expect(stageEnd(options, 2)).toBe(900)
    expect(stageEnd(withStageEnd(options, 2, null), 2)).toBe(1024)
  })
})
