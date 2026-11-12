import { describe, expect, it } from 'vitest'
import { PENDING_FILES_FILE } from '@shared/domain/project'
import { caseFoldingFileSystem, memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, readText, walkEntries, walkFiles, type FileSystem } from '@/vfs/types'
import { appendMoves } from './fileJournal'
import { copyWithCompanions, finishMoves, goingWith, moveFiles } from './fileOps'

const PIXELS = new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2])
const PAGE = new Uint8Array(512).map((_, at) => (at * 7) % 256)
/** A compiled cache's own JSON, which names a project path and must still never be rewritten. */
const CACHE_MANIFEST = '{"source":"Models/Hero/hero.glb","pages":["objects/1.bin"]}'
const HERO = 'Models/Hero/native/full/manifest.json'

const SCENE = {
  name: 'Main',
  actors: [
    { id: 'a1', model: { source: HERO } },
    { id: 'a2', material: { map: 'Images/brick.png' } },
    { id: 'a3', components: [{ type: 'script', props: { source: 'Scripts/Player.ts' } }] },
  ],
}

/** A project of today's layout: a compiled model, a texture, the documents that name them. */
function project(): FileSystem {
  return memoryFileSystem({
    '.project.json': JSON.stringify({ name: 'P', startLevel: 'Scenes/Main.scene.json' }),
    'Scenes/Main.scene.json': JSON.stringify(SCENE),
    [HERO]: CACHE_MANIFEST,
    'Models/Hero/native/full/objects/1.bin': PAGE,
    'Models/Hero/native/empty/.keep': '',
    'Images/brick.png': PIXELS,
    'GUI/HUD.ui.json': JSON.stringify({ root: { image: 'Images/brick.png', text: 'Images' } }),
    'Scripts/Player.ts': `const hero = '${HERO}'\n`,
    'Data/table.json': JSON.stringify({ picture: 'Images/brick.png' }),
  })
}

const hash = async (bytes: Uint8Array): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')

