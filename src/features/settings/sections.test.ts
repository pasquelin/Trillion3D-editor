// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { descriptorAt } from './registry'
import { schemaRuns, shownHits, type SearchHit } from './search'
import {
  sectionModuleOff,
  SETTINGS_SECTIONS,
  shownSections,
  type SettingsSectionId,
} from './sections'
import { isShown } from './settingDescriptor'

/**
 * The engine's families as its schema names them: the sky's quality, which no quality group holds
 * and which acts through the sky alone, and a family of no module.
 */
const SCHEMA: Pick<EngineSchema, 'families'> = {
  families: [
    { name: 'skyQuality', member: 'skyQuality', group: null, module: 'sky', fields: {} },
    { name: 'bloom', member: 'bloom', group: 'imageEffects', fields: {} },
  ],
}

const ids = (modules: Parameters<typeof shownSections>[0], schema = SCHEMA) =>
  shownSections(modules, schema).flatMap(section => [
    section.id,
    ...section.children.map(one => one.id),
  ])

describe('the settings pages of a module the project switched off', () => {
  it('are not listed, every other page kept, and come back with the module', () => {
    expect(ids({ physics: false })).not.toContain('physics')
    expect(ids({ physics: false })).toEqual(ids(undefined).filter(id => id !== 'physics'))
    expect(shownSections({ physics: true }, SCHEMA)).toHaveLength(SETTINGS_SECTIONS.length)
  })

  // Asked for by name — a link, a page kept open as the module went off —, the page says so.
  it('name the module that keeps them off, none for a page of no module or of one on', () => {
    expect(sectionModuleOff('physics', { physics: false }, SCHEMA)).toBe('physics')
    expect(sectionModuleOff('physics', undefined, SCHEMA)).toBeUndefined()
    expect(sectionModuleOff('world', { physics: false }, SCHEMA)).toBeUndefined()
  })

  // The search finds nothing of them either: a hit would lead to a page the column hides.
  it('are not found by the search, which finds them again with the module', () => {
    const hit = (section: SettingsSectionId): SearchHit => ({
      kind: 'line',
      section,
      titleKey: 'settings.title',
      helpKey: 'settings.title',
    })
    const hits = [hit('physics'), hit('world')]
    const sections = (modules: Parameters<typeof shownHits>[2]) =>
      shownHits(hits, true, modules, SCHEMA).map(one => one.section)

    expect(sections({ physics: false })).toEqual(['world'])
    expect(sections(undefined)).toEqual(['physics', 'world'])
  })
})

describe('the settings of the sky and the stats, while the project switches them off', () => {
  // The sky's rendering screen, whose every family acts through the sky as the engine's schema
  // says: every other rendering screen kept.
  it('lists no screen of the sky, which says so when asked for by name', () => {
    expect(ids({ sky: false })).not.toContain('rendering.sky')
    expect(ids({ sky: false })).toEqual(ids(undefined).filter(id => id !== 'rendering.sky'))
    expect(sectionModuleOff('rendering.sky', { sky: false }, SCHEMA)).toBe('sky')
    expect(sectionModuleOff('rendering.imageEffects', { sky: false }, SCHEMA)).toBeUndefined()
  })

  // The schema's word alone makes the screen the sky's: no family of a module, no module.
  it('keeps the sky’s screen of a schema that names no module of its families', () => {
    const plain = { families: SCHEMA.families.map(family => ({ ...family, module: undefined })) }
    expect(ids({ sky: false }, plain)).toContain('rendering.sky')
    expect(sectionModuleOff('rendering.sky', { sky: false }, plain)).toBeUndefined()
  })

  // A family of the sky found by the search leads nowhere while it is off: not listed.
  it('finds no setting of the sky’s family, found again with the module', () => {
    // `as`: a schema holding what the runs read, its families, the world's, the physics world's
    // and the compiler's fields.
    const [sky] = schemaRuns({
      ...SCHEMA,
      world: {},
      objects: { physicsWorld: {} },
      compiler: { properties: {} },
    } as EngineSchema)
    if (!sky) throw new Error('the schema’s families are not run')
    const hit: SearchHit = { kind: 'fields', ...sky }
    expect(sky.module).toBe('sky')
    expect(shownHits([hit], true, { sky: false }, null)).toEqual([])
    expect(shownHits([hit], true, undefined, null)).toEqual([hit])
  })

  // The statistics panel's switch, and the profile only it reads: no dead switch.
  it('draws no switch of the statistics panel, nor finds it, back with the module', () => {
    const stats = descriptorAt('debug.stats')
    const profiling = descriptorAt('debug.profiling')
    if (!stats || !profiling) throw new Error('the Debug section has lost its lines')
    const hit: SearchHit = { kind: 'setting', section: 'debug', descriptor: stats }

    expect(isShown(stats, true, { stats: false })).toBe(false)
    expect(isShown(profiling, true, { stats: false })).toBe(false)
    expect(isShown(stats, true, undefined)).toBe(true)
    expect(shownHits([hit], true, { stats: false }, SCHEMA)).toEqual([])
    expect(shownHits([hit], true, { sky: false }, SCHEMA)).toEqual([hit])
  })
})
