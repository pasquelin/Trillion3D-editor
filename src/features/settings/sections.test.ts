// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { shownHits, type SearchHit } from './search'
import {
  sectionModuleOff,
  SETTINGS_SECTIONS,
  shownSections,
  type SettingsSectionId,
} from './sections'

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