describe('a move', () => {
  it('renames a compiled model whole, and every document follows it', async () => {
    const fs = project()
    const before = await hash(PAGE)

    const outcome = await moveFiles(fs, [{ from: 'Models/Hero', to: 'Models/Robot' }])

    expect(outcome.done).toEqual([{ from: 'Models/Hero', to: 'Models/Robot' }])
    expect(outcome.failed).toEqual([])
    expect(await fs.stat('Models/Hero')).toBeNull()
    expect(await hash(await fs.read('Models/Robot/native/full/objects/1.bin'))).toBe(before)
    expect(await readText(fs, 'Models/Robot/native/full/manifest.json')).toBe(CACHE_MANIFEST)
    expect((await fs.stat('Models/Robot/native/empty'))?.kind).toBe('folder')
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"source":"Models/Robot/native/full/manifest.json"',
    )
    expect(await readText(fs, 'Scripts/Player.ts')).toContain(
      "'Models/Robot/native/full/manifest.json'",
    )
    expect([...outcome.rewritten].sort()).toEqual(['Scenes/Main.scene.json', 'Scripts/Player.ts'])
    expect(await fs.stat(PENDING_FILES_FILE)).toBeNull()
  })

  it('takes a texture somewhere else, and the material and the interface follow it', async () => {
    const fs = project()

    await moveFiles(fs, [{ from: 'Images/brick.png', to: 'Textures/Walls/brick.png' }])

    expect(await fs.read('Textures/Walls/brick.png')).toEqual(PIXELS)
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"map":"Textures/Walls/brick.png"',
    )
    expect(await readJson(fs, 'GUI/HUD.ui.json')).toEqual({
      root: { image: 'Textures/Walls/brick.png', text: 'Images' },
    })
    // A file of the game's data is the author's to word.
    expect(await readJson(fs, 'Data/table.json')).toEqual({ picture: 'Images/brick.png' })
  })

  /** A label that spells a folder's name (« Images ») is no path of it. */
  it('follows what a folder holds, never its bare name', async () => {
    const fs = project()

    await moveFiles(fs, [{ from: 'Images', to: 'Pictures' }])

    expect(await readJson(fs, 'GUI/HUD.ui.json')).toEqual({
      root: { image: 'Pictures/brick.png', text: 'Images' },
    })
  })

  it('follows the start scene in the manifest', async () => {
    const fs = project()

    const outcome = await moveFiles(fs, [{ from: 'Scenes', to: 'Levels' }])

    expect(outcome.rewritten).toContain('.project.json')
    expect(await readJson(fs, '.project.json')).toMatchObject({
      startLevel: 'Levels/Main.scene.json',
    })
  })

  /** ADS forgets a script that went to the trash; here what names a thrown file keeps its name. */
  it('leaves what names a trashed file as it was, so a restore finds it named again', async () => {
    const fs = project()
    const trashed = '.trash/2026-11-05_14-03-22/Images/brick.png'

    const thrown = await moveFiles(fs, [{ from: 'Images/brick.png', to: trashed }])
    const back = await moveFiles(fs, [{ from: trashed, to: 'Images/brick.png' }])

    expect(thrown.rewritten).toEqual([])
    expect(back.done).toEqual([{ from: trashed, to: 'Images/brick.png' }])
    expect(await fs.read('Images/brick.png')).toEqual(PIXELS)
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"map":"Images/brick.png"',
    )
  })

  it('keeps the original of a copy that does not read back, and follows nothing', async () => {
    const fs = project()
    const lying: FileSystem = {
      ...fs,
      read: async path => (path === 'Textures/brick.png' ? new Uint8Array([0]) : fs.read(path)),
    }

    const outcome = await moveFiles(lying, [{ from: 'Images/brick.png', to: 'Textures/brick.png' }])

    expect(outcome.done).toEqual([])
    expect(outcome.failed[0]?.error).toContain('does not read back')
    expect(await fs.read('Images/brick.png')).toEqual(PIXELS)
    expect(await fs.stat('Textures/brick.png')).toBeNull()
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"map":"Images/brick.png"',
    )
  })

  /** What Recompile sends: left behind, it answered « No file at » once the source had moved. */
  it("follows a model's compile settings to the source they name", async () => {
    const fs = project()
    await fs.write('Imports/hero.glb', PAGE)
    await fs.write(
      'Models/Hero/.compile.json',
      JSON.stringify({ source: 'Imports/hero.glb', options: {}, marks: {} }),
    )

    const outcome = await moveFiles(fs, [{ from: 'Imports/hero.glb', to: 'Sources/hero.glb' }])

    expect(outcome.rewritten).toContain('Models/Hero/.compile.json')
    expect(await readJson(fs, 'Models/Hero/.compile.json')).toEqual({
      source: 'Sources/hero.glb',
      options: {},
      marks: {},
    })
  })

  it('never writes over another file waiting at the destination', async () => {
    const fs = project()
    await fs.write('Textures/brick.png', 'someone else')

    const outcome = await moveFiles(fs, [{ from: 'Images/brick.png', to: 'Textures/brick.png' }])

    expect(outcome.failed[0]?.error).toContain('already exists')
    expect(await readText(fs, 'Textures/brick.png')).toBe('someone else')
    expect(await fs.read('Images/brick.png')).toEqual(PIXELS)
  })

  /** A bulk rename of a folder and a file in it: one batch, each from where it is now. */
  const NESTED = [
    { from: 'Images', to: 'Textures' },
    { from: 'Images/brick.png', to: 'Textures/old_brick.png' },
  ]

  it('carries a file moved inside a folder moved in the same batch once, to its own place', async () => {
    const fs = project()
    await fs.write('Images/stone.png', PIXELS)

    const outcome = await moveFiles(fs, NESTED)

    expect(outcome.failed).toEqual([])
    expect((await walkFiles(fs, 'Textures')).map(entry => entry.path)).toEqual([
      'Textures/old_brick.png',
      'Textures/stone.png',
    ])
    expect(await fs.stat('Images')).toBeNull()
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"map":"Textures/old_brick.png"',
    )
  })

  it('leaves a file its inner move could not take where it was, still named there', async () => {
    const fs = project()
    const lying: FileSystem = {
      ...fs,
      read: async path => (path === 'Textures/old_brick.png' ? new Uint8Array([0]) : fs.read(path)),
    }

    const outcome = await moveFiles(lying, NESTED)

    expect(outcome.failed.map(failure => failure.path)).toEqual(['Images/brick.png'])
    expect(await fs.read('Images/brick.png')).toEqual(PIXELS)
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"map":"Images/brick.png"',
    )
  })

  /**
   * On APFS or NTFS a change of case names the file itself: removing the « source » lost it, and
   * leaving it alone reported a rename that never happened.
   */
  it('renames a file by its case alone on a store that folds case, and documents follow', async () => {
    const { fs, held } = caseFoldingFileSystem({
      'Images/brick.png': PIXELS,
      'GUI/HUD.ui.json': JSON.stringify({ root: { image: 'Images/brick.png' } }),
    })

    const outcome = await moveFiles(fs, [{ from: 'Images/brick.png', to: 'Images/Brick.png' }])

    expect(outcome.failed).toEqual([])
    expect(outcome.done).toEqual([{ from: 'Images/brick.png', to: 'Images/Brick.png' }])
    expect((await walkFiles(held, 'Images')).map(entry => entry.path)).toEqual(['Images/Brick.png'])
    expect(await held.read('Images/Brick.png')).toEqual(PIXELS)
    expect(await readJson(held, 'GUI/HUD.ui.json')).toEqual({ root: { image: 'Images/Brick.png' } })
  })

  it('renames a folder by its case alone on such a store, what it holds kept', async () => {
    const { fs, held } = caseFoldingFileSystem({
      'Images/brick.png': PIXELS,
      'Images/Walls/stone.png': PIXELS.slice().reverse(),
    })

    expect((await moveFiles(fs, [{ from: 'Images', to: 'images' }])).failed).toEqual([])

    expect(await held.stat('Images')).toBeNull()
    expect((await walkEntries(held, 'images')).map(entry => entry.path)).toEqual([
      'images/brick.png',
      'images/Walls',
      'images/Walls/stone.png',
    ])
    expect(await held.read('images/Walls/stone.png')).toEqual(PIXELS.slice().reverse())
  })
  it('runs one batch at a time, each finished and the journal gone', async () => {
    const fs = project()

    await Promise.all([
      moveFiles(fs, [{ from: 'Images/brick.png', to: 'Textures/brick.png' }]),
      moveFiles(fs, [{ from: 'Models/Hero', to: 'Models/Robot' }]),
    ])

    const scene = JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))
    expect(scene).toContain('"map":"Textures/brick.png"')
    expect(scene).toContain('Models/Robot/native/full/manifest.json')
    expect(await fs.stat(PENDING_FILES_FILE)).toBeNull()
  })
})

