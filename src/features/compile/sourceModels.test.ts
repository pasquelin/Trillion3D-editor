import { beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { cachesCompiledFrom, modelsCompiledFrom } from './sourceModels'

const SOURCE = 'Models/Crate.glb'
const CRATE = 'Models/Crate/native/full/manifest.json'
const HI = 'Levels/Props/CrateHi/native/full/manifest.json'

/** A model folder compiled from `source`: its settings and its manifest. */
const compiled = (folder: string, source = SOURCE): Record<string, string> => ({
  [`${folder}/.compile.json`]: JSON.stringify({ source }),
  [`${folder}/native/full/manifest.json`]: '{}',
})

let fs: FileSystem

beforeEach(() => {
  fs = watchedFileSystem(memoryFileSystem({ [SOURCE]: 'glb', ...compiled('Models/Crate') }))
  useProjectStore.setState({ fs })
})

const write = (files: Record<string, string>) =>
  Promise.all(Object.entries(files).map(([path, text]) => fs.write(path, text)))

describe('the models compiled from a source, kept as files change', () => {
  it('finds a model compiled since, and forgets one whose settings name another source', async () => {
    expect(await modelsCompiledFrom(SOURCE)).toEqual([CRATE])

    await write(compiled('Levels/Props/CrateHi'))
    expect(await modelsCompiledFrom(SOURCE)).toEqual([HI, CRATE])

    await write(compiled('Models/Crate', 'Models/Other.glb'))
    expect(await modelsCompiledFrom(SOURCE)).toEqual([HI])
  })

  // Its folder stays, its manifest too: what named the source is gone.
  it('forgets a model whose settings file alone was taken away', async () => {
    expect(await modelsCompiledFrom(SOURCE)).toEqual([CRATE])

    await fs.remove('Models/Crate/.compile.json')

    expect(await modelsCompiledFrom(SOURCE)).toEqual([])
  })

  it('forgets the models under a folder removed, and sees none in the trash', async () => {
    await write(compiled('Levels/Props/CrateHi'))
    expect(await modelsCompiledFrom(SOURCE)).toEqual([HI, CRATE])

    await write(compiled('.trash/CrateHi'))
    await fs.remove('Levels/Props')
    expect(await modelsCompiledFrom(SOURCE)).toEqual([CRATE])
  })

  it('lists every cache of a model folder for the live pictures, the first alone otherwise', async () => {
    const LOW = 'Models/Crate/native/low/manifest.json'
    await write({ [LOW]: '{}' })

    expect(await modelsCompiledFrom(SOURCE)).toEqual([CRATE])
    expect(await cachesCompiledFrom(SOURCE)).toEqual([LOW, CRATE].sort())
  })
})
