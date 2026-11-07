import { describe, expect, it } from 'vitest'
import { newInstance, newMaterial } from '@/model/materialAsset'
import { materialText } from '@/model/materialMtlx'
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

    const facts = await mapCheckFacts(fs, [ROCK, 'Materials/Red.mtlx', 'Materials/Away.mtlx'])

    expect([...facts.files].sort()).toEqual(['Images/other.png', 'Materials/Red.mtlx', ROCK])
    expect(facts.materials.get(ROCK)).toEqual(['Images/rock.png'])
    expect(facts.materials.get('Materials/Red.mtlx')).toEqual(['Materials/Gone.mtlx'])
    // Not in the project: Map Check says the material itself is missing, never what it cites.
    expect(facts.materials.has('Materials/Away.mtlx')).toBe(false)
  })
})
