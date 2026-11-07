import { describe, expect, it } from 'vitest'
import { DEFAULT_ROLE_PATHS, ROLE_MARKER } from '@shared/domain/folderRole'
import { PROJECT_ROLES } from '@/model/project'
import { emptySequence } from '@/model/sequence'
import { sequenceToOtio } from '@/model/sequenceOtio'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, readText, walkFiles, type FileSystem } from '@/vfs/types'
import { resolveRoleFolders } from './folderRoles'
import { layProjectRoles } from './roleFolders'
import { settleRoleFolders } from './roleMigration'

const otio = (name: string) =>
  JSON.stringify(sequenceToOtio(emptySequence('custom', 'Main'), { name, cameraName: () => '' }))

const marker = (role: string) => `${role}\n`

const paths = async (fs: FileSystem) => (await walkFiles(fs)).map(entry => entry.path)

describe('the role folders of a project', () => {
  it('are all laid in an empty project, each with its marker', async () => {
    const fs = memoryFileSystem({})
    const roles = await layProjectRoles(fs, {})

    for (const role of PROJECT_ROLES) {
      expect(roles[role]).toBe(DEFAULT_ROLE_PATHS[role])
      expect(await readText(fs, `${DEFAULT_ROLE_PATHS[role]}/${ROLE_MARKER}`)).toBe(marker(role))
    }
    expect(Object.keys(roles)).not.toContain('video')
  })

  it('keep a renamed folder where it is, and mark a bare one where it stands', async () => {
    const fs = memoryFileSystem({
      [`Mes scènes/${ROLE_MARKER}`]: marker('scenes'),
      'Mes scènes/Main.scene.json': '{}',
      'Effects/fire.particles.json': '{}',
    })
    const { roles: found } = await resolveRoleFolders(fs)
    const roles = await layProjectRoles(fs, found)

    expect(roles.scenes).toBe('Mes scènes')
    expect(await fs.stat('Scenes')).toBeNull()
    expect(roles.effects).toBe('Effects')
    expect(await readText(fs, `Effects/${ROLE_MARKER}`)).toBe(marker('effects'))
    expect(await fs.stat('Effects/fire.particles.json')).not.toBeNull()
  })

  it('never write over the marker of a folder another role was moved to', async () => {
    // The scenes were renamed `Effects`: the effects take the name beside it.
    const fs = memoryFileSystem({ [`Effects/${ROLE_MARKER}`]: marker('scenes') })
    const { roles: found } = await resolveRoleFolders(fs)
    const roles = await layProjectRoles(fs, found)

    expect(roles.scenes).toBe('Effects')
    expect(await readText(fs, `Effects/${ROLE_MARKER}`)).toBe(marker('scenes'))
    expect(roles.effects).toBe('Effects 2')
  })
})

