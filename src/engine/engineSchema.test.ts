import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { isRecord } from '@shared/guards'
import schemaText from '../../public/engine/schema.json?raw'
import wordsText from '../../public/engine/schema-descriptions.json?raw'
import {
  checkValue,
  EngineObjectClass,
  engineSchema,
  type EngineSchema,
  familyOf,
  type FieldSchema,
  loadEngineDescriptions,
  loadEngineSchema,
  onEngineSchema,
  settingField,
  takenNumber,
  valueRefusal,
} from './engineSchema'
import en from '@/i18n/en/settings.json'

const at = (root: unknown, path: string): unknown =>
  path.split('/').reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), root)

describe('the fields’ sentences, apart from the schema', () => {
  // `pnpm engine:schema` writes both files: each sentence lands on a field, and the schema names
  // the very file it was written with.
  it('pairs every sentence with a field of the schema it names', async () => {
    const schema: unknown = JSON.parse(schemaText)
    const words: Record<string, string> = JSON.parse(wordsText)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(wordsText))
    const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0'))
    const version = hex.join('').slice(0, 12)

    expect(isRecord(schema) && schema.descriptions).toBe(`schema-descriptions.json?v=${version}`)
    expect(schemaText).not.toContain('"description"')
    expect(Object.keys(words).filter(path => !isRecord(at(schema, path)))).toEqual([])
  })

  it('starts without them, and sets them back once asked', async () => {
    const field = 'families/0/fields/bloomCross'
    const bare = {
      families: [{ name: 'bloom', member: 'bloom', group: null, fields: { bloomCross: {} } }],
      world: {},
      compiler: { properties: {} },
      // Every class: a schema that lacks one is refused as written before it.
      objects: Object.fromEntries(EngineObjectClass.options.map(name => [name, {}])),
      modules: [],
      descriptions: 'schema-descriptions.json?v=1',
    }
    const served: Record<string, unknown> = {
      '/engine/schema.json': bare,
      '/engine/schema-descriptions.json?v=1': { [field]: 'How wide the cross spreads.' },
    }
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(served[url])))
    const heard = vi.fn()
    const stop = onEngineSchema(heard)

    const schema = await loadEngineSchema()
    expect(settingField(schema, 'bloomCross')?.description).toBeUndefined()

    const described = await loadEngineDescriptions()
    expect(settingField(described, 'bloomCross')?.description).toBe('How wide the cross spreads.')
    expect(engineSchema()).toBe(described)
    expect(heard).toHaveBeenCalledTimes(2)
    stop()
    vi.unstubAllGlobals()
  })
})

describe('the world’s wind, in the schema', () => {
  // A family like the others: its settings window draws it, each field at the engine's default.
  it(
    'lists the family `wind` with each field of the engine’s rules, its default and bounds',
    {
      timeout: 30_000,
    },
    async () => {
      const { WIND_RULES } = await import('#engine/packages/sdk-core/src/contracts/windOptions.ts')
      const schema: EngineSchema = JSON.parse(schemaText)
      const wind = schema.families.find(family => family.name === 'wind')
      expect(wind?.member).toBe('wind')
      expect(Object.keys(wind?.fields ?? {})).toEqual(Object.keys(WIND_RULES))
      for (const [field, rule] of Object.entries(WIND_RULES))
        expect(wind?.fields[field]?.default).toBe(rule.default)
      expect(wind?.fields.windDirection).toMatchObject({ minimum: 0, maximum: 360 })
      expect(wind?.fields.windGustStrength).toMatchObject({ minimum: 0, maximum: 1 })
      expect(familyOf(schema, 'windSpeed')?.name).toBe('wind')
      expect(en.settings.families.wind).toBe('Wind')
    },
  )
})

