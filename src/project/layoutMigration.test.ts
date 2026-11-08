import { describe, expect, it } from 'vitest'
import { ROLE_MARKER } from '@shared/domain/folderRole'
import { PENDING_FILES_FILE } from '@shared/domain/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { encoder, readJson, readText, walkFiles, type FileSystem } from '@/vfs/types'
import { finishMoves } from './fileOps'
import { resolveRoleFolders } from './folderRoles'
import { migratedPath, migrateProjectLayout, movedHint } from './layoutMigration'

const PICTURE = new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2])

const PROJECT = {
  format: 't3d-project',
  version: 1,
  id: 'p_old',
  name: 'Old',
  description: '',
  startLevel: 'Content/Levels/Main.level.json',
  created: 1,
  template: 'thirdPerson',
}

const LEVEL = {
  name: 'Main',
  actors: [
    { id: 'a1', model: { source: 'Content/Models/Hero/native/full/manifest.json' } },
    { id: 'a2', components: [{ type: 'script', props: { source: 'Content/Scripts/Player.ts' } }] },
    { id: 'a3', animator: { graph: 'Content/Animations/character.anim.json', body: 'a1' } },
  ],
  settings: { gui: ['Content/GUI/HUD.ui.json'], sky: { map: '/Content/Textures/sky.hdr' } },
  world: {
    layers: [
      { kind: 'terrain', height: { assetId: 'Content/Terrain/Hills_abc123/height_1.exr' } },
      { kind: 'scatter', assets: [{ assetId: 'Content/Models/Pine/manifest.json', weight: 1 }] },
    ],
  },
}

/** A project of the old layout, everything under `Content/`, as the editor laid one out. */
function oldProject(): FileSystem {
  return memoryFileSystem({
    'project.json': JSON.stringify(PROJECT),
    'Content/Levels/Main.level.json': JSON.stringify(LEVEL),
    'Content/Levels/Arena.level.json': JSON.stringify({ name: 'Arena', actors: [] }),
    'Content/Scripts/Player.ts': "export default {}\ngame.ui.open('Content/GUI/HUD.ui.json')\n",
    'Content/Textures/brick.png': PICTURE,
    'Content/Textures/sky.hdr': PICTURE,
    'Content/Models/Hero/native/full/manifest.json': '{"pages":["p0.bin"]}',
    'Content/Models/Pine/manifest.json': '{}',
    'Content/GUI/HUD.ui.json': JSON.stringify({ root: { image: 'Content/Textures/brick.png' } }),
    'Content/Controls/character.input.json': '{"id":"character"}',
    'Content/Animations/character.anim.json': JSON.stringify({
      states: [{ source: { kind: 'asset', assetId: 'Content/Models/Hero/clips.glb' } }],
    }),
    'Content/Terrain/Hills_abc123/height_1.exr': PICTURE,
    'Content/Data/table.json': JSON.stringify({ next: 'Content/Levels/Arena.level.json' }),
    'Content/readme.md': 'notes',
    '.trash/2026-11-01_10-00-00/Content/Levels/Old.level.json': '{"name":"Old"}',
  })
}

const paths = async (fs: FileSystem) => (await walkFiles(fs)).map(entry => entry.path)

