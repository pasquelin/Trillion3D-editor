// @vitest-environment jsdom
// The settings' registry comes with these tables, and it reads the page's address.
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { gateReasons } from './gate'
import { settingFacts } from './settingFacts'
import { GATES } from './tables'
import schemaText from '../../../../public/engine/schema.json?raw'

const schema: EngineSchema = JSON.parse(schemaText)

const SOURCES = {
  project: null,
  level: { settings: { sky: true } },
  staged: {},
  hardwareGroups: null,
  lines: {},
  editor: {},
} as unknown as Parameters<typeof settingFacts>[1] // only what the facts read

/** The middle of many runs: one change of a fact, whole table, whatever else the machine is doing. */
function medianRun(runs: number): number {
  const times = Array.from({ length: runs }, () => {
    const start = performance.now()
    gateReasons(GATES, settingFacts(schema, SOURCES))
    return performance.now() - start
  }).sort((a, b) => a - b)
  return times[Math.floor(runs / 2)] ?? Infinity
}

describe('what one change of a fact costs', () => {
  it('stays well under a frame, the whole table included', () => {
    // Far above what it costs, under a millisecond in a browser, so a busy machine does not trip it:
    // what this holds is the order of magnitude, a table walked once and not once per row.
    expect(medianRun(100)).toBeLessThan(8)
  })
})
