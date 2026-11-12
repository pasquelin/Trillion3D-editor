import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { beginEditGesture, endEditGesture } from '@/core/gesture'
import { createComponent, emptyLevel, meshActor, lightActor } from '@/model/factory'
import { layerFileOf } from '@/model/hlodLayer'
import type { Options } from '@/features/compile/hlodModel'
import type { Actor } from '@/model/level'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { LEVEL_ACTIONS } from './actions'
import { CLIPBOARD_ACTIONS } from './clipboardActions'
import { PARTITION_ACTIONS } from './partitionActions'
import { actorSettingsOf } from './partitionRule'

const box = (id: string): Actor => ({ ...meshActor('box', id), id })
const level = () => {
  const open = useLevelStore.getState().level
  if (!open) throw new Error('No level open')
  return open
}
const actor = (id: string) => level().actors.find(one => one.id === id)
/** The open scene's loading and HLOD set as given, outside any action: what a hand writes. */
const setScenePartition = (partition: Options) =>
  useLevelStore.setState(state => ({ level: state.level && { ...state.level, partition } }))
const NEAR = 'HLOD/Near.hlod.json'
const FAR = 'HLOD/Far.hlod.json'
const layerFile = (builder: string) => JSON.stringify(layerFileOf({ builder }))
const GRIDS = [{}, { name: 'Far', cellSize: 512, loadingRange: 2048 }]

beforeAll(() => registerActions([...LEVEL_ACTIONS, ...CLIPBOARD_ACTIONS, ...PARTITION_ACTIONS]))

beforeEach(async () => {
  useProjectStore.setState({
    fs: memoryFileSystem({ [NEAR]: layerFile('instanced'), [FAR]: layerFile('merge') }),
  })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [box('a'), box('b'), { ...lightActor('point', 'Lamp'), id: 'lamp' }],
  })
  await runAction('level.setDefaultHlodLayer', { layer: NEAR })
  await runAction('level.setPartitionGrids', { grids: GRIDS })
})

