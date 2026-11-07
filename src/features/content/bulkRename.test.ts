import { beforeAll, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readText, walkFiles } from '@/vfs/types'
import { renamedName } from './bulkRename'
import { FILE_WRITE_ACTIONS } from './fileWriteActions'

const PIXELS = new Uint8Array([137, 80, 78, 71])

beforeAll(() => registerActions(FILE_WRITE_ACTIONS))

describe('a bulk rename rule', () => {
  it('rewrites the stem and keeps the extension a kind is read from', () => {
    expect(renamedName('Main.scene.json', { prefix: 'L_' })).toBe('L_Main.scene.json')
    expect(renamedName('brick.png', { find: 'BRICK', replace: 'stone', suffix: '_d' })).toBe(
      'stone_d.png',
    )
    expect(renamedName('brick.png', { find: 'BRICK', replace: 'stone', matchCase: true })).toBe(
      'brick.png',
    )
  })

  it('leaves a name a rule would empty as it was', () => {
    expect(renamedName('brick.png', { find: 'brick', replace: '' })).toBe('brick.png')
  })

  it('writes the replacement as it is typed, dollar signs included', () => {
    for (const replace of ['$5', '$1', '$&', '$$', '$`', "$'"])
      expect(renamedName('a-brick.png', { find: 'brick', replace })).toBe(`a-${replace}.png`)
  })

  it('finds the text as it is typed, never as a pattern', () => {
    expect(renamedName('abc.png', { find: 'a.c', replace: 'x' })).toBe('abc.png')
    expect(renamedName('a.c (1).png', { find: 'a.c (1)', replace: 'x' })).toBe('x.png')
    expect(renamedName('cost$.png', { find: '$', replace: 'S' })).toBe('costS.png')
  })
})

describe('files.rename', () => {
  it('renames each beside where it is, the documents naming them following', async () => {
    const fs = memoryFileSystem({
      'Images/brick.png': PIXELS,
      'Images/stone.png': PIXELS,
      'Scripts/wall.ts': "const texture = 'Images/brick.png'\n",
    })
    useProjectStore.setState({ fs, roles: {} })

    const result = await runAction('files.rename', {
      paths: ['Images/brick.png', 'Images/stone.png'],
      prefix: 'T_',
    })

    expect(result.ok).toBe(true)
    expect(await fs.stat('Images/T_brick.png')).not.toBeNull()
    expect(await fs.stat('Images/T_stone.png')).not.toBeNull()
    expect(await readText(fs, 'Scripts/wall.ts')).toBe("const texture = 'Images/T_brick.png'\n")
  })

  it('refuses the one whose new name is taken, the others going', async () => {
    const fs = memoryFileSystem({
      'Images/a.png': PIXELS,
      'Images/b.png': PIXELS,
      'Images/x_b.png': PIXELS,
    })
    useProjectStore.setState({ fs, roles: {} })

    const result = await runAction('files.rename', {
      paths: ['Images/a.png', 'Images/b.png'],
      prefix: 'x_',
    })

    expect(result.ok && result.data).toMatchObject({ failed: [{ path: 'Images/b.png' }] })
    expect(await fs.stat('Images/x_a.png')).not.toBeNull()
  })

  it('renames a folder and what is inside it, each entry landing in its renamed folder', async () => {
    const fs = memoryFileSystem({
      'Props/crate.png': PIXELS,
      'Props/Sub/barrel.png': PIXELS,
      'Props/Sub/lid.png': PIXELS,
      'Props/keg.png': PIXELS,
      'Scripts/yard.ts':
        "const a = 'Props/crate.png'\nconst b = 'Props/Sub/barrel.png'\nconst c = 'Props/keg.png'\n",
    })
    useProjectStore.setState({ fs, roles: {} })

    const result = await runAction('files.rename', {
      paths: ['Props/crate.png', 'Props', 'Props/Sub/barrel.png', 'Props/Sub'],
      prefix: 'old_',
    })

    expect(result.ok && result.data).not.toHaveProperty('failed')
    expect((await walkFiles(fs, 'old_Props')).map(entry => entry.path)).toEqual([
      'old_Props/keg.png',
      'old_Props/old_crate.png',
      'old_Props/old_Sub/lid.png',
      'old_Props/old_Sub/old_barrel.png',
    ])
    expect(await fs.stat('Props')).toBeNull()
    expect(await readText(fs, 'Scripts/yard.ts')).toBe(
      "const a = 'old_Props/old_crate.png'\nconst b = 'old_Props/old_Sub/old_barrel.png'\nconst c = 'old_Props/keg.png'\n",
    )
  })

  it('takes the open scene to where its own rename put it, in its renamed folder', async () => {
    const level = emptyLevel('Main')
    const fs = memoryFileSystem({ 'Props/Main.scene.json': JSON.stringify(level) })
    useProjectStore.setState({ fs, roles: {} })
    openLevel('Props/Main.scene.json', level)

    await runAction('files.rename', { paths: ['Props', 'Props/Main.scene.json'], prefix: 'old_' })

    expect(useLevelStore.getState().path).toBe('old_Props/old_Main.scene.json')
    expect(await fs.stat('old_Props/old_Main.scene.json')).not.toBeNull()
  })
})