describe('the foliage settings, in the schema', () => {
  // The grass's shadow settings are the engine's own: each field at its default and bounds.
  it(
    'lists the grass’s shadow distance and wind shadow levels with the engine’s default and bounds',
    {
      timeout: 30_000,
    },
    async () => {
      const { FOLIAGE_RULES } =
        await import('#engine/packages/sdk-core/src/contracts/foliageOptions.ts')
      const schema: EngineSchema = JSON.parse(schemaText)
      const foliage = schema.families.find(family => family.name === 'foliage')
      expect(Object.keys(foliage?.fields ?? {})).toEqual(Object.keys(FOLIAGE_RULES))
      for (const [field, rule] of Object.entries(FOLIAGE_RULES))
        expect(foliage?.fields[field]?.default).toBe(rule.default)
      expect(foliage?.fields.grassShadowDistanceScale).toMatchObject({
        minimum: 0,
        maximum: 4,
      })
      expect(foliage?.fields.grassWindShadowLevelBias).toMatchObject({
        type: 'integer',
        minimum: 0,
        maximum: 8,
      })
    },
  )

  it('lists what an object does to the grass under it, three words, auto by default', () => {
    const schema: EngineSchema = JSON.parse(schemaText)
    expect(schema.objects.object.grassUnder).toEqual({
      type: 'string',
      enum: ['auto', 'clear', 'keep'],
    })
  })
})

describe('the load priority, in the schema', () => {
  it('lists what loads first, an object’s and a light’s word or whole number on the one scale or none, and a source’s, 128 by default, each word with its mark', async () => {
    const { LOAD_PRIORITY } =
      await import('#engine/packages/sdk-core/src/contracts/loadPriority.ts')
    const schema: EngineSchema = JSON.parse(schemaText)
    const scale = {
      anyOf: [
        { type: 'integer', minimum: 0, maximum: 255 },
        { type: 'string', enum: ['critical', 'high', 'normal', 'low', 'deferred'] },
      ],
      marks: { ...LOAD_PRIORITY },
    }
    // An object's and a light's are the engine's own shape: a word of the scale or a whole number
    // in its range, or none, which follows the parent.
    for (const fields of [schema.objects.object, schema.objects.light])
      expect(fields.loadPriority).toEqual({ ...scale, nullable: true })
    expect(schema.objects.streamingSource?.priority).toEqual({ ...scale, default: 128 })
    expect(
      familyOf(schema, 'worldStreamingPriority')?.fields.worldStreamingPriority?.marks,
    ).toEqual(LOAD_PRIORITY)
  })

  it('takes a word of the scale or a number in its range, and refuses the rest in its own words', () => {
    const schema: EngineSchema = JSON.parse(schemaText)
    const priority = schema.objects.streamingSource!.priority!
    expect(valueRefusal(priority, 'critical')).toBeNull()
    expect(valueRefusal(priority, 64)).toBeNull()
    expect(valueRefusal(priority, 900)?.code).toBe('max')
    expect(valueRefusal(priority, 'urgent')?.code).toBe('choice')
    const own = schema.objects.object.loadPriority!
    expect(valueRefusal(own, 'high')).toBeNull()
    expect(valueRefusal(own, 0)).toBeNull()
    expect(valueRefusal(own, 300)?.code).toBe('max')
    expect(valueRefusal(own, 12.5)?.code).toBe('whole')
    expect(valueRefusal(own, -1)?.code).toBe('min')
  })
})

describe('the loading display, in the schema', () => {
  it('lists whether the first image waits for the view, a mist hides the far world, an arrival dithers in and the read ranges are kept for the next visit', () => {
    const schema: EngineSchema = JSON.parse(schemaText)
    const family = schema.families.find(({ name }) => name === 'loadingDisplay')
    expect(family?.member).toBe('loadingDisplay')
    expect(family?.fields).toEqual({
      loadingVeil: { type: 'boolean', default: true },
      loadingMist: { type: 'boolean', default: true },
      loadingDither: { type: 'boolean', default: true },
      loadingRangeStore: { type: 'boolean', default: true },
    })
  })
})

