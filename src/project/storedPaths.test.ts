import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { SECOND } from '@shared/domain/time'
import { followSkyboxFolder } from '@/model/project'
import { emptySequence } from '@/model/sequence'
import { putAudio } from '@/model/sequenceEdits'
import { PROFILES_FILE } from '@/runtime/animation/retargetProfile'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { referenceIndex } from './references'
import { followStoredPaths } from './storedPaths'

const SEQUENCE = 'Sequences/Intro.seq.json'

/** A Level Sequence playing one sound, which it names by its project path. */
const intro = putAudio(emptySequence('custom', 'Main'), {
  id: 'wind',
  path: 'Audio/Wind.wav',
  start: 0,
  duration: SECOND,
  offset: 0,
  volume: 1,
})

describe('the paths a document stores, after a move', () => {
  it('follows a sound a Level Sequence plays', async () => {
    const fs = memoryFileSystem({
      [SEQUENCE]: JSON.stringify(intro),
      'Audio/Breeze.wav': new Uint8Array([1]),
    })

    const rewritten = await followStoredPaths(fs, [
      { from: 'Audio/Wind.wav', to: 'Audio/Breeze.wav' },
    ])

    expect(rewritten).toEqual([SEQUENCE])
    expect(await readJson(fs, SEQUENCE)).toMatchObject({ audio: [{ path: 'Audio/Breeze.wav' }] })
  })

  it('follows the model a skeleton profile was read from', async () => {
    const fs = memoryFileSystem({
      [PROFILES_FILE]: JSON.stringify({ rig: { signature: 'rig', provider: 'Motions/Walk.glb' } }),
      'Motions/Run.glb': new Uint8Array([1]),
    })

    await followStoredPaths(fs, [{ from: 'Motions/Walk.glb', to: 'Motions/Run.glb' }])

    expect(await readJson(fs, PROFILES_FILE)).toMatchObject({
      rig: { provider: 'Motions/Run.glb' },
    })
  })

  // A `.js` script is one the game runs, as `script.write`, Play and the export take it.
  it('follows an interface a .js script opens, and leaves a declaration file as it is', async () => {
    const opens = "game.ui.open('GUI/Pause.ui.json')"
    const fs = memoryFileSystem({
      'Scripts/Menu.js': opens,
      'Scripts/game.d.ts': opens,
      'GUI/Paused.ui.json': '{}',
    })

    const rewritten = await followStoredPaths(fs, [
      { from: 'GUI/Pause.ui.json', to: 'GUI/Paused.ui.json' },
    ])

    expect(rewritten).toEqual(['Scripts/Menu.js'])
  })

  // Read as an avatar wherever a scene names it, it was no document to the move: its model's path
  // stayed where the model had gone.
  it('follows the model an avatar file of its earlier name carries', async () => {
    const avatar = 'Pawns/Hero.pawn.json'
    const fs = memoryFileSystem({
      [avatar]: JSON.stringify({
        actors: [{ kind: 'model', source: 'Models/Hero/manifest.json' }],
      }),
      // Where the model landed: a move follows what it moved.
      'Models/Robot/manifest.json': '{}',
    })

    const rewritten = await followStoredPaths(fs, [
      { from: 'Models/Hero/manifest.json', to: 'Models/Robot/manifest.json' },
    ])

    expect(rewritten).toEqual([avatar])
    expect(await readJson(fs, avatar)).toMatchObject({
      actors: [{ source: 'Models/Robot/manifest.json' }],
    })
  })
})

describe('the references', () => {
  it('say which Level Sequence plays a sound', async () => {
    const fs = memoryFileSystem({
      [SEQUENCE]: JSON.stringify(intro),
      'Audio/Wind.wav': new Uint8Array([1]),
    })

    const { index } = await referenceIndex(fs)

    expect(index.usedBy.get('Audio/Wind.wav')).toEqual([SEQUENCE])
  })
})

