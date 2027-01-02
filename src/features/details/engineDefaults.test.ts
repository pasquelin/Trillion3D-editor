import { describe, expect, it } from 'vitest'
import type { EngineSchema, FieldSchema, ObjectDefaults } from '@/engine/engineSchema'
import { createActor, lightActor, meshActor } from '@/model/factory'
import schemaJson from '../../../public/engine/schema.json'
import { withEngineDefaults } from './engineDefaults'

// The generated file, read as the editor fetches it.
const schema = schemaJson as unknown as EngineSchema

const BARE: Record<string, FieldSchema> = {
  castShadow: { type: 'boolean' },
  intensity: { type: 'number' },
  color: { type: 'string', format: 'color' },
}

describe('an engine row before anything is set', () => {
  it('shows what a fresh object of the actor’s kind holds, from the engine’s own table', () => {
    const sun = withEngineDefaults(schema, lightActor('directional', 'Sun'), 'light', BARE)
    const bulb = withEngineDefaults(schema, lightActor('point', 'Bulb'), 'light', BARE)
    // Each kind its own: a sun's 10 lux, a bulb's own; a colour as the row draws it.
    expect(sun.intensity?.default).toBe(10)
    expect(bulb.intensity?.default).not.toBe(10)
    expect(sun.color?.default).toBe('#ffffff')
    expect(sun.castShadow?.default).toBe(true)
  })

  it('reads a body’s defaults, the body being made only in play', () => {
    const fields = withEngineDefaults(schema, meshActor('box', 'Crate'), 'physics', {
      gravityScale: { type: 'number' },
    })
    expect(fields.gravityScale?.default).toBe(1)
  })

  it('keeps a default the schema gives, and answers the same object for the same question', () => {
    const given = { ...BARE, intensity: { type: 'number', default: 3 } } satisfies Record<
      string,
      FieldSchema
    >
    const lamp = lightActor('spot', 'Lamp')
    const once = withEngineDefaults(schema, lamp, 'light', given)
    expect(once.intensity?.default).toBe(3)
    expect(withEngineDefaults(schema, lamp, 'light', given)).toBe(once)
  })

  it('reads a shape as static where the engine leaves its mobility unset', () => {
    const fields = withEngineDefaults(schema, meshActor('box', 'Crate'), 'object', {
      mobility: { type: 'string' },
    })
    expect(fields.mobility?.default).toBe('static')
  })

  it('shows what the editor makes the object with over the engine’s own default', () => {
    const side = { side: { type: 'string' } } satisfies Record<string, FieldSchema>
    const floor = withEngineDefaults(schema, meshActor('plane', 'Floor'), 'material', side)
    const crate = withEngineDefaults(schema, meshActor('box', 'Crate'), 'material', side)
    // A plane is drawn from both faces; the engine's own material from its front.
    expect(floor.side?.default).toBe('double')
    expect(crate.side?.default).toBe('front')
    const ground = withEngineDefaults(schema, lightActor('hemisphere', 'Sky'), 'light', {
      groundColor: { type: 'string', format: 'color' },
    })
    expect(ground.groundColor?.default).toBe('#3a3226')
  })

  it('lets a kind’s « none » clear what the plain kind holds', () => {
    const table: ObjectDefaults = {
      types: { Light: { plain: null, kinds: ['point', 'directional'] } },
      defaults: [
        { type: 'Light', field: 'shadowDistance', default: 40 },
        { type: 'Light', kind: 'point', field: 'shadowDistance', default: null },
      ],
    }
    const shadow = { shadowDistance: { type: 'number' } } satisfies Record<string, FieldSchema>
    const own = { ...schema, objectDefaults: table }
    const bulb = withEngineDefaults(own, lightActor('point', 'Bulb'), 'light', shadow)
    const sun = withEngineDefaults(own, lightActor('directional', 'Sun'), 'light', shadow)
    expect(bulb.shadowDistance?.default).toBeUndefined()
    expect(sun.shadowDistance?.default).toBe(40)
  })

  // `loadPriorityOf`: an object with none written loads by its parent's; 128 is the root's alone.
  it('shows a load priority left unwritten as its parent’s, never the root’s 128', () => {
    const own = { loadPriority: schema.objects.object.loadPriority ?? {} }
    const light = { loadPriority: schema.objects.light.loadPriority ?? {} }
    const rows = [
      withEngineDefaults(schema, meshActor('box', 'Crate'), 'object', own),
      withEngineDefaults(schema, lightActor('point', 'Bulb'), 'light', light),
      withEngineDefaults(schema, createActor('model', { name: 'Rock' }), 'object', own),
    ]
    for (const fields of rows) {
      expect(fields.loadPriority?.default).toBeUndefined()
      expect(fields.loadPriority?.inherited).toBe(true)
    }
  })
})