describe('a picture and the layers kept beside it', () => {
  const layered = () =>
    memoryFileSystem({
      'Images/wall.png': PIXELS,
      'Images/wall.ora': PAGE,
      'Images/other.ora': 'x',
    })

  it('takes its layers file to the same name beside the renamed picture', async () => {
    const fs = layered()

    const outcome = await moveFiles(fs, [{ from: 'Images/wall.png', to: 'Images/brick.png' }])

    expect(outcome.done).toContainEqual({ from: 'Images/wall.ora', to: 'Images/brick.ora' })
    expect(await fs.read('Images/brick.ora')).toEqual(PAGE)
    expect(await fs.stat('Images/wall.ora')).toBeNull()
    expect(await fs.stat('Images/other.ora')).not.toBeNull()
  })

  it('moves it once when the batch names it too', async () => {
    const fs = layered()

    const outcome = await moveFiles(fs, [
      { from: 'Images/wall.png', to: 'Textures/wall.png' },
      { from: 'Images/wall.ora', to: 'Textures/wall.ora' },
    ])

    expect(outcome.done).toHaveLength(2)
    expect(await fs.read('Textures/wall.ora')).toEqual(PAGE)
  })

  // Moved without them, the picture would reopen flat: its layers lost, and nothing said.
  it('refuses the move, naming the clash, when a layers file stands where the picture lands', async () => {
    const fs = layered()
    await fs.write('Textures/wall.ora', 'theirs')

    await expect(
      moveFiles(fs, [{ from: 'Images/wall.png', to: 'Textures/wall.png' }]),
    ).rejects.toThrow('Textures/wall.ora already exists')

    expect(await readText(fs, 'Textures/wall.ora')).toBe('theirs')
    expect(await fs.read('Images/wall.png')).toEqual(PIXELS)
    expect(await fs.read('Images/wall.ora')).toEqual(PAGE)
    expect(await fs.stat('Textures/wall.png')).toBeNull()
  })

  it('refuses a trashed picture’s way back when a layers file took its place', async () => {
    const fs = layered()
    await moveFiles(fs, [{ from: 'Images/wall.png', to: '.trash/1/Images/wall.png' }])
    await fs.write('Images/wall.ora', 'theirs')

    await expect(
      moveFiles(fs, [{ from: '.trash/1/Images/wall.png', to: 'Images/wall.png' }]),
    ).rejects.toThrow('Images/wall.ora already exists')

    expect(await fs.read('.trash/1/Images/wall.png')).toEqual(PIXELS)
    expect(await fs.read('.trash/1/Images/wall.ora')).toEqual(PAGE)
  })

  it('goes with a copy, under the copy’s name, and never over a file already there', async () => {
    const fs = layered()

    await copyWithCompanions(
      fs,
      'Images/wall.png',
      'Images/wall 2.png',
      goingWith(fs, 'Images/wall.png'),
    )
    expect(await fs.read('Images/wall 2.png')).toEqual(PIXELS)
    expect(await fs.read('Images/wall 2.ora')).toEqual(PAGE)

    // Copied without it, the copy would reopen flat beside someone else's layers.
    await fs.write('Images/brick.ora', 'theirs')
    await expect(
      copyWithCompanions(
        fs,
        'Images/wall.png',
        'Images/brick.png',
        goingWith(fs, 'Images/wall.png'),
      ),
    ).rejects.toThrow('Images/brick.ora already exists: Images/wall.ora goes with its picture')
    expect(await readText(fs, 'Images/brick.ora')).toBe('theirs')
    expect(await fs.stat('Images/brick.png')).toBeNull()
  })

  // The files of a batch move side by side, not in turn: no move may land where another leaves.
  it('refuses a rename chain whose layers land where another leaves, nothing moved', async () => {
    const fs = memoryFileSystem({
      'Images/A.png': PIXELS,
      'Images/A.ora': PAGE,
      'Images/B.png': PAGE,
      'Images/B.ora': PIXELS,
    })

    await expect(
      moveFiles(fs, [
        { from: 'Images/B.png', to: 'Images/C.png' },
        { from: 'Images/A.png', to: 'Images/B.png' },
      ]),
    ).rejects.toThrow('Images/B.ora already exists: Images/A.ora goes with its picture')

    expect(await fs.read('Images/A.png')).toEqual(PIXELS)
    expect(await fs.read('Images/A.ora')).toEqual(PAGE)
    expect(await fs.read('Images/B.png')).toEqual(PAGE)
    expect(await fs.read('Images/B.ora')).toEqual(PIXELS)
    expect(await fs.stat('Images/C.png')).toBeNull()
    expect(await fs.stat(PENDING_FILES_FILE)).toBeNull()
  })

  it('refuses a batch landing two layers files on one place', async () => {
    const fs = layered()

    await expect(
      moveFiles(fs, [
        { from: 'Images/wall.png', to: 'Textures/wall.png' },
        { from: 'Images/other.ora', to: 'Textures/wall.ora' },
      ]),
    ).rejects.toThrow('Textures/wall.ora already exists')

    expect(await fs.read('Images/wall.png')).toEqual(PIXELS)
    expect(await fs.stat('Textures/wall.ora')).toBeNull()
  })

  // Left to the folder, the layers file kept its old name beside the renamed picture.
  it('renames its layers file with it when the batch moves the folder holding both', async () => {
    const fs = memoryFileSystem({ 'Props/wall.png': PIXELS, 'Props/wall.ora': PAGE })

    await moveFiles(fs, [
      { from: 'Props', to: 'old_Props' },
      { from: 'Props/wall.png', to: 'old_Props/old_wall.png' },
    ])

    expect(await fs.read('old_Props/old_wall.png')).toEqual(PIXELS)
    expect(await fs.read('old_Props/old_wall.ora')).toEqual(PAGE)
    expect(await fs.stat('old_Props/wall.ora')).toBeNull()
  })

  it('goes to the trash and back with its picture', async () => {
    const fs = layered()

    await moveFiles(fs, [{ from: 'Images/wall.png', to: '.trash/1/Images/wall.png' }])
    expect(await fs.stat('.trash/1/Images/wall.ora')).not.toBeNull()
    await moveFiles(fs, [{ from: '.trash/1/Images/wall.png', to: 'Images/wall.png' }])
    expect(await fs.read('Images/wall.ora')).toEqual(PAGE)
  })
})