describe('the engine’s modules, in the schema', () => {
  // `pnpm engine:schema` reads them off the engine's one table: its order, its sentences. The
  // table's first import transforms the engine's module sources, past 5 s on a loaded machine.
  it(
    'lists every module of the engine’s table, in its order, with what the manager reads',
    {
      timeout: 30_000,
    },
    async () => {
      const { ENGINE_MODULES } = await import('#engine/packages/sdk-core/src/modules/table.ts')
      const schema: unknown = JSON.parse(schemaText)
      const listed = isRecord(schema) ? schema.modules : undefined

      expect(listed).toEqual(
        ENGINE_MODULES.map(({ name, summary, requires, parts, enabledByDefault }) => ({
          name,
          summary,
          requires: [...requires],
          parts: [...parts],
          enabledByDefault,
        })),
      )
    },
  )

  it('refuses a schema written before the modules were listed', async () => {
    vi.resetModules()
    const fresh = await import('./engineSchema')
    const old = {
      families: [],
      world: {},
      compiler: { properties: {} },
      objects: Object.fromEntries(EngineObjectClass.options.map(name => [name, {}])),
    }
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(old)))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })

    await expect(fresh.loadEngineSchema()).rejects.toThrow('lists no modules')
  })
})

describe('a value checked against its field', () => {
  const shape: FieldSchema = {
    type: 'object',
    properties: { radius: { type: 'number', minimum: 0 }, axis: { type: 'array' } },
  }
  const shapes: FieldSchema = { type: 'array', items: shape, maxItems: 2 }

  it('takes a null as the default of a setting or of a field of a record', () => {
    expect(checkValue(shapes, null)).toBeNull()
    expect(checkValue(shape, { radius: null })).toBeNull()
  })

  it('reads a list item by item, a null in it at any depth refused', () => {
    expect(checkValue(shapes, [{ radius: 5 }])).toBeNull()
    expect(checkValue(shapes, 'round')).toBe('must be a list')
    expect(checkValue(shapes, [{}, {}, {}])).toBe('must hold at most 2 items')
    expect(checkValue(shapes, [null])).toBe('item 0 must not be null')
    expect(checkValue(shapes, [{ radius: null }])).toBe('item 0 radius must not be null')
    expect(checkValue(shapes, [{ radius: -1 }])).toBe('item 0 radius must be at least 0')
  })

  it('takes a null in a list where it is the field’s « none »', () => {
    const open: FieldSchema = {
      type: 'array',
      items: { type: 'object', properties: { limitedSlip: { type: 'number', none: true } } },
    }

    expect(checkValue(open, [{ limitedSlip: null }])).toBeNull()
    expect(checkValue(open, [{ limitedSlip: 2 }])).toBeNull()
  })

  it('refuses a field a record does not name, where it names its fields', () => {
    expect(checkValue(shapes, [{ radus: 5 }])).toBe(
      'item 0 radus is not one of its fields: radius, axis',
    )
    expect(checkValue({ type: 'object' }, { anything: 1 })).toBeNull()
    expect(checkValue(shape, [1])).toBe('must be a record')
  })

  // A record or a list refused said the first alternative's words: « must be true or false ».
  it('refuses a value of several kinds in the words of the kind it has, a record’s or a list’s', () => {
    const either: FieldSchema = { anyOf: [{ type: 'boolean' }, shape] }
    expect(checkValue(either, { foo: 1 })).toBe('foo is not one of its fields: radius, axis')
    expect(checkValue(either, 'yes')).toBe('must be true or false')
    const flagOrList: FieldSchema = { anyOf: [{ type: 'boolean' }, shapes] }
    expect(checkValue(flagOrList, [{}, {}, {}])).toBe('must hold at most 2 items')
  })

  // Read off the prototype, a name every object has found a function there, which took any value.
  it('refuses a name every object has, which no record of fields names', () => {
    expect(checkValue(shape, { constructor: 1 })).toBe(
      'constructor is not one of its fields: radius, axis',
    )
    expect(checkValue(shape, { toString: 1 })).toBe(
      'toString is not one of its fields: radius, axis',
    )
  })
})

