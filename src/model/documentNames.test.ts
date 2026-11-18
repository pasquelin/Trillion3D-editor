import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { RENAMED } from '#engine/packages/sdk-core/src/contracts/renamedNames.ts'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { emptyDataTable } from './dataTable'
import { documentSchemaOf, namedDocument, readDocument } from './documentNames'
import { createActor, emptyLevel } from './factory'
import { parseLevel, type Level } from './level'
import { upgradedScene } from './levelUpgrade'
import { MaterialAsset } from './materialAsset'
import { DOCUMENT_EXTENSIONS, LEGACY_PROJECT_FILE, PROJECT_FILE } from './project'
import { sequenceOf } from './sequenceFile'
import { emptySequence } from './sequence'
import { SkyboxContentSchema } from './skybox'

/** Every key an object of `schema` names, at any depth, both sides of a step that reads it, and
 *  the words of the lists a record is keyed by. */
function keysOf(
  schema: z.core.$ZodType,
  keys = new Set<string>(),
  seen = new Set<z.core.$ZodType>(),
): Set<string> {
  if (seen.has(schema)) return keys
  seen.add(schema)
  const walk = (inner: z.core.$ZodType | null | undefined) => {
    if (inner) keysOf(inner, keys, seen)
  }
  // `as`: the editor's schemas are made of zod's own types, which `$ZodTypes` lists by kind.
  const def = (schema as z.core.$ZodTypes)._zod.def
  switch (def.type) {
    case 'object':
      for (const [key, field] of Object.entries(def.shape)) {
        keys.add(key)
        walk(field)
      }
      walk(def.catchall)
      break
    case 'array':
      walk(def.element)
      break
    case 'union':
      for (const option of def.options) walk(option)
      break
    case 'intersection':
      walk(def.left)
      walk(def.right)
      break
    case 'tuple':
      for (const item of def.items) walk(item)
      walk(def.rest)
      break
    case 'record': {
      // `as`: a record's keys are a schema of zod's own too.
      const key = (def.keyType as z.core.$ZodTypes)._zod.def
      if (key.type === 'enum') for (const word of Object.values(key.entries)) keys.add(`${word}`)
      walk(def.valueType)
      break
    }
    case 'pipe':
      walk(def.in)
      walk(def.out)
      break
    case 'lazy':
      walk(def.getter())
      break
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'nonoptional':
    case 'readonly':
    case 'catch':
    case 'success':
    case 'promise':
      walk(def.innerType)
      break
  }
  return keys
}

/** The files of a project the editor's schemas read: every document by the schema its read names
 *  it by (`documentSchemaOf`), the manifest, a material's state and a sky's content. */
const DOCUMENTS: Readonly<Record<string, z.core.$ZodType>> = {
  ...Object.fromEntries(
    [...DOCUMENT_EXTENSIONS, PROJECT_FILE].flatMap((at): [string, z.core.$ZodType][] => {
      const schema = documentSchemaOf(at)
      return schema ? [[at, schema]] : []
    }),
  ),
  MaterialAsset,
  SkyboxContentSchema,
}

/** The names the engine gave up for a field, a family or a module. */
const GIVEN_UP = new Set([
  ...Object.keys(RENAMED.key),
  ...Object.keys(RENAMED.family),
  ...Object.keys(RENAMED.module),
])

describe('the keys of a project’s files', () => {
  it('each name a schema its read names it by', () => {
    for (const extension of DOCUMENT_EXTENSIONS)
      expect(documentSchemaOf(`Folder/File${extension}`), extension).toBeDefined()
    expect(documentSchemaOf(PROJECT_FILE)).toBeDefined()
    // An exported game's manifest, which keeps the name it had before.
    expect(documentSchemaOf(LEGACY_PROJECT_FILE)).toBeDefined()
    expect(documentSchemaOf('Data/project.json')).toBeUndefined()
    expect(documentSchemaOf('Data/loot.json')).toBeUndefined()
  })

  // The editor's own keys follow the engine's names: one spelled as a name the engine gave up
  // would hold a field under its old name, which a file read by its schema keeps as it is.
  it('are none of the names the engine gave up', () => {
    const clashes = Object.entries(DOCUMENTS).flatMap(([document, schema]) =>
      [...keysOf(schema)].filter(key => GIVEN_UP.has(key)).map(key => `${document}.${key}`),
    )
    expect(clashes).toEqual([])
  })

  // The guard above holds only while the walk reaches every depth.
  it('are read at every depth, behind a step that reads the file first too', () => {
    const level = DOCUMENTS['.scene.json']
    if (!level) throw new Error('no scene schema')
    for (const key of ['settings', 'engine', 'values', 'actors', 'transform', 'character'])
      expect(keysOf(level)).toContain(key)
    expect(keysOf(DOCUMENTS['.avatar.json'] ?? level)).toContain('format')
    expect(keysOf(DOCUMENTS[PROJECT_FILE] ?? level)).toContain('modules')
    expect(keysOf(DOCUMENTS['.table.json'] ?? level)).toContain('columns')
    expect(keysOf(DOCUMENTS['.input.json'] ?? level)).toContain('actions')
    expect(keysOf(DOCUMENTS['.ui.json'] ?? level)).toContain('bindings')
    expect(keysOf(SkyboxContentSchema)).toContain('environment')
  })
})