describe('the old layout', () => {
  it('names where each of its paths is now, a role folder renamed included', () => {
    expect(migratedPath('Content/Levels/Main.level.json', {})).toBe('Scenes/Main.scene.json')
    expect(migratedPath('/Content/Textures/a.png', {})).toBe('Images/a.png')
    expect(migratedPath('Content/Data/x.json', {})).toBe('Data/x.json')
    expect(migratedPath('Content/Terrain/T/h.exr', {})).toBe('Terrain/T/h.exr')
    expect(migratedPath('Content', {})).toBe('')
    expect(migratedPath('Elsewhere/A.level.json', {})).toBe('Elsewhere/A.scene.json')
    expect(migratedPath('.trash/s/Content/GUI/H.ui.json', {})).toBe('.trash/s/GUI/H.ui.json')
    expect(migratedPath('Content/Scripts/a.ts', { code: 'Code' })).toBe('Code/a.ts')
    expect(migratedPath('Scenes/Main.scene.json', {})).toBeNull()
  })

  it('moves every file to its role folder at the root and rewrites every stored path', async () => {
    const fs = oldProject()

    const migration = await migrateProjectLayout(fs)

    expect(migration?.stuck).toEqual([])
    expect(await paths(fs)).toEqual([
      '.index/folder-roles.json',
      '.project.json',
      '.trash/2026-11-01_10-00-00/Scenes/Old.scene.json',
      'Animations/.ai-desktop-studio-role',
      'Animations/character.anim.json',
      'Audio/.ai-desktop-studio-role',
      'Controls/.ai-desktop-studio-role',
      'Controls/character.input.json',
      'Data/.ai-desktop-studio-role',
      'Data/table.json',
      'Effects/.ai-desktop-studio-role',
      'GUI/.ai-desktop-studio-role',
      'GUI/HUD.ui.json',
      'HLOD/.ai-desktop-studio-role',
      'Images/.ai-desktop-studio-role',
      'Images/brick.png',
      'Images/sky.hdr',
      'Materials/.ai-desktop-studio-role',
      'Models/.ai-desktop-studio-role',
      'Models/Hero/native/full/manifest.json',
      'Models/Pine/manifest.json',
      'readme.md',
      'Scenes/.ai-desktop-studio-role',
      'Scenes/Arena.scene.json',
      'Scenes/Main.scene.json',
      'Scripts/.ai-desktop-studio-role',
      'Scripts/Player.ts',
      'Sequences/.ai-desktop-studio-role',
      'Skyboxes/.ai-desktop-studio-role',
      'Terrain/.ai-desktop-studio-role',
      'Terrain/Hills_abc123/height_1.exr',
    ])
    expect(await fs.stat('Content')).toBeNull()
    expect(await fs.stat(PENDING_FILES_FILE)).toBeNull()
    expect(await fs.read('Images/brick.png')).toEqual(PICTURE)

    expect(await readJson(fs, '.project.json')).toMatchObject({
      startLevel: 'Scenes/Main.scene.json',
    })
    expect(await readJson(fs, 'Scenes/Main.scene.json')).toEqual({
      name: 'Main',
      actors: [
        { id: 'a1', model: { source: 'Models/Hero/native/full/manifest.json' } },
        { id: 'a2', components: [{ type: 'script', props: { source: 'Scripts/Player.ts' } }] },
        { id: 'a3', animator: { graph: 'Animations/character.anim.json', body: 'a1' } },
      ],
      settings: { gui: ['GUI/HUD.ui.json'], sky: { map: 'Images/sky.hdr' } },
      world: {
        layers: [
          { kind: 'terrain', height: { assetId: 'Terrain/Hills_abc123/height_1.exr' } },
          { kind: 'scatter', assets: [{ assetId: 'Models/Pine/manifest.json', weight: 1 }] },
        ],
      },
    })
    expect(await readJson(fs, 'GUI/HUD.ui.json')).toEqual({ root: { image: 'Images/brick.png' } })
    expect(await readJson(fs, 'Animations/character.anim.json')).toEqual({
      states: [{ source: { kind: 'asset', assetId: 'Models/Hero/clips.glb' } }],
    })
    // A file of the game's data is the author's to word: moved as it is, never rewritten.
    expect(await readJson(fs, 'Data/table.json')).toEqual({
      next: 'Content/Levels/Arena.level.json',
    })
    expect(await readText(fs, 'Scripts/Player.ts')).toContain("game.ui.open('GUI/HUD.ui.json')")
    // A compiled model's own manifest is the compiler's: it names its pages, never a project path.
    expect(await readText(fs, 'Models/Hero/native/full/manifest.json')).toBe('{"pages":["p0.bin"]}')
  })

  it('marks each role folder with ADS marker, found again by role once renamed', async () => {
    const fs = oldProject()
    await migrateProjectLayout(fs)

    expect(await readText(fs, `Scenes/${ROLE_MARKER}`)).toBe('scenes\n')
    expect(await readText(fs, `Images/${ROLE_MARKER}`)).toBe('image\n')
    expect(await readText(fs, `Controls/${ROLE_MARKER}`)).toBe('input\n')
    expect((await resolveRoleFolders(fs)).roles).toEqual({
      scenes: 'Scenes',
      code: 'Scripts',
      image: 'Images',
      models: 'Models',
      audio: 'Audio',
      gui: 'GUI',
      input: 'Controls',
      animations: 'Animations',
      materials: 'Materials',
      sequences: 'Sequences',
      effects: 'Effects',
      skyboxes: 'Skyboxes',
      terrain: 'Terrain',
      data: 'Data',
      hlod: 'HLOD',
    })

    await fs.write(`Levels/${ROLE_MARKER}`, await fs.read(`Scenes/${ROLE_MARKER}`))
    await fs.remove('Scenes')

    expect((await resolveRoleFolders(fs)).roles.scenes).toBe('Levels')
  })

  it('does nothing to a project of the new layout', async () => {
    const fs = oldProject()
    await migrateProjectLayout(fs)
    const before = await paths(fs)

    expect(await migrateProjectLayout(fs)).toBeNull()
    expect(await paths(fs)).toEqual(before)
  })

  /** A common habit: such a folder was taken for the old layout and moved at every opening. */
  it('leaves alone a Content folder a project of today holds', async () => {
    const scene = {
      name: 'Main',
      actors: [{ id: 'a1', model: { source: 'Content/Models/rock.glb' } }],
    }
    const fs = memoryFileSystem({
      '.project.json': JSON.stringify({ ...PROJECT, startLevel: 'Scenes/Main.scene.json' }),
      'Scenes/Main.scene.json': JSON.stringify(scene),
      'Content/Models/rock.glb': PICTURE,
      'Content/Levels/notes.md': 'mine',
    })
    const before = await paths(fs)

    expect(await migrateProjectLayout(fs)).toBeNull()
    expect(await paths(fs)).toEqual(before)
    expect(await readJson(fs, 'Scenes/Main.scene.json')).toEqual(scene)
  })

  it('migrates a zip of the old layout imported under today’s manifest name', async () => {
    const fs = oldProject()
    await fs.write('.project.json', await fs.read('project.json'))
    await fs.remove('project.json')

    expect((await migrateProjectLayout(fs))?.stuck).toEqual([])
    expect(await fs.stat('Content')).toBeNull()
    expect(await readJson(fs, '.project.json')).toMatchObject({
      startLevel: 'Scenes/Main.scene.json',
    })
  })

  it('finishes a migration an interrupted opening began, and loses nothing', async () => {
    const fs = oldProject()
    // What a tab closed mid-move leaves: one file moved and written down, one copied but still
    // where it was, a destination that already holds another file of the same name, and the
    // journal's last line cut in half.
    await fs.write('Scenes/Main.scene.json', await fs.read('Content/Levels/Main.level.json'))
    await fs.remove('Content/Levels/Main.level.json')
    await fs.write('Images/brick.png', await fs.read('Content/Textures/brick.png'))
    await fs.write('Scripts/Player.ts', 'export default { mine: true }')
    await fs.write(
      PENDING_FILES_FILE,
      '{"from":"Content/Levels/Main.level.json","to":"Scenes/Main.scene.json"}\n{"from":"Cont',
    )

    // What every opening does: the journal first, then the layout.
    expect((await finishMoves(fs)).finished).toBe(1)
    await migrateProjectLayout(fs)

    expect(await fs.stat(PENDING_FILES_FILE)).toBeNull()
    expect(await fs.stat('Content')).toBeNull()
    expect(await fs.read('Images/brick.png')).toEqual(PICTURE)
    expect(await readText(fs, 'Scripts/Player.ts')).toBe('export default { mine: true }')
    expect(await readText(fs, 'Scripts/Player 2.ts')).toContain('GUI/HUD.ui.json')
    // The scene follows the script to the name it really took.
    expect(JSON.stringify(await readJson(fs, 'Scenes/Main.scene.json'))).toContain(
      '"source":"Scripts/Player 2.ts"',
    )
    expect(await readJson(fs, '.project.json')).toMatchObject({
      startLevel: 'Scenes/Main.scene.json',
    })
  })

  it('gives a project already at the root its dotted manifest, byte for byte', async () => {
    const manifest = encoder.encode(
      JSON.stringify({ ...PROJECT, startLevel: 'Scenes/A.scene.json' }),
    )
    const fs = memoryFileSystem({ 'project.json': manifest, 'Scenes/A.scene.json': '{}' })

    const migration = await migrateProjectLayout(fs)

    expect(migration?.moves).toEqual([{ from: 'project.json', to: '.project.json' }])
    expect(await fs.read('.project.json')).toEqual(manifest)
    expect(await fs.stat('project.json')).toBeNull()
    expect(await migrateProjectLayout(fs)).toBeNull()
  })

  it('leaves an old manifest alone where a dotted one already stands', async () => {
    const fs = memoryFileSystem({
      'project.json': JSON.stringify(PROJECT),
      '.project.json': JSON.stringify({ ...PROJECT, name: 'Newer' }),
    })

    await migrateProjectLayout(fs)

    expect(await readJson(fs, '.project.json')).toMatchObject({ name: 'Newer' })
  })

  it('keeps a file it cannot move where it was, and tries it again next time', async () => {
    const fs = oldProject()
    const failing: FileSystem = {
      ...fs,
      write: async (path, data) => {
        if (path === 'Images/brick.png') throw new Error('disk full')
        await fs.write(path, data)
      },
    }

    const first = await migrateProjectLayout(failing)

    expect(first?.stuck).toEqual(['Content/Textures/brick.png'])
    expect(await fs.read('Content/Textures/brick.png')).toEqual(PICTURE)
    expect(await readJson(fs, 'GUI/HUD.ui.json')).toEqual({
      root: { image: 'Content/Textures/brick.png' },
    })

    const second = await migrateProjectLayout(fs)

    expect(second?.stuck).toEqual([])
    expect(await fs.stat('Content')).toBeNull()
    expect(await readJson(fs, 'GUI/HUD.ui.json')).toEqual({ root: { image: 'Images/brick.png' } })
  })
})

