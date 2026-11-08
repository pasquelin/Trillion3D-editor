import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { settingsOfRule, type Options } from './hlodModel'
import {
  ALWAYS,
  loadingChoices,
  loadingOf,
  loadingRangeOf,
  withGridsLeft,
  withPresetGrid,
} from './loadingDistances'

// The words are not what these read: each key comes back with its values, enough to tell them
// apart. `as`: a stand-in for i18next's overloads.
const words = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${Object.values(values).join('|')}` : key) as unknown as TFunction

const SCENE: Options = { partitionGrids: [{}, { name: 'Far', cellSize: 500, loadingRange: 1000 }] }

describe('the loading distances', () => {
  it('list the scene’s grids and the presets it lacks, nearest first, then always', () => {
    const values = loadingChoices(words, SCENE).map(choice => choice.value)

    expect(values).toEqual([
      'VeryNear',
      'Near',
      '',
      'Medium',
      'Far',
      'VeryFar',
      'Horizon',
      'Distant',
      ALWAYS,
    ])
  })

  it('read an object kept out of every grid as always, and its grid otherwise', () => {
    expect(loadingOf(settingsOfRule({ spatiallyLoaded: false }), SCENE)).toBe(ALWAYS)
    expect(loadingOf(settingsOfRule({ runtimeGrid: 'far' }), SCENE)).toBe('Far')
    expect(loadingOf(settingsOfRule({}), SCENE)).toBe('')
    expect(loadingRangeOf(settingsOfRule({ runtimeGrid: 'Far' }), SCENE)).toBe(1000)
    expect(loadingRangeOf(settingsOfRule({ spatiallyLoaded: false }), SCENE)).toBeNull()
  })

  it('make a preset into a grid once, the default grid kept first', () => {
    const made = withPresetGrid({}, 'Horizon')

    expect(made.partitionGrids).toEqual([
      {},
      { name: 'Horizon', cellSize: 2000, loadingRange: 4000 },
    ])
    expect(withPresetGrid(made, 'horizon')).toBe(made)
    expect(withPresetGrid(SCENE, 'Normal')).toBe(SCENE)
    expect(withPresetGrid(SCENE, 'Mine')).toBe(SCENE)
    expect(withPresetGrid({ partitionGrid: false }, 'Far')).toEqual({ partitionGrid: false })
  })

  it('let a preset go once no object loads on it, but keep one set by hand', () => {
    const made = withPresetGrid({}, 'Far')
    const edited: Options = {
      partitionGrids: [{}, { name: 'Far', cellSize: 500, loadingRange: 1500 }],
    }

    expect(withGridsLeft(made, ['Far'], [])).toEqual({})
    expect(withGridsLeft(made, ['Far'], ['far'])).toBe(made)
    expect(withGridsLeft(edited, ['Far'], [])).toBe(edited)
  })
})
