import { describe, expect, it } from 'vitest'
import { newInstance, newMaterial } from '@/model/materialAsset'
import { materialText } from '@/model/materialMtlx'
import { watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { assetBytes, dependenciesOf, projectAssetsNow, referenceIndex } from './references'

const PIXELS = new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2])
const HERO = 'Models/Hero/native/full/manifest.json'
const ROCK = newMaterial({
  kind: 'standard',
  color: '#ffffff',
  roughness: 0.5,
  metalness: 0,
  map: 'Images/rock.png',
})
const RED = { ...newInstance('Materials/Rock.mtlx'), overrides: {} }

const SCENE = {
  actors: [
    { id: 'hero', source: HERO },
    { id: 'wall', materialFile: 'Materials/Red.mtlx', material: { map: 'Images/brick.png' } },
    { id: 'gone', material: { map: 'Images/missing.png' } },
  ],
}

/** A project of today's layout: a compiled model, pictures, a material chain, a script. */
function project() {
  return memoryFileSystem({
    '.project.json': JSON.stringify({ name: 'P', startLevel: 'Scenes/Main.scene.json' }),
    'Scenes/Main.scene.json': JSON.stringify(SCENE),
    [HERO]: '{"source":"Models/Hero/hero.glb"}',
    'Models/Hero/hero.glb': PIXELS,
    'Models/Hero/.compile.json': JSON.stringify({ source: 'Models/Hero/hero.glb' }),
    'Images/brick.png': PIXELS,
    'Images/rock.png': PIXELS,
    'Materials/Rock.mtlx': materialText(ROCK, 'Materials/Rock.mtlx'),
    'Materials/Red.mtlx': materialText(RED, 'Materials/Red.mtlx'),
    'Scripts/Pause.ts': "export function open(game) { game.ui.open('GUI/Pause.ui.json') }",
    'GUI/Pause.ui.json': JSON.stringify({ elements: [{ image: 'Images/brick.png' }] }),
    '.trash/Scenes/Old.scene.json': JSON.stringify({ actors: [{ source: HERO }] }),
  })
}

describe('what a level hangs', () => {
  const SKY_FILE = JSON.stringify({
    asset: { version: '2.0' },
    nodes: [{ name: 'Horizon', extras: { aidesktopstudio: { source: '../Images/dusk.png' } } }],
  })
  const skyProject = (skybox: string) =>
    memoryFileSystem({
      'Scenes/Main.scene.json': JSON.stringify({ settings: { skybox }, actors: [] }),
      'Skyboxes/Dusk.gltf': SKY_FILE,
      'Images/dusk.png': PIXELS,
      'Video/dusk.mp4': PIXELS,
    })

  it('marks a sky a level names as used, and the picture that sky names through it', async () => {
    const { index } = await referenceIndex(skyProject('Skyboxes/Dusk.gltf'))
    expect(index.usedBy.get('Skyboxes/Dusk.gltf')).toEqual(['Scenes/Main.scene.json'])
    expect(index.usedBy.get('Images/dusk.png')).toEqual(['Skyboxes/Dusk.gltf'])
  })

  it('marks a picture or a video hung on its own as used', async () => {
    for (const hung of ['Images/dusk.png', 'Video/dusk.mp4']) {
      const { index } = await referenceIndex(skyProject(hung))
      expect(index.usedBy.get(hung), hung).toContain('Scenes/Main.scene.json')
    }
  })
})