const hash = async (bytes: Uint8Array): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('')

describe('what the migration only moves', () => {
  /**
   * A compiled model's cache announces the size and the hash of every object: a page pretty
   * printed or a path rewritten in it is a model that no longer loads. Its JSON even names the
   * source the compiler read, by its old path — and must still be left as it is.
   */
  it('keeps the bytes of a binary file and of a compiled cache identical', async () => {
    const binary = new Uint8Array(256).map((_, at) => at)
    const page =
      '{"binary":{"bytes":2560,"sha256":"7ec6"},"source":"Content/Models/Robot/robot.glb"}'
    const notUtf8 = new Uint8Array([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d])
    const fs = oldProject()
    const before: Record<string, Uint8Array> = {
      'Content/Textures/noise.bin': binary,
      'Content/Models/Robot/native/full/manifest.json': new TextEncoder().encode('{"p":1}'),
      'Content/Models/Robot/native/full/abc/manifest-page-1.json': new TextEncoder().encode(page),
      'Content/Models/Robot/native/objects/1.bin': binary.slice().reverse(),
      'Content/Scripts/broken.ts': notUtf8,
    }
    for (const [path, bytes] of Object.entries(before)) await fs.write(path, bytes)
    const hashes = Object.fromEntries(
      await Promise.all(
        Object.entries(before).map(async ([path, bytes]) => [path, await hash(bytes)]),
      ),
    )

    await migrateProjectLayout(fs)

    for (const [path, expected] of Object.entries(hashes)) {
      const now = migratedPath(path, {}) ?? path
      expect(await hash(await fs.read(now)), now).toBe(expected)
    }
  })
})

describe('a path of the old layout that names nothing', () => {
  it('is answered with where its file is now', () => {
    expect(movedHint('Content/Levels/Main.level.json', {})).toContain('"Scenes/Main.scene.json"')
    expect(movedHint('/Content/Scripts/Player.ts', { code: 'Code' })).toContain('"Code/Player.ts"')
    expect(movedHint('Content', {})).toContain('project root')
  })

  it('adds nothing to a path of today, nor to a text that is no path', () => {
    expect(movedHint('Scenes/Main.scene.json', {})).toBe('')
    expect(movedHint('Content/\nmore', {})).toBe('')
    expect(movedHint('../Content/a.png', {})).toBe('')
  })
})
