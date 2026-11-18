import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { RENAMED } from '#engine/packages/sdk-core/src/contracts/renamedNames.ts'
import { AnimationGraphFile } from '@shared/domain/animationGraph'
import { AvatarFile } from './avatar'
import { FoliageType } from './foliage'
import { HlodLayerFile } from './hlodLayer'
import { Level } from './level'
import { MaterialAsset } from './materialAsset'
import { ParticleSystem } from './particleSystem'
import { PhysicsAsset } from './physicsAsset'
import { Project } from './project'
import { Sequence } from './sequence'

/** Every key an object of `schema` names, at any depth, both sides of a step that reads it. */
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
    case 'record':
      walk(def.valueType)
      break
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

/** The files of a project the editor's schemas read. */
const DOCUMENTS: Readonly<Record<string, z.core.$ZodType>> = {
  Level,
  Project,
  AvatarFile,
  Sequence,
  ParticleSystem,
  MaterialAsset,
  PhysicsAsset,
  HlodLayerFile,
  FoliageType,
  AnimationGraphFile,
}

/** The names the engine gave up for a field, a family or a module. */
const GIVEN_UP = new Set([
  ...Object.keys(RENAMED.key),
  ...Object.keys(RENAMED.family),
  ...Object.keys(RENAMED.module),
])

describe('the keys of a project’s files', () => {
  // A file is read under the engine's names at every depth (`withCurrentNames`): a key of the
  // editor's spelled as a name the engine gave up would be renamed away from its own schema.
  it('are none of the names the engine gave up', () => {
    const clashes = Object.entries(DOCUMENTS).flatMap(([document, schema]) =>
      [...keysOf(schema)].filter(key => GIVEN_UP.has(key)).map(key => `${document}.${key}`),
    )
    expect(clashes).toEqual([])
  })

  // The guard above holds only while the walk reaches every depth.
  it('are read at every depth, behind a step that reads the file first too', () => {
    const level = keysOf(Level)
    for (const key of ['settings', 'engine', 'values', 'actors', 'transform', 'character'])
      expect(level).toContain(key)
    expect(keysOf(AvatarFile)).toContain('format')
    expect(keysOf(Project)).toContain('modules')
  })
})