describe('an opening of a project made before', () => {
  it('lays what it lacks, and moves its sequences out of Video with what names them', async () => {
    const fs = memoryFileSystem({
      [`Scenes/${ROLE_MARKER}`]: marker('scenes'),
      'Scenes/Main.scene.json': JSON.stringify({ name: 'Main', intro: 'Video/Intro.otio' }),
      [`Video/${ROLE_MARKER}`]: marker('video'),
      'Video/Intro.otio': otio('Intro'),
      'Video/Shots/Wide.otio': otio('Wide'),
      'Video/.DS_Store': 'noise',
    })
    const { laid, moved, kept } = await settleRoleFolders(fs)

    expect(laid).toContain('Sequences')
    expect(laid).not.toContain('Scenes')
    expect(kept).toBeNull()
    expect(moved.failed).toEqual([])
    expect(await paths(fs)).toEqual(
      expect.arrayContaining(['Sequences/Intro.otio', 'Sequences/Shots/Wide.otio']),
    )
    expect(await readJson(fs, 'Scenes/Main.scene.json')).toEqual({
      name: 'Main',
      intro: 'Sequences/Intro.otio',
    })
    const { roles } = await resolveRoleFolders(fs)
    expect(roles.sequences).toBe('Sequences')
  })

  // ADS opens the same projects and lays its video folder back: taken away here, the two fight.
  it('leaves Video and its marker to ADS once its sequences are out', async () => {
    const fs = memoryFileSystem({
      [`Video/${ROLE_MARKER}`]: marker('video'),
      'Video/Intro.otio': otio('Intro'),
      'Video/Outro.otio': otio('Outro'),
    })
    const { moved, settled } = await settleRoleFolders(fs)

    expect(moved.done.map(change => change.to).sort()).toEqual([
      'Sequences/Intro.otio',
      'Sequences/Outro.otio',
    ])
    expect((await paths(fs)).filter(path => path.startsWith('Video/'))).toEqual([
      `Video/${ROLE_MARKER}`,
    ])
    expect(await readText(fs, `Video/${ROLE_MARKER}`)).toBe(marker('video'))
    expect(settled.video).toBe('Video')
    expect((await resolveRoleFolders(fs)).roles.video).toBe('Video')
  })

  it('leaves Video as it is when it holds more than sequences', async () => {
    const montage = JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', metadata: {}, tracks: {} })
    const fs = memoryFileSystem({
      [`Video/${ROLE_MARKER}`]: marker('video'),
      'Video/Intro.otio': otio('Intro'),
      'Video/Trailer.otio': montage,
    })
    const { moved, kept } = await settleRoleFolders(fs)

    expect(kept).toBe('Video')
    expect(moved.done).toEqual([])
    expect(await paths(fs)).toEqual(expect.arrayContaining(['Video/Intro.otio']))
    expect(await fs.stat('Sequences')).not.toBeNull()
  })

  it('moves a sequence beside one of the same name rather than over it', async () => {
    const fs = memoryFileSystem({
      [`Sequences/${ROLE_MARKER}`]: marker('sequences'),
      'Sequences/Intro.otio': otio('Kept'),
      [`Video/${ROLE_MARKER}`]: marker('video'),
      'Video/Intro.otio': otio('Intro'),
    })
    const { moved } = await settleRoleFolders(fs)

    expect(moved.done).toEqual([{ from: 'Video/Intro.otio', to: 'Sequences/Intro 2.otio' }])
    expect(await readText(fs, 'Sequences/Intro.otio')).toBe(otio('Kept'))
  })

  it('leaves an empty Video and its marker where they are, opening after opening', async () => {
    const fs = memoryFileSystem({ [`Video/${ROLE_MARKER}`]: marker('video') })
    await settleRoleFolders(fs)
    const { settled } = await settleRoleFolders(fs)

    expect(await readText(fs, `Video/${ROLE_MARKER}`)).toBe(marker('video'))
    expect(settled.video).toBe('Video')
  })

  // ADS's montages alone: nothing of the editor's to move, nothing to say, at every opening.
  it('keeps nothing to say of a Video that holds no Level Sequence', async () => {
    const montage = JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', metadata: {}, tracks: {} })
    const fs = memoryFileSystem({
      [`Video/${ROLE_MARKER}`]: marker('video'),
      'Video/Trailer.otio': montage,
      'Video/Take.mp4': 'video',
    })
    const { kept } = await settleRoleFolders(fs)

    expect(kept).toBeNull()
    expect(await fs.stat('Video/Trailer.otio')).not.toBeNull()
  })

  it('does nothing more the next time, not even rewrite its cache', async () => {
    const raw = memoryFileSystem({})
    let writes = 0
    const fs: FileSystem = { ...raw, write: (path, data) => (writes++, raw.write(path, data)) }
    await settleRoleFolders(fs)
    writes = 0
    const again = await settleRoleFolders(fs)

    expect(again.laid).toEqual([])
    expect(again.moved.done).toEqual([])
    expect(writes).toBe(0)
  })
})
