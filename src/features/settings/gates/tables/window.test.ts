// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { gateKey, gateReasons } from '../gate'
import type { SettingFacts } from '../settingFacts'
import { WINDOW_GATES } from './window'

const facts = (
  lines: Record<string, unknown>,
  editor: Partial<Record<Parameters<SettingFacts['editor']>[0], boolean>> = {},
): SettingFacts => ({
  setting: () => undefined,
  skyHas: () => true,
  skyField: () => undefined,
  airLights: [],
  compiler: () => undefined,
  physics: () => undefined,
  post: () => undefined,
  scene: () => false,
  line: path => lines[path],
  editor: name => editor[name] === true,
  hasLevel: true,
  dynamicResolution: false,
  moduleOn: () => true,
  skyOffReason: undefined,
  bladesGrow: false,
  bladesClearUnderObjects: false,
  levelWritten: new Set(),
})

const reasonOf = (state: SettingFacts, path: string) =>
  gateReasons(WINDOW_GATES, state).get(gateKey('line', path))

describe('the window’s own lines', () => {
  it('profiling waits on the statistics', () => {
    expect(reasonOf(facts({}), 'debug.profiling')).toBe('settings.gates.profiling')
    expect(reasonOf(facts({ 'debug.stats': true }), 'debug.profiling')).toBeUndefined()
  })

  it('the surface preferences wait until the surface snap is armed', () => {
    for (const path of ['three.snapSurfaceAlign', 'three.snapSurfaceOffset']) {
      expect(reasonOf(facts({}), path)).toBe('settings.gates.surfaceSnap')
      expect(reasonOf(facts({}, { surfaceSnapArmed: true }), path)).toBeUndefined()
    }
  })

  it('the movement speed gives way to the bar’s while the view stays open', () => {
    expect(reasonOf(facts({}), 'three.flySpeed')).toBeUndefined()
    expect(reasonOf(facts({}, { sessionFlySpeed: true }), 'three.flySpeed')).toBe(
      'settings.gates.sessionFlySpeed',
    )
  })

  it('turning under the cursor gives way to a selection to turn around', () => {
    const asked = { 'three.orbitAroundSelection': true }
    expect(reasonOf(facts(asked), 'three.orbitUnderCursor')).toBeUndefined()
    expect(reasonOf(facts({}, { hasSelection: true }), 'three.orbitUnderCursor')).toBeUndefined()
    expect(reasonOf(facts(asked, { hasSelection: true }), 'three.orbitUnderCursor')).toBe(
      'settings.gates.orbitAroundSelection',
    )
  })

  it('a sound class’s rule waits on a limit, Master having one for ever', () => {
    for (const group of ['music', 'sfx', 'voice']) {
      const lines = (count: number) => ({ [`audio.${group}.maxCount`]: count })
      expect(reasonOf(facts(lines(0)), `audio.${group}.rule`)).toBe('settings.gates.soundLimit')
      expect(reasonOf(facts(lines(8)), `audio.${group}.rule`)).toBeUndefined()
    }
    expect(reasonOf(facts({}), 'audio.master.rule')).toBeUndefined()
  })

  it('the custom gestures wait on the custom scheme', () => {
    const custom = 'three.navigationCustomOrbit'
    expect(reasonOf(facts({ 'three.navigationPreset': 'studio' }), custom)).toBe(
      'settings.gates.navigationCustom',
    )
    expect(reasonOf(facts({ 'three.navigationPreset': 'custom' }), custom)).toBeUndefined()
  })

  it('the left drag waits on an orbit off the left button', () => {
    const leftDrag = 'three.navigationCustomLeftDrag'
    const custom = { 'three.navigationPreset': 'custom' }
    expect(reasonOf(facts({ ...custom, 'three.navigationCustomOrbit': 'left' }), leftDrag)).toBe(
      'settings.gates.navigationLeftOrbit',
    )
    expect(
      reasonOf(facts({ ...custom, 'three.navigationCustomOrbit': 'leftAlt' }), leftDrag),
    ).toBeUndefined()
  })
})
