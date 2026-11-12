import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { choiceOf, DEFAULT_CHOICE } from '@/components/selectChoice'
import {
  everyObjectOf,
  heldGrids,
  NO_SETTINGS,
  objectRulesOf,
  settingsOfRule,
  type Options,
} from './hlodModel'
import {
  ALWAYS,
  FOREVER,
  gridCountsOf,
  loadingChoices,
  loadingOf,
  loadingPatch,
  loadingRangeOf,
  missingPresets,
  OFFERED_PRESETS,
  ruleGrids,
  visibleChoices,
  visibleOf,
  withGridsLeft,
  withPresetGrid,
} from './loadingDistances'

// The words are not what these read: each key comes back with its values, enough to tell them
// apart. `as`: a stand-in for i18next's overloads.
const words = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key}:${Object.values(values).join('|')}` : key) as unknown as TFunction

const farRange = OFFERED_PRESETS.find(preset => preset.name === 'Far')?.range ?? 0

const SCENE: Options = { partitionGrids: [{}, { name: 'Far', cellSize: 500, loadingRange: 1000 }] }

describe('the loading distances', () => {
  it('list the scene’s grids and the presets it lacks, nearest first, then always', () => {
    const values = loadingChoices(words, SCENE).map(choice => choice.value)

    expect(values).toEqual([
      choiceOf('VeryNear'),
      choiceOf('Near'),
      DEFAULT_CHOICE,
      choiceOf('Medium'),
      choiceOf('Far'),
      choiceOf('VeryFar'),
      choiceOf('Horizon'),
      choiceOf('Distant'),
      ALWAYS,
    ])
  })

  it('keep a grid apart from the other choices, whatever it is called', () => {
    const odd: Options = { partitionGrids: [{}, { name: ALWAYS, loadingRange: 900 }] }
    const grid = loadingChoices(words, odd).find(choice => choice.value === choiceOf(ALWAYS))

    expect(loadingPatch(grid?.value ?? '', NO_SETTINGS, odd)).toEqual({
      spatiallyLoaded: null,
      runtimeGrid: ALWAYS,
    })
    expect(loadingOf(settingsOfRule({ runtimeGrid: ALWAYS }), odd)).toBe(grid?.value)
  })

  it('read an object kept out of every grid as always, and its grid otherwise', () => {
    expect(loadingOf(settingsOfRule({ spatiallyLoaded: false }), SCENE)).toBe(ALWAYS)
    expect(loadingOf(settingsOfRule({ runtimeGrid: 'far' }), SCENE)).toBe(choiceOf('Far'))
    expect(loadingOf(settingsOfRule({}), SCENE)).toBe(DEFAULT_CHOICE)
    expect(loadingRangeOf(settingsOfRule({ runtimeGrid: 'Far' }), SCENE)).toBe(1000)
    expect(loadingRangeOf(settingsOfRule({ spatiallyLoaded: false }), SCENE)).toBeNull()
  })

  it('read an object always loaded as such, never as going through the HLOD', () => {
    const always = settingsOfRule({ spatiallyLoaded: false, hlodInclude: false })

    expect(visibleOf(always, SCENE)).toBe(ALWAYS)
    expect(visibleOf(settingsOfRule({ spatiallyLoaded: false }), SCENE)).toBe(ALWAYS)
    expect(visibleOf(settingsOfRule({ runtimeGrid: 'Far' }), SCENE)).toBe(FOREVER)
    expect(visibleOf(settingsOfRule({ hlodInclude: false }), SCENE)).toBe(DEFAULT_CHOICE)
    // Offered only to the object already so.
    const offered = (shown: boolean) =>
      visibleChoices(words, SCENE, 'forever', { always: shown }).map(choice => choice.value)
    expect(offered(false)).not.toContain(ALWAYS)
    expect(offered(true).at(-1)).toBe(ALWAYS)
  })

  it('count each object where the compiler puts it, its own rule first, then the others', () => {
    const rules = objectRulesOf({
      runtimeGrid: 'Far',
      objects: [
        { match: { node: 'Rock' }, spatiallyLoaded: false },
        { match: { node: { regex: '^Tree', flags: 'i' } }, runtimeGrid: 'Near' },
        { match: { mesh: 'Bush' }, runtimeGrid: 'Near' },
      ],
    })
    const names = ['Main', 'Near', 'Far']
    const at = (index: number, name: string) =>
      rules.of({ index, name }, ['spatiallyLoaded', 'runtimeGrid'])

    // The rock always loaded, the trees by a pattern on Near, the rest on the model's Far.
    expect(
      gridCountsOf(
        names,
        [at(0, 'Rock'), at(1, 'tree-2'), at(2, 'Wall')].map(one => one.settings),
      ),
    ).toEqual([0, 1, 1])
    // A rule by mesh may move any of them: not one count is sure.
    expect(at(2, 'Wall').unsure).toBe(true)
  })

  it('pick a choice over what the object takes otherwise, said outright', () => {
    const inherited = everyObjectOf({
      objectSettings: { runtimeGrid: 'Far', spatiallyLoaded: false },
    })

    expect(loadingPatch(DEFAULT_CHOICE, inherited, SCENE)).toEqual({
      spatiallyLoaded: true,
      runtimeGrid: 'MainPartition',
    })
    expect(loadingPatch(choiceOf('Far'), NO_SETTINGS, SCENE)).toEqual({
      spatiallyLoaded: null,
      runtimeGrid: 'Far',
    })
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
    // A grid already loads that far, under a name of its own: no second grid at one distance.
    const mine: Options = { partitionGrids: [{}, { name: 'Mine', loadingRange: farRange }] }
    expect(withPresetGrid(mine, 'Far')).toBe(mine)
    expect(missingPresets(heldGrids(mine)).map(preset => preset.name)).not.toContain('Far')
    // One written again under an earlier name loads nothing: its distance is still offered.
    const twice: Options = {
      partitionGrids: [{}, { name: 'A', loadingRange: 256 }, { name: 'a', loadingRange: farRange }],
    }
    expect(missingPresets(heldGrids(twice)).map(preset => preset.name)).toContain('Far')
  })

  it('keep the grids as they are while loading by zones is off', () => {
    const off: Options = { ...SCENE, partitionGrid: false }

    expect(withGridsLeft(off, ['Far'], [])).toBe(off)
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

  it("count the grids a node's own extras name among the grids objects load on", () => {
    const options: Options = {
      objectSettings: { runtimeGrid: 'A', objects: [{ runtimeGrid: 'B' }] },
    }
    expect(ruleGrids(options)).toEqual(['A', 'B'])
    expect(ruleGrids(options, [{ runtimeGrid: 'C' }, null, { spatiallyLoaded: false }])).toEqual([
      'A',
      'B',
      'C',
    ])
  })
})
