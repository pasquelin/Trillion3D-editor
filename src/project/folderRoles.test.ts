import { describe, expect, it } from 'vitest'
import { ROLE_MARKER } from '@shared/domain/folderRole'
import { aimAtProject, ProjectChanged, useProjectStore, writableWhileOpen } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { walkEntries, type FileSystem } from '@/vfs/types'
import { ensureRoleFolder, readMarker } from './folderRoles'
import { folderFor, readRoles } from './roleFolders'

describe('the folder a write lays for a role', () => {
  it('never takes a folder another role’s marker holds', async () => {
    const fs = memoryFileSystem({ [`Effects/${ROLE_MARKER}`]: 'audio\n' })

    const laid = await ensureRoleFolder(fs, {}, 'effects')

    expect(laid).toBe('Effects 2')
    expect(await readMarker(fs, 'Effects')).toBe('audio')
    expect(await readMarker(fs, laid)).toBe('effects')
  })

  // The marker of before avatars had their name read `pawns`, a role no more: the folder lost it.
  it('reads a folder marked as the pawns’ the avatars’', async () => {
    const fs = memoryFileSystem({ [`Pawns/${ROLE_MARKER}`]: 'pawns\n' })
    expect(await readMarker(fs, 'Pawns')).toBe('avatars')
  })
})

describe('the folder long work asks for', () => {
  it('is laid nowhere once its project is no longer the open one', async () => {
    const files = memoryFileSystem({})
    const next = memoryFileSystem({})
    // Another project opens while the role's folder is looked for.
    const first: FileSystem = {
      ...files,
      stat: async path => {
        openInStore(next, 'next')
        useProjectStore.setState({ roles: {} })
        return files.stat(path)
      },
    }
    openInStore(first)
    useProjectStore.setState({ roles: {} })

    await expect(folderFor('models', writableWhileOpen(aimAtProject()))).rejects.toBeInstanceOf(
      ProjectChanged,
    )
    expect(await walkEntries(files, '')).toEqual([])
    expect(await walkEntries(next, '')).toEqual([])
  })

  it('is laid in its project opened again meanwhile, whose roles the store then holds', async () => {
    const files = memoryFileSystem({})
    openInStore(files)
    useProjectStore.setState({ roles: {} })
    const out = writableWhileOpen(aimAtProject())
    // Open Recent on it: a new files object over the same files.
    openInStore({ ...files })

    const folder = await folderFor('models', out)

    expect((await files.stat(folder))?.kind).toBe('folder')
    expect(useProjectStore.getState().roles.models).toBe(folder)
  })
})

describe('the roles long work reads', () => {
  const marked = () =>
    memoryFileSystem({
      [`Models/${ROLE_MARKER}`]: 'models\n',
      [`Textures/${ROLE_MARKER}`]: 'textures\n',
    })

  it('are refused, never read as none, once their project is no longer the open one', async () => {
    const files = marked()
    openInStore(files)
    const out = writableWhileOpen(aimAtProject())
    openInStore(memoryFileSystem({}), 'next')

    await expect(readRoles(out)).rejects.toBeInstanceOf(ProjectChanged)
  })

  it('are refused when another project opens during the walk, and no cache is written', async () => {
    const files = marked()
    // Another project opens as the walk lists the project's root.
    const first: FileSystem = {
      ...files,
      list: async dir => {
        openInStore(memoryFileSystem({}), 'next')
        return files.list(dir)
      },
    }
    openInStore(first)
    const before = await walkEntries(files, '')

    await expect(readRoles(writableWhileOpen(aimAtProject()))).rejects.toBeInstanceOf(
      ProjectChanged,
    )
    expect(await walkEntries(files, '')).toEqual(before)
  })
})