describe('who cites what in a project', () => {
  it('reads every document the move rewriter reads, each cited file once', async () => {
    const { index } = await referenceIndex(project())

    expect(index.uses.get('Scenes/Main.scene.json')).toEqual([
      'Models/Hero',
      'Materials/Red.mtlx',
      'Images/brick.png',
    ])
    expect(index.uses.get('.project.json')).toEqual(['Scenes/Main.scene.json'])
    expect(index.uses.get('Scripts/Pause.ts')).toEqual(['GUI/Pause.ui.json'])
    expect(index.uses.get('Materials/Red.mtlx')).toEqual(['Materials/Rock.mtlx'])
    expect(index.uses.get('Materials/Rock.mtlx')).toEqual(['Images/rock.png'])
  })

  /** One asset, as the Content Browser draws it: its cache and settings answer for its folder. */
  it('takes a compiled model for its folder, and never for a user of itself', async () => {
    const { index } = await referenceIndex(project())

    expect(index.usedBy.get('Models/Hero')).toEqual(['Scenes/Main.scene.json'])
    expect(index.uses.get('Models/Hero')).toBeUndefined()
  })

  it('leaves the trash and the files that are not there out', async () => {
    const { index } = await referenceIndex(project())

    expect(index.usedBy.get('Images/missing.png')).toBeUndefined()
    expect([...index.uses.keys()].some(path => path.startsWith('.trash'))).toBe(false)
  })

  it('answers who uses a file, sorted', async () => {
    const { index } = await referenceIndex(project())

    expect(index.usedBy.get('Images/brick.png')).toEqual([
      'GUI/Pause.ui.json',
      'Scenes/Main.scene.json',
    ])
  })

  /** The open scene's unsaved edits are what it cites now, not its file. */
  it('reads a held document instead of its file', async () => {
    const held = new Map([['Scenes/Main.scene.json', { actors: [{ map: 'Images/rock.png' }] }]])

    const { index } = await referenceIndex(project(), held)

    expect(index.uses.get('Scenes/Main.scene.json')).toEqual(['Images/rock.png'])
    expect(index.usedBy.get('Models/Hero')).toBeUndefined()
  })

  it('follows what a file uses through what that uses', async () => {
    const { index } = await referenceIndex(project())

    expect(dependenciesOf(index, 'Materials/Red.mtlx')).toEqual([
      'Materials/Rock.mtlx',
      'Images/rock.png',
    ])
  })

  /** File Info asks again at every edit of the open scene, which changes no file. */
  it('reads the documents once until a file changes, the held scene at every ask', async () => {
    const raw = project()
    let reads = 0
    const fs = watchedFileSystem({
      ...raw,
      read: path => {
        reads++
        return raw.read(path)
      },
    })
    await referenceIndex(fs)
    const once = reads
    const held = new Map([['Scenes/Main.scene.json', { actors: [{ map: 'Images/rock.png' }] }]])
    const { index } = await referenceIndex(fs, held)
    expect(reads).toBe(once)
    expect(index.uses.get('Scenes/Main.scene.json')).toEqual(['Images/rock.png'])

    await fs.write('GUI/Pause.ui.json', JSON.stringify({ elements: [] }))
    expect((await referenceIndex(fs)).index.uses.get('GUI/Pause.ui.json')).toBeUndefined()
    expect(reads).toBeGreaterThan(once)
  })
})

describe('what an asset weighs', () => {
  // A field names a model by its manifest, the Content Browser by its folder: one weight for both.
  it('weighs a model by its whole folder, named by its folder or its manifest', async () => {
    const assets = await projectAssetsNow(project())
    const folder = assetBytes(assets, 'Models/Hero')

    expect(folder).toBeGreaterThan(PIXELS.length)
    expect(assetBytes(assets, HERO)).toBe(folder)
    expect(assetBytes(assets, 'Images/brick.png')).toBe(PIXELS.length)
    expect(assetBytes(assets, 'Images/missing.png')).toBe(0)
  })

  // Any file may be called manifest.json: only one in a compiled cache makes its folder a model.
  it('weighs a manifest outside a compiled cache as the file it is', async () => {
    const fs = project()
    await fs.write('Data/manifest.json', '{}')
    // A `native` folder is no cache unless it is a model folder's, holding the manifest's.
    await fs.write('native/full/manifest.json', '{}')
    await fs.write('Props/native/manifest.json', '{}')
    await fs.write('Rocks/native/a/b/manifest.json', '{}')
    const assets = await projectAssetsNow(fs)

    expect(assets.models).toEqual(['Models/Hero'])
    expect(assetBytes(assets, 'Data/manifest.json')).toBe(2)
    expect(assetBytes(assets, 'Props/native/manifest.json')).toBe(2)
  })
})
