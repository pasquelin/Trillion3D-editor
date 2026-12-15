import { describe, expect, it } from 'vitest'
import {
  above,
  airLight,
  all,
  among,
  any,
  atLeast,
  atMost,
  below,
  compiler,
  differs,
  editor,
  equals,
  holds,
  lineIs,
  lineOn,
  not,
  off,
  on,
  post,
  resolutionDynamic,
  scene,
  skyField,
  skyPart,
} from './conditions'
import type { SettingFacts } from './settingFacts'

const facts = (
  values: Record<string, unknown>,
  more: Partial<SettingFacts> = {},
): SettingFacts => ({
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
  ...more,
})

describe('the words a gate is written in', () => {
  it('on and off read a switch', () => {
    expect(holds(on('a'), facts({ a: true }))).toBe(true)
    expect(holds(on('a'), facts({ a: false }))).toBe(false)
    expect(holds(off('a'), facts({ a: false }))).toBe(true)
    expect(holds(off('a'), facts({ a: true }))).toBe(false)
  })

  it('equals and differs compare a value', () => {
    expect(holds(equals('a', 'x'), facts({ a: 'x' }))).toBe(true)
    expect(holds(differs('a', 'off'), facts({ a: 'max' }))).toBe(true)
    expect(holds(differs('a', 'off'), facts({ a: 'off' }))).toBe(false)
  })

  it('above, below and their closed forms read numbers, and nothing else', () => {
    expect(holds(above('a', 0), facts({ a: 1 }))).toBe(true)
    expect(holds(above('a', 0), facts({ a: 0 }))).toBe(false)
    expect(holds(above('a', 0), facts({ a: 'many' }))).toBe(false)
    expect(holds(below('a', 1), facts({ a: 0.5 }))).toBe(true)
    expect(holds(below('a', 1), facts({ a: 1 }))).toBe(false)
    expect(holds(below('a', 1), facts({ a: undefined }))).toBe(false)
    expect(holds(atLeast('a', 1), facts({ a: 1 }))).toBe(true)
    expect(holds(atLeast('a', 1), facts({ a: 0 }))).toBe(false)
    expect(holds(atMost('a', 1), facts({ a: 1 }))).toBe(true)
    expect(holds(atMost('a', 1), facts({ a: 2 }))).toBe(false)
  })

  it('among reads one of several values', () => {
    expect(holds(among('a', ['x', 'y']), facts({ a: 'y' }))).toBe(true)
    expect(holds(among('a', ['x', 'y']), facts({ a: 'z' }))).toBe(false)
  })

  it('all, any and not combine', () => {
    const state = facts({ a: true, b: false })
    expect(holds(all(on('a'), off('b')), state)).toBe(true)
    expect(holds(all(on('a'), on('b')), state)).toBe(false)
    expect(holds(any(on('b'), on('a')), state)).toBe(true)
    expect(holds(any(on('b'), off('a')), state)).toBe(false)
    expect(holds(not(on('b')), state)).toBe(true)
  })

  it('reads the sky parts and fields, and says nothing of a scene that is not open', () => {
    const open = facts(
      {},
      {
        skyHas: part => part === 'clouds',
        skyField: (part, field) => part === 'sun' && field === 'castShadow',
      },
    )
    expect(holds(skyPart('clouds'), open)).toBe(true)
    expect(holds(skyPart('sun'), open)).toBe(false)
    expect(holds(skyField('sun', 'castShadow'), open)).toBe(true)
    expect(holds(skyField('sun', 'shadowsAir'), open)).toBe(false)
    const shut = { ...open, hasLevel: false }
    expect(holds(skyPart('sun'), shut)).toBe(true)
    expect(holds(skyField('sun', 'shadowsAir'), shut)).toBe(true)
  })

  it('asks one light of the air to hold every field at once', () => {
    const light = (fields: Record<string, unknown>) => (field: string) => fields[field]
    const asked = airLight({ cast: { equals: true }, strength: { above: 0 } })
    const with2 = (...fields: Record<string, unknown>[]) =>
      facts({}, { airLights: fields.map(light) })
    expect(holds(asked, with2())).toBe(false)
    expect(holds(asked, with2({ cast: true, strength: 1 }))).toBe(true)
    expect(holds(asked, with2({ cast: true, strength: 0 }))).toBe(false)
    // Two lights holding one each is not one light holding both.
    expect(holds(asked, with2({ cast: true, strength: 0 }, { cast: false, strength: 1 }))).toBe(
      false,
    )
    expect(holds(asked, with2({ cast: false }, { cast: true, strength: 1 }))).toBe(true)
    expect(holds(asked, { ...with2(), hasLevel: false })).toBe(true)
  })

  it('reads the level’s post-process, and says nothing without a level', () => {
    const open = facts({}, { post: name => (name === 'vignette' ? 0 : undefined) })
    expect(holds(post('vignette', { above: 0 }), open)).toBe(false)
    expect(holds(post('vignette', { above: 0 }), { ...open, hasLevel: false })).toBe(true)
  })

  it('reads the compiler, the window’s lines, the resolution and the editor', () => {
    const state = facts(
      {},
      {
        compiler: () => 'spatialHash',
        line: path => path === 'debug.stats',
        editor: name => name === 'surfaceSnapArmed',
        dynamicResolution: true,
      },
    )
    expect(holds(compiler('partitionScheme', { equals: 'spatialHash' }), state)).toBe(true)
    expect(holds(lineOn('debug.stats'), state)).toBe(true)
    expect(holds(lineIs('debug.other', { equals: true }), state)).toBe(false)
    expect(holds(resolutionDynamic, state)).toBe(true)
    expect(holds(editor('surfaceSnapArmed'), state)).toBe(true)
    expect(holds(editor('hasSelection'), state)).toBe(false)
  })

  it('asks the scene for a content, and asks nothing of it while no level is open', () => {
    const holding = { scene: (fact: string) => fact === 'lightPattern' }
    expect(holds(scene('lightPattern'), facts({}, holding))).toBe(true)
    expect(holds(scene('firstPersonObject'), facts({}, holding))).toBe(false)
    expect(holds(scene('firstPersonObject'), facts({}, { ...holding, hasLevel: false }))).toBe(true)
  })
})
