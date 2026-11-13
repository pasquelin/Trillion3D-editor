import { describe, expect, it } from 'vitest'
import { DEFAULT_ROLE_PATHS, ROLE_MARKER } from '@shared/domain/folderRole'
import { PROJECT_ROLES } from '@/model/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readText, type FileSystem } from '@/vfs/types'
import { resolveRoleFolders } from './folderRoles'
import { layProjectRoles, settleRoleFolders } from './roleFolders'

const marker = (role: string) => `${role}\n`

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
  it('lays what it lacks, and leaves the folders it has', async () => {
    const fs = memoryFileSystem({
      [`Scenes/${ROLE_MARKER}`]: marker('scenes'),
      'Scenes/Main.scene.json': '{}',
    })
    const { laid } = await settleRoleFolders(fs)

    expect(laid).toContain('Sequences')
    expect(laid).not.toContain('Scenes')
    const { roles } = await resolveRoleFolders(fs)
    expect(roles.sequences).toBe('Sequences')
  })

  it('does nothing more the next time, not even rewrite its cache', async () => {
    const raw = memoryFileSystem({})
    let writes = 0
    const fs: FileSystem = { ...raw, write: (path, data) => (writes++, raw.write(path, data)) }
    await settleRoleFolders(fs)
    writes = 0
    const again = await settleRoleFolders(fs)

    expect(again.laid).toEqual([])
    expect(writes).toBe(0)
  })
})
