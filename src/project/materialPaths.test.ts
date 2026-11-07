import { describe, expect, it } from 'vitest'
import { newInstance, newMaterial } from '@/model/materialAsset'
import { materialText, readMaterialText } from '@/model/materialMtlx'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readText } from '@/vfs/types'
import { moveFiles } from './fileOps'
import { documentKind } from './storedPaths'

const PIXELS = new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2])

const ROCK = newMaterial({
  kind: 'standard',
  color: '#ffffff',
  roughness: 0.5,
  metalness: 0,
  map: 'Images/rock.png',
})
const RED = { ...newInstance('Materials/Rock.mtlx'), overrides: { map: 'Images/rock.png' } }

/** A project whose material names a picture, and whose instance names both. */
function project() {
  return memoryFileSystem({
    'Images/rock.png': PIXELS,
    'Materials/Rock.mtlx': materialText(ROCK, 'Materials/Rock.mtlx'),
    'Materials/Red.mtlx': materialText(RED, 'Materials/Red.mtlx'),
    'Scenes/Main.scene.json': JSON.stringify({ actors: [{ materialFile: 'Materials/Red.mtlx' }] }),
  })
}

const held = async (fs: ReturnType<typeof memoryFileSystem>, path: string) =>
  readMaterialText(await readText(fs, path), path)

describe('a material file when files move', () => {
  it('is one of the documents whose stored paths a move rewrites', () => {
    expect(documentKind('Materials/Rock.mtlx')).toBe('material')
    expect(documentKind('Models/Rock/native/full/rock.mtlx')).toBeNull()
  })

  it('follows a picture it names, in its state and in the standard part', async () => {
    const fs = project()

    const outcome = await moveFiles(fs, [{ from: 'Images/rock.png', to: 'Textures/rock.png' }])

    expect(outcome.rewritten).toContain('Materials/Rock.mtlx')
    const rock = await held(fs, 'Materials/Rock.mtlx')
    expect(rock.asset).toMatchObject({ surface: { map: 'Textures/rock.png' } })
    expect(await readText(fs, 'Materials/Rock.mtlx')).toContain('value="../Textures/rock.png"')
    expect((await held(fs, 'Materials/Red.mtlx')).asset).toMatchObject({
      overrides: { map: 'Textures/rock.png' },
    })
  })

  it('follows its parent, and writes its links again from where it now stands', async () => {
    const fs = project()

    await moveFiles(fs, [{ from: 'Materials', to: 'Content/Looks' }])

    expect((await held(fs, 'Content/Looks/Red.mtlx')).asset).toMatchObject({
      parent: 'Content/Looks/Rock.mtlx',
    })
    expect(await readText(fs, 'Content/Looks/Rock.mtlx')).toContain('value="../../Images/rock.png"')
    expect(await readText(fs, 'Scenes/Main.scene.json')).toContain('Content/Looks/Red.mtlx')
  })

  it('leaves a MaterialX file from elsewhere as it was', async () => {
    const foreign = materialText(ROCK, 'Materials/Rock.mtlx').replace(
      ' aidesktopstudiostate="',
      ' data-x="',
    )
    const fs = memoryFileSystem({ 'Images/rock.png': PIXELS, 'Materials/Foreign.mtlx': foreign })

    await moveFiles(fs, [{ from: 'Images/rock.png', to: 'Textures/rock.png' }])

    expect(await readText(fs, 'Materials/Foreign.mtlx')).toBe(foreign)
  })
})
