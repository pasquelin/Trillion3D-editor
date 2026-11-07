import type { World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from './engineSchema'
import { applyEngineSettings } from './engineSettings'

const SCHEMA = {
  families: [],
  world: {},
  quality: { presets: [], groups: [], levels: [], resolutionModes: [] },
  diagnostics: [],
  compiler: { properties: {} },
} as unknown as EngineSchema // only the families and the groups are read

/** The engine's layers as `quality.ts` of the engine keeps them: a value written by the page and a
 *  group given back to the preset (`set(group, 'preset')`) clears the page layer of the group's
 *  settings; a preset writes only its own layer. */
function layeredWorld() {
  const page = new Map<string, unknown>()
  const presetLayer = new Map<string, unknown>()
  const groupOf: Record<string, string> = { bounce: 'globalIllumination' }
  const world = {
    quality: {
      set(group: string, level: string) {
        for (const [name, owner] of Object.entries(groupOf)) {
          if (owner !== group) continue
          if (level === 'preset') page.delete(name)
          else page.set(name, `level:${level}`)
        }
      },
      set preset(name: string) {
        presetLayer.set('preset', name)
      },
      resolution: {},
    },
    set bounce(value: unknown) {
      page.set('bounce', value)
    },
  }
  return { world: world as unknown as World, page } // a stand-in with the members the call writes
}

describe('applyEngineSettings', () => {
  it('keeps a hand-written value when every group follows the preset', () => {
    const { world, page } = layeredWorld()
    applyEngineSettings(world, SCHEMA, {
      values: { bounce: false },
      quality: { preset: 'fine', groups: { globalIllumination: 'preset' } },
    })
    expect(page.get('bounce')).toBe(false)
  })

  it('lets a group on a level of its own write over the value', () => {
    const { world, page } = layeredWorld()
    applyEngineSettings(world, SCHEMA, {
      values: { bounce: false },
      quality: { groups: { globalIllumination: 'max' } },
    })
    expect(page.get('bounce')).toBe('level:max')
  })

  it('writes the preset, the groups following it, the values, then the groups on a level of their own', () => {
    const calls: string[] = []
    const world = {
      quality: {
        set(group: string, level: string) {
          calls.push(`group ${group} ${level}`)
        },
        set preset(name: string) {
          calls.push(`preset ${name}`)
        },
      },
      set bounce(value: unknown) {
        calls.push(`value bounce ${String(value)}`)
      },
    } as unknown as World // a stand-in recording the members the call writes
    applyEngineSettings(world, SCHEMA, {
      values: { bounce: false },
      quality: { preset: 'fine', groups: { globalIllumination: 'max', reflections: 'preset' } },
    })
    expect(calls).toEqual([
      'preset fine',
      'group reflections preset',
      'value bounce false',
      'group globalIllumination max',
    ])
  })

  it('writes the schema default of a value that has gone, alone and inside a family', () => {
    const schema = {
      ...SCHEMA,
      families: [
        {
          name: 'film',
          member: 'film',
          group: 'imageEffects',
          fields: { exposure: { default: 1 } },
        },
      ],
      world: { bounce: { default: true } },
    } as unknown as EngineSchema // only the families and the world fields are read
    const writes: string[] = []
    const world = {
      quality: { set() {}, resolution: {} },
      set bounce(value: unknown) {
        writes.push(`bounce ${String(value)}`)
      },
      set film(value: unknown) {
        writes.push(`film ${JSON.stringify(value)}`)
      },
    } as unknown as World // a stand-in recording the members the call writes
    applyEngineSettings(world, schema, { values: { bounce: false, exposure: 2 } })
    expect(writes).toEqual(['bounce false', 'film {"exposure":2}'])
    writes.length = 0
    applyEngineSettings(world, schema, { values: {} })
    expect(writes.sort()).toEqual(['bounce true', 'film {"exposure":1}'])
    writes.length = 0
    applyEngineSettings(world, schema, { values: {} })
    expect(writes).toEqual([])
  })
})