describe('a move cut short', () => {
  /**
   * What a tab closed mid-move leaves: the journal written first, some files already moved, one
   * copied and still where it was, the rest not touched.
   */
  it('is finished whole by the next opening, every byte kept and every document following', async () => {
    const fs = project()
    await fs.write('Models/Hero/native/full/objects/2.bin', PAGE.slice().reverse())
    await appendMoves(fs, [{ from: 'Models/Hero', to: 'Models/Robot' }])
    await fs.write('Models/Robot/native/full/objects/1.bin', PAGE)
    await fs.remove('Models/Hero/native/full/objects/1.bin')
    await fs.write('Models/Robot/native/full/manifest.json', CACHE_MANIFEST)
    const pages = [await hash(PAGE), await hash(PAGE.slice().reverse())]

    expect(await finishMoves(fs)).toEqual({ finished: 1, failed: [] })

    expect(await fs.stat('Models/Hero')).toBeNull()
    expect(await readText(fs, 'Models/Robot/native/full/manifest.json')).toBe(CACHE_MANIFEST)
    expect([
      await hash(await fs.read('Models/Robot/native/full/objects/1.bin')),
      await hash(await fs.read('Models/Robot/native/full/objects/2.bin')),
    ]).toEqual(pages)
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      'Models/Robot/native/full/manifest.json',
    )
    expect(await fs.stat(PENDING_FILES_FILE)).toBeNull()
  })

  /**
   * What the browser leaves of a write the page did not live to close, measured in OPFS: the file
   * made empty when the write opened, its bytes staged elsewhere.
   */
  it('writes again a copy the store left empty', async () => {
    const fs = project()
    await appendMoves(fs, [{ from: 'Images', to: 'Pictures' }])
    await fs.write('Pictures/brick.png', new Uint8Array(0))

    expect((await finishMoves(fs)).failed).toEqual([])

    expect(await fs.read('Pictures/brick.png')).toEqual(PIXELS)
    expect(await fs.stat('Images')).toBeNull()
  })

  /** A folder that cannot be finished is followed by what is already where it was going. */
  it('follows what an earlier session already took, when the rest will not move', async () => {
    const fs = project()
    await appendMoves(fs, [{ from: 'Models/Hero', to: 'Models/Robot' }])
    await fs.write('Models/Robot/native/full/manifest.json', CACHE_MANIFEST)
    await fs.remove(HERO)
    await fs.write('Models/Robot/native/full/objects/1.bin', 'not the same bytes')

    const { failed } = await finishMoves(fs)

    expect(failed[0]?.error).toContain('already exists')
    expect(await fs.read('Models/Hero/native/full/objects/1.bin')).toEqual(PAGE)
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"source":"Models/Robot/native/full/manifest.json"',
    )
  })

  /** A store that tells cases apart holds both while the copy waits for its original to go. */
  it('finishes a change of case cut short leaving one file, not two', async () => {
    const fs = project()
    await appendMoves(fs, [{ from: 'Images/brick.png', to: 'Images/Brick.png' }])
    await fs.write('Images/Brick.png', PIXELS)

    expect((await finishMoves(fs)).failed).toEqual([])

    expect((await walkFiles(fs, 'Images')).map(entry => entry.path)).toEqual(['Images/Brick.png'])
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"map":"Images/Brick.png"',
    )
  })

  it('finishes a change of case cut between its two moves, on a store that folds case', async () => {
    const { fs, held } = caseFoldingFileSystem({ 'Images/brick.png': PIXELS })
    await appendMoves(fs, [{ from: 'Images/brick.png', to: 'Images/Brick.png' }])
    await held.write('Images/.Brick.png.recase', PIXELS)
    await held.remove('Images/brick.png')

    expect((await finishMoves(fs)).failed).toEqual([])

    expect((await walkFiles(held, 'Images')).map(entry => entry.path)).toEqual(['Images/Brick.png'])
    expect(await held.read('Images/Brick.png')).toEqual(PIXELS)
  })

  /** ADS writes its line once its rename is done: the editor only has the documents to follow. */
  it('follows a move ADS made and wrote down', async () => {
    const fs = project()
    await fs.write('Textures/brick.png', await fs.read('Images/brick.png'))
    await fs.remove('Images/brick.png')
    await fs.write(PENDING_FILES_FILE, '{"from":"Images/brick.png","to":"Textures/brick.png"}\n')

    await finishMoves(fs)

    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"map":"Textures/brick.png"',
    )
  })
})