describe("an actor's own loading and HLOD", () => {
  it('stands on the actor under the names the compiler reads', async () => {
    const done = await runAction('level.setActorPartition', {
      id: 'a',
      hlodLayer: FAR,
      includeInHlod: false,
      keepAsInstance: true,
      spatiallyLoaded: false,
      runtimeGrid: 'Far',
    })

    expect(done.ok).toBe(true)
    expect(actor('a')?.partition).toEqual({
      hlodLayer: FAR,
      hlodInclude: false,
      hlodInstance: true,
      spatiallyLoaded: false,
      runtimeGrid: 'Far',
    })
    expect(actor('b')?.partition).toBeUndefined()
  })

  it('goes to several actors in one undo step', async () => {
    await runAction('level.setActorPartition', { ids: ['a', 'b'], hlodLayer: FAR })
    expect([actor('a')?.partition, actor('b')?.partition]).toEqual([
      { hlodLayer: FAR },
      { hlodLayer: FAR },
    ])

    await runAction('level.undo')
    expect([actor('a')?.partition, actor('b')?.partition]).toEqual([undefined, undefined])
  })

  it('keeps a preset grid the scene’s own setting names, though no actor loads on it', async () => {
    setScenePartition({ ...level().partition, objectSettings: { runtimeGrid: 'Horizon' } })
    await runAction('level.setActorPartition', { id: 'a', runtimeGrid: 'Horizon' })
    await runAction('level.setActorPartition', { id: 'a', runtimeGrid: null })

    expect(level().partition?.partitionGrids).toContainEqual(
      expect.objectContaining({ name: 'Horizon' }),
    )
  })

  it('takes the default grid by its name, written or not, to leave a grid the scene sets', async () => {
    setScenePartition({ ...level().partition, objectSettings: { runtimeGrid: 'Far' } })
    const done = await runAction('level.setActorPartition', {
      id: 'a',
      runtimeGrid: 'MainPartition',
    })

    expect(done.ok).toBe(true)
    expect(actor('a')?.partition).toEqual({ runtimeGrid: 'MainPartition' })
  })

  it('makes a preset distance into a grid of the scene, in the same undo step', async () => {
    const done = await runAction('level.setActorPartition', { id: 'a', runtimeGrid: 'Horizon' })

    expect(done.ok).toBe(true)
    expect(level().partition?.partitionGrids).toEqual([
      ...GRIDS,
      { name: 'Horizon', cellSize: 2000, loadingRange: 4000 },
    ])
    expect(actor('a')?.partition).toEqual({ runtimeGrid: 'Horizon' })

    await runAction('level.undo')
    expect(level().partition?.partitionGrids).toEqual(GRIDS)
    expect(actor('a')?.partition).toBeUndefined()
  })

  it('lets a distance go once no actor loads on it any more, in the same undo step', async () => {
    await runAction('level.setActorPartition', { ids: ['a', 'b'], runtimeGrid: 'Horizon' })
    await runAction('level.setActorPartition', { id: 'a', runtimeGrid: null })
    expect(level().partition?.partitionGrids).toContainEqual(
      expect.objectContaining({ name: 'Horizon' }),
    )

    await runAction('level.setActorPartition', {
      id: 'b',
      spatiallyLoaded: false,
      runtimeGrid: null,
    })
    expect(level().partition?.partitionGrids).toEqual(GRIDS)

    await runAction('level.undo')
    expect(actor('b')?.partition).toEqual({ runtimeGrid: 'Horizon' })
    expect(level().partition?.partitionGrids).toContainEqual(
      expect.objectContaining({ name: 'Horizon' }),
    )
  })

  it('leaves the other end of a draw distance alone, for each actor', async () => {
    await runAction('level.setActorPartition', { id: 'a', drawDistance: { min: 5, max: 50 } })
    await runAction('level.setActorPartition', { id: 'b', drawDistance: { min: 7, max: 70 } })
    await runAction('level.setActorPartition', { ids: ['a', 'b'], drawDistance: { min: 1 } })

    expect(actor('a')?.partition?.drawDistance).toEqual({ min: 1, max: 50 })
    expect(actor('b')?.partition?.drawDistance).toEqual({ min: 1, max: 70 })
  })

  it('keeps the other end an actor took from the scene, for each actor', async () => {
    setScenePartition({
      ...level().partition,
      objectSettings: { drawDistance: { min: 10, max: 200 } },
    })
    await runAction('level.setActorPartition', { id: 'b', drawDistance: { min: 7, max: 70 } })
    await runAction('level.setActorPartition', { ids: ['a', 'b'], drawDistance: { max: 100 } })

    expect(actor('a')?.partition?.drawDistance).toEqual({ min: 10, max: 100 })
    expect(actor('b')?.partition?.drawDistance).toEqual({ min: 7, max: 100 })
  })

  it('keeps « at every distance » when an end is taken away', async () => {
    await runAction('level.setActorPartition', { id: 'a', drawDistance: false })
    await runAction('level.setActorPartition', { id: 'a', drawDistance: { min: null } })

    expect(actor('a')?.partition?.drawDistance).toBe(false)
  })

  it('is one undo step per change', async () => {
    await runAction('level.setActorPartition', { id: 'a', farField: true })
    await runAction('level.setActorPartition', { id: 'a', farField: false })

    await runAction('level.undo')
    expect(actor('a')?.partition?.farField).toBe(true)
  })

  it('refuses a change that names no setting', async () => {
    expect((await runAction('level.setActorPartition', { id: 'a' })).ok).toBe(false)
  })

  it('leaves no undo step for a change that changes nothing', async () => {
    const steps = useLevelStore.getState().history.past.length

    await runAction('level.setActorPartition', { id: 'a', farField: null })
    await runAction('level.setDefaultHlodLayer', { layer: NEAR })

    expect(useLevelStore.getState().history.past.length).toBe(steps)
  })

  it('takes nothing with it once every setting is back to the default', async () => {
    await runAction('level.setActorPartition', { id: 'a', farField: true })
    await runAction('level.setActorPartition', { id: 'a', farField: null })

    expect(actor('a')?.partition).toEqual(undefined)
  })

  it.each([
    ['an empty layer path', { id: 'a', hlodLayer: '' }],
    ['an empty grid name', { id: 'a', runtimeGrid: '' }],
    ['a layer file the project does not hold', { id: 'a', hlodLayer: 'HLOD/Gone.hlod.json' }],
    ['a file that is no layer', { id: 'a', hlodLayer: 'Scenes/Main.scene.json' }],
    ['a grid the scene does not hold', { id: 'a', runtimeGrid: 'Nowhere' }],
    ['a light, which the build does not take', { id: 'lamp', spatiallyLoaded: false }],
    ['an actor the level does not hold', { id: 'gone', spatiallyLoaded: false }],
    ['no actor at all', { spatiallyLoaded: false }],
  ])('refuses %s', async (_what, input) => {
    expect((await runAction('level.setActorPartition', input)).ok).toBe(false)
    expect(actor('a')?.partition).toBeUndefined()
  })

  it('refuses an actor the scene build leaves out, saying why', async () => {
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [{ ...meshActor('box', 'a'), id: 'a', physics: 'dynamic' }],
    })

    const done = await runAction('level.setActorPartition', { id: 'a', spatiallyLoaded: false })

    expect(!done.ok && done.error).toContain('physics')
  })

  it('refuses an actor carrying a streaming source, which stays loaded; one switched off is none', async () => {
    const source = createComponent('streamingSource')
    const rotator = createComponent('rotator')
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [
        { ...meshActor('box', 'a'), id: 'a', components: [rotator, source] },
        { ...meshActor('box', 'b'), id: 'b', components: [{ ...source, enabled: false }] },
      ],
    })

    const done = await runAction('level.setActorPartition', { id: 'a', spatiallyLoaded: false })

    expect(!done.ok && done.error).toContain('streaming source')
    const off = await runAction('level.setActorPartition', { id: 'b', spatiallyLoaded: false })
    expect(off.ok).toBe(true)
  })

  it('still takes back what an actor set before the build came to leave it out', async () => {
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      actors: [
        { ...meshActor('box', 'a'), id: 'a', physics: 'dynamic', partition: { farField: true } },
      ],
    })

    const done = await runAction('level.setActorPartition', { id: 'a', farField: null })

    expect(done.ok).toBe(true)
    expect(actor('a')?.partition).toBeUndefined()
  })

  it('follows a copy, and goes with the actor deleted', async () => {
    await runAction('level.setActorPartition', { id: 'a', hlodLayer: FAR })
    await runAction('level.duplicate', { ids: ['a'] })
    const copy = level().actors.at(-1)

    expect(copy?.id).not.toBe('a')
    expect(copy?.partition).toEqual({ hlodLayer: FAR })

    await runAction('level.removeActors', { ids: ['a'] })
    expect(JSON.stringify(level())).not.toContain('"id":"a"')
  })

  it('follows a renamed grid, whatever the case of its name', async () => {
    await runAction('level.setActorPartition', { id: 'a', runtimeGrid: 'far' })
    await runAction('level.renamePartitionGrid', { from: 'FAR', to: 'Distant' })

    expect(actor('a')?.partition).toEqual({ runtimeGrid: 'Distant' })
  })

  it('names no grid while loading by zones is off, saying how to turn it back on', async () => {
    setScenePartition({ partitionGrid: false })
    const renamed = await runAction('level.renamePartitionGrid', { from: 'MainPartition', to: 'A' })
    const named = await runAction('level.setActorPartition', {
      id: 'a',
      runtimeGrid: 'MainPartition',
    })

    expect(renamed.ok || renamed.error).toMatch(/loading by zones is off/)
    expect(named.ok || named.error).toMatch(/loading by zones is off/)
  })

  it('keeps an actor on the default grid when an empty list turns loading by zones back on', async () => {
    await runAction('level.setActorPartition', { id: 'a', runtimeGrid: 'MainPartition' })
    setScenePartition({ partitionGrid: false })
    await runAction('level.setPartitionGrids', { grids: [] })

    expect(actor('a')?.partition).toEqual({ runtimeGrid: 'MainPartition' })
  })

  it('refuses a draw distance that names no end', async () => {
    const done = await runAction('level.setActorPartition', { id: 'a', drawDistance: {} })

    expect(done.ok || done.error).toMatch(/Name min or max/)
  })

  it('reads as the default once its grid is gone, as a pasted one from another scene', async () => {
    await runAction('level.setActorPartition', { id: 'a', runtimeGrid: 'Far' })
    await runAction('level.setPartitionGrids', { grids: [] })

    expect(actorSettingsOf(actor('a')?.partition, level().partition ?? {}).runtimeGrid).toBeNull()
  })
})

