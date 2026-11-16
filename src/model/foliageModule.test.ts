import { describe, expect, it } from 'vitest'
import {
  foliageBlockingVolume,
  foliageType,
  foliageVolume,
  grassType,
  grassVariety,
} from '@/features/foliage/foliageDefaults'
import { emptyLevel } from './factory'
import { foliageBuilt } from './foliageModule'
import { landscapeBuilt } from './landscapeModule'
import type { Level } from './level'
import { mapCheck } from './mapCheck'

const PINE = 'Models/Pine/native/full/manifest.json'
const BLADES = 'Models/Blades/native/full/manifest.json'

/** A scene with a type of pine, a volume growing it, a glade keeping it out, and a meadow. */
const level: Level = {
  ...emptyLevel('Main'),
  foliage: {
    types: [foliageType({ id: 'pine', mesh: PINE })],
    volumes: [foliageVolume({ id: 'wood', tag: 1, types: ['pine'] })],
    blockingVolumes: [foliageBlockingVolume({ id: 'glade' })],
    grass: [grassType({ id: 'g', varieties: [grassVariety({ mesh: BLADES })] })],
  },
}

describe('the placed foliage a world builds', () => {
  it('is the scene itself while the project leaves the foliage on', () => {
    expect(foliageBuilt(level, undefined)).toBe(level)
    expect(foliageBuilt(level, { terrain: false })).toBe(level)
  })

  // Played and drawn as a scene that never had any; the scene keeps it for the module's return.
  it('is none while the project switches the foliage off, the grass and the rest kept', () => {
    const built = foliageBuilt(level, { foliage: false })

    expect(built.foliage?.types).toEqual([])
    expect(built.foliage?.volumes).toEqual([])
    expect(built.foliage?.blockingVolumes).toEqual([])
    expect(built.foliage?.grass).toBe(level.foliage?.grass)
    expect(built.actors).toBe(level.actors)
    expect(level.foliage?.types).toHaveLength(1)
    expect(level.foliage?.volumes).toHaveLength(1)
  })

  // The foliage view draws a foliage again only when it is another: none made anew at each edit.
  it('keeps one foliage without its placed part for each foliage, however often it is asked', () => {
    const once = foliageBuilt(level, { foliage: false }).foliage
    const again = foliageBuilt({ ...level, actors: [] }, { foliage: false }).foliage

    expect(again).toBe(once)
  })

  it('builds the grass alone with the terrain, and nothing of the foliage once both are off', () => {
    const both = { foliage: false, terrain: false }

    expect(foliageBuilt(landscapeBuilt(level, both), both).foliage).toEqual({
      types: [],
      volumes: [],
      blockingVolumes: [],
      grass: undefined,
    })
  })
})

describe('Map Check, while the project switches the foliage off', () => {
  // Built nowhere: a type's model gone is read by none, and its fix is in no panel shown.
  it('says nothing of a placed type’s model, and still of the grass’s', () => {
    const paths = (modules?: Record<string, boolean>) =>
      mapCheck(level, { files: new Set(), materials: new Map() }, undefined, modules).flatMap(
        issue => (issue.kind === 'sceneFile' ? [issue.path] : []),
      )

    expect(paths(undefined)).toEqual([PINE, BLADES])
    expect(paths({ foliage: false })).toEqual([BLADES])
  })
})
