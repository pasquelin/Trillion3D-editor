import { describe, expect, it } from 'vitest'
import { BRUSH_SETTINGS_BY_TOOL } from '@/engines/canvas/brush'
import type { CanvasTool } from '@/engines/canvas/canvasTool'
import { selectsWith } from '@/engines/canvas/canvasTool'
import { i18n } from '@/i18n/i18n'
import { DEFAULT_TOOL } from '@/stores/canvasViews'
import { optionsOf, valueOf, type OptionRow } from './toolOptions'

/** Every tool of the engine, read off the table that already names them all. */
const TOOLS = Object.keys(BRUSH_SETTINGS_BY_TOOL).filter(
  (tool): tool is CanvasTool => tool in BRUSH_SETTINGS_BY_TOOL,
)
const names = (rows: readonly OptionRow[] | undefined) => (rows ?? []).map(row => row.of)

// The table the options bar and Details' Selection section draw the tools' rows from.
describe('the options of each tool', () => {
  it('puts on the bar the brush settings the engine reads, nothing it ignores', () => {
    for (const tool of TOOLS) {
      const bar = names(optionsOf(tool, null).bar?.rows)
      expect(bar.slice(0, BRUSH_SETTINGS_BY_TOOL[tool].length)).toEqual(
        BRUSH_SETTINGS_BY_TOOL[tool],
      )
    }
  })

  // Through `optionsOf`, which fails for a tool given rows without its sentence: its menu was gone.
  it('gives a menu its own sentence wherever it has rows, and none without', () => {
    for (const tool of TOOLS) {
      const { bar } = optionsOf(tool, null)
      if (bar) expect(i18n.exists(bar.hintKey)).toBe(true)
      else expect(BRUSH_SETTINGS_BY_TOOL[tool]).toEqual([])
    }
  })

  it('adds the points to a polygon and a star, with the sentence that says so', () => {
    expect(names(optionsOf('shape', 'star').bar?.rows)).toEqual(['size', 'opacity', 'sides'])
    expect(optionsOf('shape', 'polygon').bar?.hintKey).toBe('imageTools.ringSettingsHint')
    expect(names(optionsOf('shape', 'rectangle').bar?.rows)).toEqual(['size', 'opacity'])
  })

  it('keeps the wand’s tolerance on the bar and how it takes pixels in Details', () => {
    const wand = optionsOf('wand', null)

    expect(names(wand.bar?.rows)).toEqual(['tolerance'])
    expect(names(wand.selection)).toEqual(['contiguous', 'antiAlias', 'sampleAll', 'modifyBy'])
    expect(names(optionsOf('quickSelect', null).selection)).toEqual(['sampleAll', 'modifyBy'])
    expect(names(optionsOf('select', null).selection)).toEqual(['modifyBy'])
  })

  it('offers Details a section only under a tool that selects, and no option twice', () => {
    for (const tool of TOOLS) {
      const { bar, selection } = optionsOf(tool, 'star')
      if (!selectsWith(tool)) expect(selection).toEqual([])
      const all = [...names(bar?.rows), ...names(selection)]
      expect(new Set(all).size).toBe(all.length)
    }
  })

  it('puts every number’s reset within its own bounds, every row named and explained', () => {
    for (const tool of TOOLS) {
      const { bar, selection } = optionsOf(tool, 'star')
      for (const row of [...(bar?.rows ?? []), ...selection]) {
        expect(i18n.exists(row.labelKey) && i18n.exists(row.hintKey)).toBe(true)
        if (row.kind === 'number') {
          expect(valueOf(DEFAULT_TOOL, row)).toBeGreaterThanOrEqual(row.min)
          expect(valueOf(DEFAULT_TOOL, row)).toBeLessThanOrEqual(row.max)
        }
      }
    }
  })
})
