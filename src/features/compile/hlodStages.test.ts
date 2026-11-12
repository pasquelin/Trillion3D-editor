import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@/model/level'
import { ENGINE_CHAIN, type Options } from './hlodModel'
import { stageBounds, stageEnd, stageOwnEnd, stagesOf, withStageEnd } from './hlodStages'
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

describe("the HLOD stages with the chain's layers", () => {
  const layers = new Map([
    [1, { name: 'Near.hlod.json', loadingRange: 700 }],
    [2, { name: 'Far.hlod.json' }],
  ])

  it("read a layer's own range after its grid's level", () => {
    const own: Options = { partitionGrids: [{ loadingRange: 100 }] }
    expect(stageEnd(own, 1, 0, layers)).toBe(700)
    expect(stageEnd(own, 2, 0, layers)).toBe(400)
    const level: Options = {
      partitionGrids: [{ loadingRange: 100, hlodGrids: [{ loadingRange: 900 }] }],
    }
    expect(stageEnd(level, 1, 0, layers)).toBe(900)
  })

  it('read the range of the hlodLayerGrids entry naming the layer first', () => {
    const options: Options = {
      partitionGrids: [
        {
          loadingRange: 100,
          hlodGrids: [{ loadingRange: 900 }],
          hlodLayerGrids: [
            { layers: ['Near.hlod.json'], loadingRange: 1200 },
            { layers: ['Far.hlod.json'] },
          ],
        },
      ],
    }
    expect(stageEnd(options, 1, 0, layers)).toBe(1200)
    // An entry naming no range leaves the level's, then the default.
    expect(stageEnd(options, 2, 0, layers)).toBe(400)
    expect(stageEnd(options, 1)).toBe(900)
  })

  it('count only what the project sets over the layer as an own end', () => {
    const options: Options = { partitionGrids: [{ loadingRange: 100 }] }
    // The layer's own range is its file's: no reset takes it away.
    expect(stageOwnEnd(options, 1, 0, layers)).toBe(false)
    const set: Options = {
      partitionGrids: [{ loadingRange: 100, hlodGrids: [{ loadingRange: 5 }] }],
    }
    expect(stageOwnEnd(set, 1, 0, layers)).toBe(true)
  })

  it('write a stage end where it is read from, so a reset takes it away', () => {
    const entry: Options = {
      partitionGrids: [
        { loadingRange: 100, hlodLayerGrids: [{ layers: ['Near.hlod.json'], loadingRange: 1200 }] },
      ],
    }
    const moved = withStageEnd(entry, 1, 800, 0, layers)
    expect(stageEnd(moved, 1, 0, layers)).toBe(800)
    expect(JSON.stringify(moved)).not.toContain('hlodGrids"')
    const reset = withStageEnd(moved, 1, null, 0, layers)
    expect(stageEnd(reset, 1, 0, layers)).toBe(700)
    expect(stageOwnEnd(reset, 1, 0, layers)).toBe(false)

    // The layer's own range is overridden by the level's, and a reset gives it back.
    const own: Options = { partitionGrids: [{ loadingRange: 100 }] }
    const over = withStageEnd(own, 1, 900, 0, layers)
    expect(stageEnd(over, 1, 0, layers)).toBe(900)
    expect(stageEnd(withStageEnd(over, 1, null, 0, layers), 1, 0, layers)).toBe(700)
  })

  it('clear every override of a stage at once: one reset, not two', () => {
    const both: Options = {
      partitionGrids: [
        {
          loadingRange: 100,
          hlodGrids: [{ loadingRange: 900 }],
          hlodLayerGrids: [{ layers: ['Near.hlod.json'], loadingRange: 1200 }],
        },
      ],
    }
    const reset = withStageEnd(both, 1, null, 0, layers)
    expect(stageOwnEnd(reset, 1, 0, layers)).toBe(false)
    expect(stageEnd(reset, 1, 0, layers)).toBe(700)
  })
})

describe('the stages of a chain', () => {
  it('number the engine’s chain from 1, and a file chain past the levels it is read at', () => {
    const engine = stagesOf(null, [], new Map())
    expect(engine.stages).toEqual(ENGINE_CHAIN.map((_, level) => level + 1))

    const chain = [
      { path: 'A.hlod.json', layer: { loadingRange: 600 } },
      { path: 'B.hlod.json', layer: {} },
    ]
    const file = stagesOf('A.hlod.json', chain, new Map([['A.hlod.json', 2]]))
    expect(file.stages).toEqual([3, 4])
    expect(file.layers.get(3)).toEqual({ name: 'A.hlod.json', loadingRange: 600 })
    expect(file.layers.get(4)?.loadingRange).toBeNull()
  })
})
