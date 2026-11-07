import { beforeEach, describe, expect, it } from 'vitest'
import { ROLE_MARKER } from '@shared/domain/folderRole'
import { emptyLevel } from '@/model/factory'
import { openLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { dirname, readText, type FileSystem } from '@/vfs/types'
import { createTerrain } from './terrainOps'
import { editorTerrainFiles } from './terrainProject'

let fs: FileSystem

beforeEach(() => {
  fs = memoryFileSystem()
  useProjectStore.setState({ fs, roles: {} })
  editorTerrainFiles.clear()
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

const folderOf = async (name?: string) =>
  dirname(
    (await createTerrain({ size: { x: 4, z: 4 }, resolution: 5, ...(name ? { name } : {}) }))
      .heightmap.assetId,
  )

describe('the folder of a new terrain', () => {
  it('is named as its actor, in the terrain role’s folder', async () => {
    expect(await folderOf()).toBe('Terrain/Landscape')
    expect(await folderOf()).toBe('Terrain/Landscape 2')
    expect(await readText(fs, `Terrain/${ROLE_MARKER}`)).toBe('terrain\n')
  })

  it('takes -2 past a folder another scene’s terrain holds, and ignores the old names', async () => {
    await fs.write('Terrain/Hills/height_1.exr', new Uint8Array([1]))
    await fs.write('Terrain/Landscape_5207rq/height_1.exr', new Uint8Array([1]))

    expect(await folderOf('Hills')).toBe('Terrain/Hills-2')
    expect(await folderOf()).toBe('Terrain/Landscape')
  })
})
