import { describe, expect, it } from 'vitest'
import { createActor } from '@/model/factory'
import { newInstance, newMaterial } from '@/model/materialAsset'
import { materialText } from '@/model/materialMtlx'
import { pawnFileOf, pawnText } from '@/model/pawn'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { mapCheckFacts } from './mapCheckFacts'

const ROCK = 'Materials/Rock.mtlx'

describe('what Map Check reads off the disk', () => {
  it('lists every file, and what each worn material cites as the rewriter reads it', async () => {
    const rock = newMaterial({
      color: '#808080',
      roughness: 0.5,
      metalness: 0,
      map: 'Images/rock.png',
    })
    const fs = memoryFileSystem({
      [ROCK]: materialText(rock, ROCK),
      'Materials/Red.mtlx': materialText(newInstance('Materials/Gone.mtlx'), 'Materials/Red.mtlx'),
      'Images/other.png': 'png',
    })

    const facts = await mapCheckFacts(
      fs,
      [ROCK, 'Materials/Red.mtlx', 'Materials/Away.mtlx'],
      undefined,
    )

    expect([...facts.files].sort()).toEqual(['Images/other.png', 'Materials/Red.mtlx', ROCK])
    expect(facts.materials.get(ROCK)).toEqual(['Images/rock.png'])
    expect(facts.materials.get('Materials/Red.mtlx')).toEqual(['Materials/Gone.mtlx'])
    // Not in the project: Map Check says the material itself is missing, never what it cites.
    expect(facts.materials.has('Materials/Away.mtlx')).toBe(false)
  })

  it('reads the capsule of the pawn the scene spawns, the engine’s where it sets none', async () => {
    const root = createActor('group', { name: 'Hero' })
    const capsule = {
      ...createActor('bodyCapsule'),
      parentId: root.id,
      character: { capsuleRadius: 0.5 },
    }
    const fs = memoryFileSystem({
      'Pawns/Hero.pawn.json': pawnText(pawnFileOf('Hero', [root, capsule])),
    })
    const facts = await mapCheckFacts(fs, [], 'Pawns/Hero.pawn.json')
    expect(facts.capsule).toEqual({ height: 1.76, radius: 0.5 })
    expect((await mapCheckFacts(fs, [], undefined)).capsule).toBeUndefined()
  })
})