describe('a scene’s HLOD build', () => {
  const scenes = () =>
    memoryFileSystem({
      'Scenes/Main.scene.json': '{}',
      'Scenes/Main_HLOD/world.t3dworld': 'built',
      'Scenes/Main_HLOD/native/full/manifest.json': '{}',
    })

  it('moves with its scene, replacing an orphan build standing at the destination', async () => {
    const fs = scenes()
    await fs.write('Scenes/Town_HLOD/world.t3dworld', 'old scene')

    const outcome = await moveFiles(fs, [
      { from: 'Scenes/Main.scene.json', to: 'Scenes/Town.scene.json' },
    ])

    expect(outcome.failed).toEqual([])
    expect(await readText(fs, 'Scenes/Town_HLOD/world.t3dworld')).toBe('built')
    expect(await fs.stat('Scenes/Main_HLOD')).toBeNull()
    const trashed = (await walkFiles(fs, '.trash')).map(file => file.path)
    expect(trashed.some(path => path.endsWith('Scenes/Town_HLOD/world.t3dworld'))).toBe(true)
  })

  it('is not copied with its scene', async () => {
    const fs = scenes()
    await copyWithCompanions(
      fs,
      'Scenes/Main.scene.json',
      'Scenes/Copy.scene.json',
      goingWith(fs, 'Scenes/Main.scene.json', 'copy'),
    )
    expect(await fs.stat('Scenes/Copy.scene.json')).not.toBeNull()
    expect(await fs.stat('Scenes/Copy_HLOD')).toBeNull()
  })

  it('does not take for an orphan the build of a scene renamed only by case', async () => {
    const { fs } = caseFoldingFileSystem({
      'Scenes/Main.scene.json': '{}',
      'Scenes/Main_HLOD/world.t3dworld': 'built',
    })

    await moveFiles(fs, [{ from: 'Scenes/Main.scene.json', to: 'Scenes/main.scene.json' }])

    expect(await fs.stat('.trash')).toBeNull()
    expect(await readText(fs, 'Scenes/main_HLOD/world.t3dworld')).toBe('built')
  })

  it('trashes an orphan build at the destination even when the moving scene has none', async () => {
    const fs = memoryFileSystem({
      'Scenes/Fresh.scene.json': '{}',
      'Scenes/Town_HLOD/world.t3dworld': 'old scene',
    })

    await moveFiles(fs, [{ from: 'Scenes/Fresh.scene.json', to: 'Scenes/Town.scene.json' }])

    expect(await fs.stat('Scenes/Town_HLOD')).toBeNull()
    const trashed = (await walkFiles(fs, '.trash')).map(file => file.path)
    expect(trashed.some(path => path.endsWith('Scenes/Town_HLOD/world.t3dworld'))).toBe(true)
  })
})