// Read off the prototype, a name every object has found a function in the first family, or in the
// world's options: an engine setting of that name was taken, whatever its value, and written.
describe('an engine setting by its name', () => {
  it('is none for a name every object has', () => {
    const schema: Pick<EngineSchema, 'families' | 'world'> = {
      families: [{ name: 'bloom', member: 'bloom', group: null, fields: { bloomCross: {} } }],
      world: { exposure: { type: 'number' } },
    }
    expect(familyOf(schema, 'bloomCross')?.member).toBe('bloom')
    expect(settingField(schema, 'exposure')).toEqual({ type: 'number' })
    for (const name of ['constructor', 'toString']) {
      expect(familyOf(schema, name)).toBeUndefined()
      expect(settingField(schema, name)).toBeUndefined()
    }
  })
})

// A key typed at an open end, or dragged past one, was refused and snapped back.
describe('the nearest number a field takes', () => {
  it('is within its ends, an open one a step inside, every value it gives taken', () => {
    const width: FieldSchema = { type: 'number', exclusiveMinimum: 0 }
    const soft: FieldSchema = { type: 'number', minimum: 0, exclusiveMaximum: 180 }
    expect(takenNumber(width, 0)).toBe(0.0001)
    expect(takenNumber(width, 2.5)).toBe(2.5)
    expect(takenNumber(soft, 200)).toBe(179.9999)
    expect(takenNumber(soft, -1)).toBe(0)
    for (const [schema, value] of [
      [width, -3],
      [soft, 180],
    ] satisfies [FieldSchema, number][])
      expect(valueRefusal(schema, takenNumber(schema, value))).toBeNull()
  })

  it('is whole for an integer, an open end a whole one inside', () => {
    const count: FieldSchema = { type: 'integer', exclusiveMinimum: 0, exclusiveMaximum: 10.5 }
    expect(takenNumber(count, 0)).toBe(1)
    expect(takenNumber(count, 3.4)).toBe(3)
    expect(takenNumber(count, 12)).toBe(10)
    expect(takenNumber({ type: 'integer', minimum: 0.5, maximum: 255 }, 0)).toBe(1)
  })
})

describe('the schema a check cannot wait for', () => {
  it('is refused while on its way, then with why it could not be read', async () => {
    vi.resetModules()
    const fresh = await import('./engineSchema')
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    expect(() => fresh.requireEngineSchema()).toThrow('still loading')
    await vi.waitFor(() =>
      expect(() => fresh.requireEngineSchema()).toThrow(
        'could not be read: The engine schema is missing',
      ),
    )
  })
})

describe('the refusal of a value, in the reader’s words', () => {
  const swap = (text: string, bound: unknown) => text.replace('{{bound}}', String(bound))
  const cases: [string, FieldSchema, unknown][] = [
    ['choice', { enum: ['a', 'b'] }, 'c'],
    ['boolean', { type: 'boolean' }, 1],
    ['number', { type: 'number' }, 'x'],
    ['whole', { type: 'integer' }, 1.5],
    ['min', { type: 'number', minimum: 2 }, 1],
    ['above', { type: 'number', exclusiveMinimum: 2 }, 2],
    ['max', { type: 'number', maximum: 2 }, 3],
    ['below', { type: 'number', exclusiveMaximum: 2 }, 2],
    ['text', { type: 'string' }, 4],
  ]

  it.each(cases)('says %s as the English key does', (code, schema, value) => {
    const refusal = valueRefusal(schema, value)
    expect(refusal?.code).toBe(code)
    const words = en.settings.refusal[code as keyof typeof en.settings.refusal]
    expect(swap(words, refusal?.bound)).toBe(refusal?.text)
  })
})