/** A file at `path` holding `value`, read back as the editor reads a document. */
async function read(path: string, value: unknown): Promise<unknown> {
  return readDocument(memoryFileSystem({ [path]: JSON.stringify(value) }), path)
}

function sceneOf(value: unknown): Level {
  const parsed = parseLevel(value)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.level
}

describe('a document saved before the engine’s names', () => {
  const SCENE = 'Scenes/Main.scene.json'
  const script = {
    id: 'loot',
    type: 'script',
    enabled: true,
    props: {
      source: 'Scripts/Loot.ts',
      pawn: 'Hero',
      kind: 'pawn',
      profile: 'Pawn',
      objectType: 'pawn',
      domain: 'lightFunction',
      targetFps: 30,
    },
  }
  const crate = { ...createActor('mesh'), id: 'crate', components: [script] }
  const arm = { ...createActor('armCamera'), id: 'arm', kind: 'springArm' }
  const level = emptyLevel('Main')
  const saved = {
    ...level,
    settings: { ...level.settings, engine: { values: { bloomScreenPercentage: 50 } } },
    actors: [crate, arm],
  }

  // Read once at every depth, the words of a script's props were renamed too: `pawn` came out
  // `avatar`, `Pawn` `Avatar`, `targetFps` the motion blur's frame rate, at every read.
  it('keeps what its user wrote, its engine’s fields and words renamed', async () => {
    const scene = sceneOf(await read(SCENE, saved))
    expect(scene.settings.engine?.values).toEqual({ bloomResolutionShare: 50 })
    expect(scene.actors.map(actor => actor.kind)).toEqual(['mesh', 'armCamera'])
    expect(scene.actors[0]?.components[0]?.props).toEqual(script.props)
  })

  it('keeps a data table’s columns and rows as their user named them', async () => {
    const table = emptyDataTable(
      [{ name: 'pawn', type: 'text', default: 'springArm' }],
      [{ name: 'Hero', values: { pawn: 'pawn' } }],
    )
    expect(await read('Data/Loot.table.json', table)).toEqual(table)
  })

  // The track names its field as a value, which no key of the table renamed.
  it('reads a field track on the field’s new name', async () => {
    const sequence = emptySequence('custom', null)
    const track = {
      id: 't',
      property: 'field',
      target: 'object',
      field: 'renderCustomDepth',
      type: 'bool',
      channels: [{ keys: [] }],
    }
    const binding = { id: 'b', actorId: 'crate', name: 'Crate', tracks: [track] }
    const raw = await read('Sequences/Intro.seq.json', { ...sequence, bindings: [binding] })
    expect(sequenceOf(raw).bindings[0]?.tracks[0]).toMatchObject({ field: 'renderMarkedDepth' })
  })

  // A scene was walked by its read, by its upgrade, then by its schema's upgrade: three times.
  // A field of no schema is read by a walk alone, which reads every field: its reads count them.
  it('is walked once, by its read, whatever reads it after', () => {
    let walks = 0
    const counted = { ...crate }
    Object.defineProperty(counted, 'walked', {
      enumerable: true,
      get: () => {
        walks += 1
        return true
      },
    })
    const raw = namedDocument(SCENE, { ...saved, actors: [counted, arm] })
    sceneOf(upgradedScene(raw).level)
    expect(walks).toBe(1)
  })
})
