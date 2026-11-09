// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingLine } from '@/components/Setting/SettingLine'
import type { EngineSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import { useEditorStore } from '@/stores/editor'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { useSettingsDraft, type DraftTarget } from '@/stores/settingsDraft'
import schemaText from '../../../../public/engine/schema.json?raw'
import { fieldWords } from '../fieldWords'
import { descriptorAt } from '../registry'
import { indexFields, schemaRuns } from '../search'
import { SettingList } from '../Setting/SettingList'
import { SettingSchemaList } from '../SettingSchemaList'
import { gateReasons } from './gate'
import { useGateReasons } from './gateContext'
import { GateProvider } from './GateProvider'

const schema: EngineSchema = JSON.parse(schemaText)

vi.mock('@/hooks/useEngineSchema', () => ({ useEngineSchema: () => schema }))
// No viewport here: nothing answers `engine.quality`.
vi.mock('@/features/quality/useLiveQuality', () => ({
  useLiveQuality: () => ({ state: null, levels: null }),
}))
vi.mock('./gate', async importOriginal => {
  const real = await importOriginal<typeof import('./gate')>()
  return { ...real, gateReasons: vi.fn(real.gateReasons) }
})
vi.mock('@/components/Setting/SettingLine', async importOriginal => {
  const real = await importOriginal<typeof import('@/components/Setting/SettingLine')>()
  return { ...real, SettingLine: vi.fn(real.SettingLine) }
})

const WORDS = {
  atmosphere: 'Activez l’atmosphère.',
  clouds: 'Activez les nuages.',
  castCloudShadows: 'Activez l’ombre de nuages.',
  cloudShadowMap: 'Activez la carte.',
}
i18n.addResourceBundle(
  'fr',
  'translation',
  {
    engineFields: {
      gates: {
        sky: {
          atmospherePart: WORDS.atmosphere,
          cloudsPart: WORDS.clouds,
          castCloudShadows: WORDS.castCloudShadows,
          cloudShadowMap: WORDS.cloudShadowMap,
        },
      },
    },
  },
  true,
  true,
)

const skyFields = schema.families.find(family => family.name === 'skyQuality')?.fields ?? {}

const draw = () =>
  render(
    <GateProvider>
      <SettingList
        descriptors={['debug.stats', 'debug.profiling'].flatMap(path => {
          const descriptor = descriptorAt(path)
          return descriptor ? [descriptor] : []
        })}
      />
      <SettingSchemaList
        fields={skyFields}
        source="settings"
        scope="project"
        section="rendering.sky"
        words={fieldWords('families.skyQuality')}
      />
      <SettingSchemaList
        fields={{ bounce: { type: 'boolean', default: true } }}
        source="settings"
        scope="project"
        section="world"
        words={fieldWords('world')}
      />
    </GateProvider>,
  )

const reasonOf = (id: string) =>
  document
    .getElementById(id)
    ?.closest('[aria-disabled="true"]')
    ?.getAttribute('data-tooltip-content') ?? null
const engineLine = (name: string) => `setting-engine.project.${name}`

const TARGET: DraftTarget = { action: 'x', input: {}, field: ['values'] }
const stage = (key: string, value: unknown) =>
  act(() => useSettingsDraft.getState().stage(key, { section: 'x', value, target: TARGET }))

const openLevel = (sky: unknown) =>
  useLevelStore.setState({
    level: { settings: { sky } },
    selection: [],
  } as unknown as Parameters<typeof useLevelStore.setState>[0]) // only what the facts read

describe('the gates of an open window', () => {
  beforeEach(() => {
    useSettingsDraft.setState({ staged: {} })
    useProjectStore.setState({ project: null })
    useLevelStore.setState({ level: null, selection: [] })
    useEditorStore.setState({ engineStats: false, engineDebug: false })
    vi.mocked(gateReasons).mockClear()
    vi.mocked(SettingLine).mockClear()
  })

  it('greys a row by what the level’s sky holds, with what to do first', () => {
    openLevel({ atmosphere: false, sun: true, skyLight: true, clouds: true })
    draw()
    expect(reasonOf(engineLine('cloudsOn'))).toBe(WORDS.atmosphere)
    expect(reasonOf(engineLine('cloudViewSamplesMax'))).toBe(WORDS.atmosphere)
  })

  it('says the next thing to do once the first is done', () => {
    openLevel({ atmosphere: true, sun: true, skyLight: true, clouds: true })
    draw()
    expect(reasonOf(engineLine('cloudsOn'))).toBeNull()
    expect(reasonOf(engineLine('cloudShadowMap'))).toBe(WORDS.castCloudShadows)
  })

  it('greys nothing for a sky with no level open: there is none to turn on', () => {
    draw()
    expect(reasonOf(engineLine('cloudsOn'))).toBeNull()
    expect(reasonOf(engineLine('cloudShadowMap'))).toBeNull()
  })

  it('wakes a row as soon as its master is staged, before any Apply', () => {
    draw()
    const profiling = 'setting-debug.profiling'
    expect(reasonOf(profiling)).not.toBeNull()
    stage('debug.stats', true)
    expect(reasonOf(profiling)).toBeNull()
  })

  it('works its answer out once per change, however many lists read it', () => {
    openLevel(true)
    const view = draw()
    expect(gateReasons).toHaveBeenCalledTimes(1)
    view.rerender(
      <GateProvider>
        <SettingList descriptors={[]} />
      </GateProvider>,
    )
    expect(gateReasons).toHaveBeenCalledTimes(1)
    stage('engine.project.cloudsOn', false)
    expect(gateReasons).toHaveBeenCalledTimes(2)
  })

  it('hands the lists the same answer when a change wakes nothing', () => {
    openLevel(true)
    const seen: ReadonlyMap<string, string>[] = []
    const Reader = () => {
      seen.push(useGateReasons())
      return null
    }
    render(
      <GateProvider>
        <Reader />
      </GateProvider>,
    )
    const drawn = seen.length
    stage('engine.project.skyLightIntensityScale', 2)
    expect(seen.length).toBe(drawn)
    stage('debug.stats', true)
    expect(seen.length).toBeGreaterThan(drawn)
  })

  it('redraws the rows a change is about, not the 90 others', () => {
    openLevel(true)
    draw()
    const before = vi.mocked(SettingLine).mock.calls.length
    expect(before).toBeGreaterThan(80)
    stage('engine.project.skyLightIntensityScale', 2)
    expect(vi.mocked(SettingLine).mock.calls.length - before).toBe(1)
  })
})

describe('what no part of the engine reads', () => {
  const t = ((key: string) => key) as unknown as Parameters<typeof indexFields>[1] // the keys stand for the words

  it('is on no screen', () => {
    const shown = schemaRuns(schema).flatMap(run => Object.keys(run.fields))
    for (const name of ['clearColor', 'preload', 'shadowTransitionScale', 'farShadowCulling'])
      expect(shown).not.toContain(name)
    expect(shown).toContain('bounce')
  })

  it('is found by no search', () => {
    const folded = indexFields(schema, t).flatMap(run => run.folded.map(([name]) => name))
    expect(folded).not.toContain('clearColor')
    expect(folded).toContain('bounce')
  })
})
