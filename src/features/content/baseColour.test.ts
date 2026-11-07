import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, ActorOf, Level } from '@/model/level'
import { baseColourTargets } from './baseColour'

const levelOf = (...actors: Actor[]): Level => ({ ...emptyLevel('Main'), actors })

const mesh = createActor('mesh')
const other = createActor('mesh', { shape: 'sphere' })
const light = createActor('light')
/** A mesh, narrowed: `createActor` answers any kind. */
function meshActor(): ActorOf<'mesh'> {
  const made = createActor('mesh')
  if (made.kind !== 'mesh') throw new Error('createActor made no mesh')
  return made
}
const worn: ActorOf<'mesh'> = { ...meshActor(), materialFile: 'Materials/Rust.mtlx' }

describe('which meshes a picture colours', () => {
  it('is every selected mesh that wears its own material', () => {
    const level = levelOf(mesh, other, light, worn)
    expect(baseColourTargets(level, [mesh.id, other.id])).toEqual({ ids: [mesh.id, other.id] })
    // What cannot take it is left out of a selection that has something else.
    expect(baseColourTargets(level, [mesh.id, light.id, worn.id])).toEqual({ ids: [mesh.id] })
  })

  it('says why, when nothing selected can take it', () => {
    const level = levelOf(mesh, light, worn)
    expect(baseColourTargets(level, [])).toEqual({ refused: 'nothing' })
    expect(baseColourTargets(null, [])).toEqual({ refused: 'nothing' })
    expect(baseColourTargets(level, [light.id])).toEqual({ refused: 'notMesh' })
    // Its own material is not what is seen: the file is the document to open.
    expect(baseColourTargets(level, [worn.id])).toEqual({ refused: 'fileMaterial' })
  })
})
