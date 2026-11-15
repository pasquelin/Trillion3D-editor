// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { descriptorAt } from './registry'
import { shownHits, type SearchHit } from './search'
import {
  sectionModuleOff,
  SETTINGS_SECTIONS,
  shownSections,
  type SettingsSectionId,
} from './sections'
import { isShown } from './settingDescriptor'

const ids = (modules: Parameters<typeof shownSections>[0]) =>
  shownSections(modules).flatMap(section => [section.id, ...section.children.map(one => one.id)])

describe('the settings pages of a module the project switched off', () => {
  it('are not listed, every other page kept, and come back with the module', () => {
    expect(ids({ physics: false })).not.toContain('physics')
    expect(ids({ physics: false })).toEqual(ids(undefined).filter(id => id !== 'physics'))
    expect(shownSections({ physics: true })).toHaveLength(SETTINGS_SECTIONS.length)
  })

  // Asked for by name — a link, a page kept open as the module went off —, the page says so.
  it('name the module that keeps them off, none for a page of no module or of one on', () => {
    expect(sectionModuleOff('physics', { physics: false })).toBe('physics')
    expect(sectionModuleOff('physics', undefined)).toBeUndefined()
    expect(sectionModuleOff('world', { physics: false })).toBeUndefined()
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
      shownHits(hits, true, modules).map(one => one.section)

    expect(sections({ physics: false })).toEqual(['world'])
    expect(sections(undefined)).toEqual(['physics', 'world'])
  })
})

describe('the settings of the sky and the stats, while the project switches them off', () => {
  // The sky's own rendering screen: every other rendering screen kept.
  it('lists no screen of the sky, which says so when asked for by name', () => {
    expect(ids({ sky: false })).not.toContain('rendering.sky')
    expect(ids({ sky: false })).toEqual(ids(undefined).filter(id => id !== 'rendering.sky'))
    expect(sectionModuleOff('rendering.sky', { sky: false })).toBe('sky')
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
    expect(shownHits([hit], true, { stats: false })).toEqual([])
    expect(shownHits([hit], true, { sky: false })).toEqual([hit])
  })
})
