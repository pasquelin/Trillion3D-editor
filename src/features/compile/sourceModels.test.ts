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

    await write({ 'Models/Other.glb': 'glb', ...compiled('Models/Crate', 'Models/Other.glb') })
    expect(await modelsCompiledFrom(SOURCE)).toEqual([HI])
  })

  // As Recompile reads it (`modelSourceIn`): the folder of its name beside the source is its model.
  it('keeps a model beside its source whose settings file alone was taken away', async () => {
    await fs.remove('Models/Crate/.compile.json')

    expect(await modelsCompiledFrom(SOURCE)).toEqual([CRATE])
  })

  // The template's Hero: its folder holds its source and its cache, and no settings.
  it('finds a model shipped compiled with its source inside its folder', async () => {
    const HERO = 'Models/Hero/native/full/manifest.json'
    await write({ 'Models/Hero/Hero.glb': 'glb', [HERO]: '{}' })

    expect(await modelsCompiledFrom('Models/Hero/Hero.glb')).toEqual([HERO])
    expect(await cachesCompiledFrom('Models/Hero/Hero.glb')).toEqual([HERO])
  })

  it('finds a model of its name beside a source out of the models folder', async () => {
    const ROCK = 'Props/Rock/native/full/manifest.json'
    await write({ 'Props/Rock.glb': 'glb', [ROCK]: '{}' })

    expect(await modelsCompiledFrom('Props/Rock.glb')).toEqual([ROCK])
  })

  it('finds the model a compile of a source wrote in the models folder', async () => {
    const LAMP = 'Models/Lamp/native/full/manifest.json'
    await write({ 'Levels/Lamp.glb': 'glb', [LAMP]: '{}' })

    expect(await modelsCompiledFrom('Levels/Lamp.glb')).toEqual([LAMP])
  })

  it('finds none for a source nothing was compiled from', async () => {
    await write({ 'Props/Stone.glb': 'glb', 'Props/Stone/notes.txt': 'no cache' })

    expect(await modelsCompiledFrom('Props/Stone.glb')).toEqual([])
  })

  // Written by hand: settings naming a path above the project name no source, and stop nothing.
  it('reads settings naming a path above the project as none', async () => {
    await write({ 'Models/Crate/.compile.json': JSON.stringify({ source: '../Crate.glb' }) })

    expect(await modelsCompiledFrom(SOURCE)).toEqual([CRATE])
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
