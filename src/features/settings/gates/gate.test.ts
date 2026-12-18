import { describe, expect, it } from 'vitest'
import { on, off } from './conditions'
import { fieldsShownBy, gateKey, gateReasons, GROUP_LEVEL_REASON, type Gate } from './gate'
import type { SettingFacts } from './settingFacts'

const facts = (values: Record<string, unknown>): SettingFacts => ({
  setting: name => values[name],
  skyHas: () => false,
  skyField: () => undefined,
  airLights: [],
  compiler: () => undefined,
  physics: () => undefined,
  post: () => undefined,
  scene: () => false,
  line: () => undefined,
  editor: () => false,
  hasLevel: true,
  dynamicResolution: false,
  moduleOn: () => true,
  skyOffReason: undefined,
  bladesGrow: false,
  bladesClearUnderObjects: false,
  levelWritten: new Set(),
})

const GATES: readonly Gate[] = [
  { fields: ['child', 'grandchild'], when: on('master'), reason: 'gates.master' },
  { fields: ['grandchild'], when: on('child'), reason: 'gates.child' },
  { fields: ['inverse'], when: off('master'), reason: 'gates.inverse' },
  { source: 'compiler', fields: ['child'], when: on('master'), reason: 'gates.compiler' },
]

describe('which rows a table greys, and why', () => {
  it('greys what a group’s named level writes, under a table’s own reason', () => {
    const written = { ...facts({ master: false }), levelWritten: new Set(['child', 'other']) }
    const reasons = gateReasons(GATES, written)
    expect(reasons.get(gateKey('settings', 'other'))).toBe(GROUP_LEVEL_REASON)
    expect(reasons.get(gateKey('settings', 'child'))).toBe('gates.master')
    expect(gateReasons(GATES, facts({ master: true })).has(gateKey('settings', 'other'))).toBe(
      false,
    )
  })

  it('greys what waits on something off, and nothing else', () => {
    const reasons = gateReasons(GATES, facts({ master: false, child: true }))
    expect(reasons.get(gateKey('settings', 'child'))).toBe('gates.master')
    expect(reasons.get(gateKey('settings', 'inverse'))).toBeUndefined()
  })

  it('wakes them when the master is on, and greys the inverse', () => {
    const reasons = gateReasons(GATES, facts({ master: true, child: true }))
    expect(reasons.has(gateKey('settings', 'child'))).toBe(false)
    expect(reasons.get(gateKey('settings', 'inverse'))).toBe('gates.inverse')
  })

  it('says the first thing to do: the table’s order, the root first', () => {
    const reasons = gateReasons(GATES, facts({ master: false, child: false }))
    expect(reasons.get(gateKey('settings', 'grandchild'))).toBe('gates.master')
    const next = gateReasons(GATES, facts({ master: true, child: false }))
    expect(next.get(gateKey('settings', 'grandchild'))).toBe('gates.child')
  })

  it('keeps each source to itself: the same name elsewhere is another field', () => {
    const reasons = gateReasons(GATES, facts({ master: false }))
    expect(reasons.get(gateKey('compiler', 'child'))).toBe('gates.compiler')
    expect(reasons.has(gateKey('physics', 'child'))).toBe(false)
  })
})

describe('the fields a screen draws', () => {
  const fields = { kept: { type: 'boolean' }, dead: { type: 'boolean' } } as const
  const shownFields = fieldsShownBy(new Set([gateKey('settings', 'dead')]))

  it('leaves out what is hidden, for this source only', () => {
    expect(Object.keys(shownFields('settings', fields))).toEqual(['kept'])
    expect(Object.keys(shownFields('compiler', fields))).toEqual(['kept', 'dead'])
  })

  it('answers the same object for the same fields: a memoised row must not redraw', () => {
    expect(shownFields('settings', fields)).toBe(shownFields('settings', fields))
  })
})