describe('what a level hangs', () => {
  const SCENE = 'Scenes/Main.scene.json'
  const scene = (skybox: string) => JSON.stringify({ settings: { skybox }, actors: [] })

  it('stays linked when the sky, its picture or its video moves', async () => {
    for (const [from, to] of [
      ['Skyboxes/Dusk.gltf', 'Skyboxes/Evening.gltf'],
      ['Images/dusk.png', 'Art/dusk.png'],
      ['Video/dusk.mp4', 'Art/dusk.mp4'],
    ]) {
      const fs = memoryFileSystem({ [SCENE]: scene(from), [to]: 'moved' })
      expect(await followStoredPaths(fs, [{ from, to }]), from).toEqual([SCENE])
      expect(await readJson(fs, SCENE), from).toMatchObject({ settings: { skybox: to } })
    }
  })

  it('stays linked when the folder holding it moves', async () => {
    const fs = memoryFileSystem({ [SCENE]: scene('Art/Sky/dusk.png'), 'Env/Sky/dusk.png': 'moved' })
    await followStoredPaths(fs, [{ from: 'Art', to: 'Env' }])
    expect(await readJson(fs, SCENE)).toMatchObject({ settings: { skybox: 'Env/Sky/dusk.png' } })
  })
})

describe('a sky', () => {
  // A move of the folder is held until the roles are read again, which no test here does.
  afterEach(() => followSkyboxFolder(DEFAULT_ROLE_PATHS.skyboxes))

  const SKY = 'Skyboxes/Dusk.gltf'
  const file = (uri: string) => ({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ name: 'Dusk', nodes: [0, 1] }],
    nodes: [
      { name: 'Horizon', rotation: [0, 0, 0, 1], extras: { aidesktopstudio: { source: uri } } },
      { name: 'Sun', rotation: [0, 0, 0, 1] },
    ],
  })
  const horizonOf = (read: unknown) => JSON.stringify(read)

  it('follows its picture, its link relative to the file', async () => {
    const fs = memoryFileSystem({
      [SKY]: JSON.stringify(file('../Images/dusk.png')),
      'Art/dusk.png': 'pixels',
    })
    const rewritten = await followStoredPaths(fs, [{ from: 'Images/dusk.png', to: 'Art/dusk.png' }])
    expect(rewritten).toEqual([SKY])
    expect(horizonOf(await readJson(fs, SKY))).toContain('"source":"../Art/dusk.png"')
  })

  it('writes its link again when the file itself moves', async () => {
    const moved = 'Skyboxes/Old/Dusk.gltf'
    const fs = memoryFileSystem({
      [moved]: JSON.stringify(file('../Images/dusk.png')),
      'Images/dusk.png': 'pixels',
    })
    const rewritten = await followStoredPaths(fs, [{ from: SKY, to: moved }])
    expect(rewritten).toEqual([moved])
    expect(horizonOf(await readJson(fs, moved))).toContain('"source":"../../Images/dusk.png"')
  })

  it('takes both along when the folder holding them moves together', async () => {
    const fs = memoryFileSystem({
      'Env/Skyboxes/Dusk.gltf': JSON.stringify(file('dusk.png')),
      'Env/Skyboxes/dusk.png': 'pixels',
    })
    expect(await followStoredPaths(fs, [{ from: 'Skyboxes', to: 'Env/Skyboxes' }])).toEqual([])
  })

  it('reads as a sky where its folder was moved, its link written again', async () => {
    const fs = memoryFileSystem({
      'Env/Skies/Dusk.gltf': JSON.stringify(file('../Images/dusk.png')),
      'Images/dusk.png': 'pixels',
    })
    await fs.mkdir('Env/Skies')
    const rewritten = await followStoredPaths(fs, [{ from: 'Skyboxes', to: 'Env/Skies' }])
    expect(rewritten).toEqual(['Env/Skies/Dusk.gltf'])
    expect(horizonOf(await readJson(fs, 'Env/Skies/Dusk.gltf'))).toContain(
      '"source":"../../Images/dusk.png"',
    )
  })

  it('keeps its link true when it is carried out of the folder, as a model it then reads as', async () => {
    const fs = memoryFileSystem({
      'Models/Dusk.gltf': JSON.stringify(file('../../Images/dusk.png')),
      'Images/dusk.png': 'pixels',
    })
    await followStoredPaths(fs, [{ from: 'Skyboxes/Old/Dusk.gltf', to: 'Models/Dusk.gltf' }])
    expect(horizonOf(await readJson(fs, 'Models/Dusk.gltf'))).toContain(
      '"source":"../Images/dusk.png"',
    )
  })

  it('is cited as using its picture', async () => {
    const fs = memoryFileSystem({
      [SKY]: JSON.stringify(file('../Images/dusk.png')),
      'Images/dusk.png': 'pixels',
    })
    const { index } = await referenceIndex(fs)
    expect(index.uses.get(SKY)).toEqual(['Images/dusk.png'])
  })
})