describe("a scene's loading and HLOD", () => {
  it('give an agent back all it needs to edit and return them', async () => {
    const read = await runAction('level.getPartition', { id: 'a' })

    expect(read.ok && read.data).toMatchObject({
      defaultLayer: NEAR,
      grids: [{ name: 'MainPartition' }, { name: 'Far', cellSize: 512, loadingRange: 2048 }],
      actor: { hlodLayer: null, runtimeGrid: null },
      refused: null,
    })
  })

  it('give the default grid by its name when the scene writes none', async () => {
    setScenePartition({})
    const read = await runAction('level.getPartition', {})

    expect(read.ok && read.data).toMatchObject({ grids: [{ name: 'MainPartition' }] })
  })

  it('are one undo step per edit, whichever follows which', async () => {
    await runAction('level.setDefaultHlodLayer', { layer: FAR })
    await runAction('level.setDefaultHlodLayer', { layer: null })

    await runAction('level.undo')
    expect(level().partition?.hlodLayer).toBe(FAR)
  })

  it('are one undo step for the steps of one gesture', async () => {
    beginEditGesture()
    await runAction('level.setPartitionGrids', { grids: [{ loadingRange: 300 }] }, 'ui')
    await runAction('level.setPartitionGrids', { grids: [{ loadingRange: 400 }] }, 'ui')
    endEditGesture()

    await runAction('level.undo')
    expect(level().partition?.partitionGrids).toEqual(GRIDS)
  })

  it('refuse a default layer the project does not hold', async () => {
    const done = await runAction('level.setDefaultHlodLayer', { layer: 'HLOD/Gone.hlod.json' })

    expect(done.ok).toBe(false)
    expect(level().partition?.hlodLayer).toBe(NEAR)
  })

  it('let go of what an actor named, so a new grid of that name does not take it back', async () => {
    await runAction('level.setActorPartition', { id: 'a', runtimeGrid: 'Far' })

    await runAction('level.setPartitionGrids', { grids: [GRIDS[0]] })
    await runAction('level.setPartitionGrids', { grids: GRIDS })

    expect(actor('a')?.partition).toBeUndefined()
  })

  it('are kept with the scene, and one undo takes them back', async () => {
    expect(level().partition).toEqual({ hlodLayer: NEAR, partitionGrids: GRIDS })

    await runAction('level.undo')
    expect(level().partition?.partitionGrids).toBeUndefined()
  })

  it('leave nothing in the file once they are all taken away', async () => {
    await runAction('level.setDefaultHlodLayer', { layer: null })
    await runAction('level.setPartitionGrids', { grids: [] })

    expect(level().partition).toBeUndefined()
  })
})
