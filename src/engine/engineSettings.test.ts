import type { World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import shipped from '../../public/engine/schema.json'
import { SettingsSchema, type EngineSchema } from './engineSchema'
import { applyEngineSettings, noteEngineSettings } from './engineSettings'
import type { EngineSettings } from '@/model/level'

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

  it('writes the schema default of a world field that has gone, and clears a family’s', () => {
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
      set film(options: Record<string, unknown>) {
        const fields = Object.entries(options).map(([field, value]) => `${field}=${String(value)}`)
        writes.push(`film ${fields.join()}`)
      },
    } as unknown as World // a stand-in recording the members the call writes
    applyEngineSettings(world, schema, { values: { bounce: false, exposure: 2 } })
    expect(writes).toEqual(['bounce false', 'film exposure=2'])
    writes.length = 0
    applyEngineSettings(world, schema, { values: {} })
    // `undefined` gives the field back to the preset: the engine clears what the page wrote of it.
    expect(writes.sort()).toEqual(['bounce true', 'film exposure=undefined'])
    writes.length = 0
    applyEngineSettings(world, schema, { values: {} })
    expect(writes).toEqual([])
  })

  it('lets the preset write a family field again once the settings leave it out', () => {
    const schema = {
      ...SCHEMA,
      families: [
        {
          name: 'foliage',
          member: 'foliage',
          group: 'foliage',
          fields: { foliageDensityScale: { default: 1 } },
        },
      ],
    } as unknown as EngineSchema // only the families are read
    /** What each preset's Foliage level writes, as the engine's table says. */
    const LEVELS: Record<string, number> = { smooth: 0, balanced: 0.4 }
    const page = new Map<string, unknown>()
    let preset = 'balanced'
    const world = {
      quality: {
        set() {},
        set preset(name: string) {
          preset = name
        },
        resolution: {},
      },
      // The engine's family setter: a value writes the page's layer, `undefined` or `null` clears it.
      set foliage(options: Record<string, unknown>) {
        for (const [field, value] of Object.entries(options))
          if (value == null) page.delete(field)
          else page.set(field, value)
      },
    } as unknown as World // a stand-in with the members the call writes
    // The page's value over the preset's level, the level's, else the default.
    const drawn = () => page.get('foliageDensityScale') ?? LEVELS[preset] ?? 1
    const quality = { preset: 'balanced' }
    applyEngineSettings(world, schema, { values: { foliageDensityScale: 0.7 }, quality })
    expect(drawn()).toBe(0.7)
    applyEngineSettings(world, schema, { quality })
    expect(drawn()).toBe(0.4)
    applyEngineSettings(world, schema, { quality: { preset: 'smooth' } })
    expect(drawn()).toBe(0)
  })

  /** A world recording what is written of its quality and its live physics. */
  function recordingWorld() {
    const calls: string[] = []
    const world = {
      quality: {
        set(group: string, level: string) {
          calls.push(`group ${group} ${level}`)
        },
        set preset(name: string) {
          calls.push(`preset ${name}`)
        },
        set resolution(value: unknown) {
          calls.push(`resolution ${JSON.stringify(value)}`)
        },
      },
      physics: {
        gravity: null,
        set simulationRange(value: unknown) {
          calls.push(`physics simulationRange ${String(value)}`)
        },
        set fixedStep(value: unknown) {
          calls.push(`physics fixedStep ${String(value)}`)
        },
        set budget(value: unknown) {
          calls.push(`physics budget ${JSON.stringify(value)}`)
        },
      },
    } as unknown as World // a stand-in recording the members the call writes
    return { world, calls }
  }

  /** A game's world, which is given the live physics fields. */
  const GAME = { physics: true }

  const PHYSICS_SCHEMA = {
    ...SCHEMA,
    objects: {
      physicsWorld: {
        simulationRange: { type: 'number', default: null },
        step: { type: 'number', default: 1 / 60 },
        budget: { type: 'object', default: { bodies: 16384, threads: 8 } },
        gpuDebris: { type: 'boolean', default: false },
      },
    },
  } as unknown as EngineSchema // only the physics world's defaults are read

  it('gives the preset, a group and a live physics field the next settings leave out back to the engine', () => {
    const { world, calls } = recordingWorld()
    applyEngineSettings(
      world,
      PHYSICS_SCHEMA,
      {
        quality: { preset: 'max', groups: { shadows: 'low' } },
        physics: { simulationRange: 40, gravity: 9 },
      },
      GAME,
    )
    calls.length = 0
    applyEngineSettings(world, PHYSICS_SCHEMA, {}, GAME)
    expect(calls).toEqual(['preset auto', 'group shadows preset', 'physics simulationRange null'])
    calls.length = 0
    applyEngineSettings(world, PHYSICS_SCHEMA, {}, GAME)
    expect(calls).toEqual([])
  })

  it('knows what a world was made with, writes its live physics, and gives it back when left out', () => {
    const { world, calls } = recordingWorld()
    noteEngineSettings(world, {
      quality: { preset: 'smooth', resolution: { mode: 'native', scale: 0.5 } },
      physics: { simulationRange: 40, step: 0.01 },
    })
    // `createWorld` took the rest; the step is the live world's `fixedStep`.
    expect(calls).toEqual(['physics simulationRange 40', 'physics fixedStep 0.01'])
    calls.length = 0
    applyEngineSettings(world, PHYSICS_SCHEMA, {}, GAME)
    expect(calls).toEqual([
      'preset auto',
      'physics simulationRange null',
      `physics fixedStep ${1 / 60}`,
      'resolution {"mode":"native","standard":true}',
    ])
  })

  it('gives a budget a scene leaves out back to the engine’s whole one', () => {
    const { world, calls } = recordingWorld()
    applyEngineSettings(world, PHYSICS_SCHEMA, { physics: { budget: { bodies: 100 } } }, GAME)
    expect(calls).toContain('physics budget {"bodies":100}')
    calls.length = 0
    applyEngineSettings(world, PHYSICS_SCHEMA, {}, GAME)
    expect(calls).toContain('physics budget {"bodies":16384,"threads":8}')
  })

  it('reports a physics field the world has no live member for, and writes the step live', () => {
    const { world } = recordingWorld()
    expect(noteEngineSettings(world, { physics: { step: 0.01, drag: 2 } })).toEqual([
      "physics.drag: not a live field of the world's physics",
    ])
    expect(applyEngineSettings(world, PHYSICS_SCHEMA, { physics: { drag: 2 } }, GAME)).toEqual([
      "physics.drag: not a live field of the world's physics",
    ])
  })

  it('refuses a field read once as the world is made only where it differs from what made it', () => {
    const on = { physics: { gpuDebris: true } }
    const off = { physics: { gpuDebris: false } }
    const refused = [
      'physics.gpuDebris: read once, as the world is made; start the game again to change it',
    ]
    const answers = (made: Parameters<typeof noteEngineSettings>, scenes: EngineSettings[]) => {
      expect(noteEngineSettings(...made)).toEqual([])
      return scenes.map(scene => applyEngineSettings(made[0], PHYSICS_SCHEMA, scene, GAME))
    }

    // The value the world was made with decides, never the last one written.
    expect(answers([recordingWorld().world, on], [on, off, off, on, {}])).toEqual([
      [],
      refused,
      refused,
      [],
      refused,
    ])
    expect(answers([recordingWorld().world, {}], [off, {}, on])).toEqual([[], [], refused])
    // Made without its physics, the project's module off: the option never reached the world.
    expect(answers([recordingWorld().world, on, {}], [on, off])).toEqual([refused, []])
  })

  it("tells the editor's world no physics: it simulates nothing", () => {
    const { world, calls } = recordingWorld()
    expect(
      applyEngineSettings(world, PHYSICS_SCHEMA, { physics: { simulationRange: 40, drag: 2 } }),
    ).toEqual([])
    expect(calls).toEqual([])
  })
})

describe('the part of the schema a game writes settings by', () => {
  it('reads from the schema the engine ships', () => {
    expect(SettingsSchema.safeParse(shipped).success).toBe(true)
  })

  it('knows the physics defaults a scene leaving one out goes back to', () => {
    const physics = SettingsSchema.parse(shipped).objects.physicsWorld
    expect(physics.step?.default).toBeCloseTo(1 / 60)
    expect(physics.restitutionThreshold?.default).toBe(10)
    expect(physics.simulationRange?.default).toBeNull()
  })

  it('refuses a file cut short or of another kind', () => {
    expect(SettingsSchema.safeParse({ families: 'film' }).success).toBe(false)
    expect(SettingsSchema.safeParse(null).success).toBe(false)
  })
})
