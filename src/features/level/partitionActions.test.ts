import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { beginEditGesture, endEditGesture } from '@/core/gesture'
import { emptyLevel, meshActor, lightActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { LEVEL_ACTIONS } from './actions'
import { CLIPBOARD_ACTIONS } from './clipboardActions'
import { PARTITION_ACTIONS } from './partitionActions'
import { actorSettingsOf } from './partitionRule'

vi.mock('@/features/compile/options', () => ({
  compilerFields: async () => ({
    hlod: {
      properties: {
        layers: { items: { properties: { builder: { enum: ['instanced', 'merge'] } } } },
      },
    },
  }),
}))

const box = (id: string): Actor => ({ ...meshActor('box', id), id })
const level = () => {
  const open = useLevelStore.getState().level
  if (!open) throw new Error('No level open')
  return open
}
const actor = (id: string) => level().actors.find(one => one.id === id)
const LAYERS = [
  { name: 'near', builder: 'instanced', parent: 'far' },
  { name: 'far', builder: 'merge' },
]
const GRIDS = [{}, { name: 'Far', cellSize: 512, loadingRange: 2048 }]

beforeAll(() => registerActions([...LEVEL_ACTIONS, ...CLIPBOARD_ACTIONS, ...PARTITION_ACTIONS]))

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [box('a'), box('b'), { ...lightActor('point', 'Lamp'), id: 'lamp' }],
  })
  await runAction('level.setHlodLayers', { layers: LAYERS, default: 'near' })
  await runAction('level.setPartitionGrids', { grids: GRIDS })
})

describe("an actor's own HLOD and streaming", () => {
  it('stands on the actor under the names the compiler reads', async () => {
    const done = await runAction('level.setActorPartition', {
      id: 'a',
      hlodLayer: 'far',
      includeInHlod: false,
      keepAsInstance: true,
      spatiallyLoaded: false,
      runtimeGrid: 'Far',
    })

    expect(done.ok).toBe(true)
    expect(actor('a')?.partition).toEqual({
      hlodLayer: 'far',
      hlodInclude: false,
      hlodInstance: true,
      spatiallyLoaded: false,
      runtimeGrid: 'Far',
    })
    expect(actor('b')?.partition).toBeUndefined()
  })

  it('goes to several actors in one undo step', async () => {
    await runAction('level.setActorPartition', { ids: ['a', 'b'], hlodLayer: 'far' })
    expect([actor('a')?.partition, actor('b')?.partition]).toEqual([
      { hlodLayer: 'far' },
      { hlodLayer: 'far' },
    ])

    await runAction('level.undo')
    expect([actor('a')?.partition, actor('b')?.partition]).toEqual([undefined, undefined])
  })

  it('leaves the other end of a draw distance alone, for each actor', async () => {
    await runAction('level.setActorPartition', { id: 'a', drawDistance: { min: 5, max: 50 } })
    await runAction('level.setActorPartition', { id: 'b', drawDistance: { min: 7, max: 70 } })
    await runAction('level.setActorPartition', { ids: ['a', 'b'], drawDistance: { min: 1 } })

    expect(actor('a')?.partition?.drawDistance).toEqual({ min: 1, max: 50 })
    expect(actor('b')?.partition?.drawDistance).toEqual({ min: 1, max: 70 })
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
    await runAction('level.setHlodLayers', { layers: LAYERS, default: 'near' })

    expect(useLevelStore.getState().history.past.length).toBe(steps)
  })

  it.each([
    ['layer', { hlodLayer: '' }],
    ['grid', { runtimeGrid: '' }],
  ])('refuses an empty %s name', async (_what, patch) => {
    expect((await runAction('level.setActorPartition', { id: 'a', ...patch })).ok).toBe(false)
  })

  it('takes nothing with it once every setting is back to the default', async () => {
    await runAction('level.setActorPartition', { id: 'a', farField: true })
    await runAction('level.setActorPartition', { id: 'a', farField: null })

    expect(actor('a')?.partition).toEqual(undefined)
  })

  it.each([
    ['a layer the scene does not hold', { id: 'a', hlodLayer: 'nowhere' }],
    ['a grid the scene does not hold', { id: 'a', runtimeGrid: 'Nowhere' }],
    ['a light, which the build does not take', { id: 'lamp', spatiallyLoaded: false }],
    ['an actor the level does not hold', { id: 'gone', spatiallyLoaded: false }],
    ['no actor at all', { spatiallyLoaded: false }],
  ])('refuses %s', async (_what, input) => {
    expect((await runAction('level.setActorPartition', input)).ok).toBe(false)
    expect(actor('a')?.partition).toBeUndefined()
  })

  it('follows a copy, and goes with the actor deleted', async () => {
    await runAction('level.setActorPartition', { id: 'a', hlodLayer: 'far' })
    await runAction('level.duplicate', { ids: ['a'] })
    const copy = level().actors.at(-1)

    expect(copy?.id).not.toBe('a')
    expect(copy?.partition).toEqual({ hlodLayer: 'far' })

    await runAction('level.removeActors', { ids: ['a'] })
    expect(JSON.stringify(level())).not.toContain('"id":"a"')
  })

  it('follows a renamed layer and a renamed grid, whatever the case of its name', async () => {
    await runAction('level.setActorPartition', { id: 'a', hlodLayer: 'far', runtimeGrid: 'far' })
    await runAction('level.renameHlodLayer', { from: 'far', to: 'distant' })
    await runAction('level.renamePartitionGrid', { from: 'FAR', to: 'Distant' })

    expect(actor('a')?.partition).toEqual({ hlodLayer: 'distant', runtimeGrid: 'Distant' })
    expect(level().partition?.hlod).toMatchObject({
      layers: [{ name: 'near', parent: 'distant' }, { name: 'distant' }],
    })
  })

  it('reads as the default once its layer is gone, as a pasted one from another scene', async () => {
    await runAction('level.setActorPartition', { id: 'a', hlodLayer: 'far', runtimeGrid: 'Far' })
    await runAction('level.setHlodLayers', {
      layers: [{ name: 'near', builder: 'instanced' }],
      default: 'near',
    })
    await runAction('level.setPartitionGrids', { grids: [] })

    const read = actorSettingsOf(actor('a')?.partition, level().partition ?? {})
    expect([read.hlodLayer, read.runtimeGrid]).toEqual([null, null])
  })
})

describe("a scene's layers and grids", () => {
  it('give an agent back all it needs to edit and return them', async () => {
    const read = await runAction('level.getPartition')

    expect(read.ok && read.data).toMatchObject({
      hlod: { layers: LAYERS, default: 'near' },
      grids: [{ name: 'MainPartition' }, { name: 'Far', cellSize: 512, loadingRange: 2048 }],
    })
  })

  it('are one undo step per edit, whichever follows which', async () => {
    await runAction('level.setHlodLayers', { layers: [...LAYERS, { name: 'c', builder: 'merge' }] })
    await runAction('level.setHlodLayers', { layers: [...LAYERS, { name: 'd', builder: 'merge' }] })

    await runAction('level.undo')
    expect(JSON.stringify(level().partition)).toContain('"c"')
  })

  it('are one undo step for the steps of one gesture', async () => {
    beginEditGesture()
    const layer = (cellSize: number) => [{ name: 'near', builder: 'instanced', cellSize }]
    await runAction('level.setHlodLayers', { layers: layer(1) }, 'ui')
    await runAction('level.setHlodLayers', { layers: layer(2) }, 'ui')
    endEditGesture()

    await runAction('level.undo')
    expect(level().partition?.hlod).toMatchObject({ layers: LAYERS })
  })

  it('lose a layer that others name as parent, those then top their chain', async () => {
    const done = await runAction('level.setHlodLayers', { layers: [LAYERS[0]], default: 'near' })

    expect(done.ok).toBe(true)
    expect(level().partition?.hlod).toEqual({
      layers: [{ name: 'near', builder: 'instanced' }],
      default: 'near',
    })
  })

  it('refuse a parent that never was a layer', async () => {
    const done = await runAction('level.setHlodLayers', {
      layers: [{ name: 'near', builder: 'instanced', parent: 'fra' }, LAYERS[1]],
    })

    expect(done.ok).toBe(false)
  })

  it('refuse parents that come back to the layer', async () => {
    const done = await runAction('level.setHlodLayers', {
      layers: [
        { name: 'near', builder: 'instanced', parent: 'far' },
        { name: 'far', builder: 'merge', parent: 'near' },
      ],
    })

    expect(done.ok).toBe(false)
  })

  it('read a parent of null as none', async () => {
    const done = await runAction('level.setHlodLayers', {
      layers: [{ name: 'far', builder: 'merge', parent: null }],
    })

    expect(done.ok).toBe(true)
    expect(level().partition?.hlod).toMatchObject({ layers: [{ name: 'far', builder: 'merge' }] })
  })

  it.each([
    ['a parent no layer holds', [{ name: 'a', builder: 'instanced', parent: 'ghost' }]],
    [
      'parents that loop',
      [
        { name: 'a', builder: 'instanced', parent: 'b' },
        { name: 'b', builder: 'merge', parent: 'a' },
      ],
    ],
  ])('let an edit through past %s already stored', async (_what, stored) => {
    openLevel('Scenes/Main.scene.json', {
      ...emptyLevel('Main'),
      partition: { hlod: { layers: stored } },
    })

    const done = await runAction('level.setHlodLayers', {
      layers: [...stored, { name: 'c', builder: 'merge' }],
    })

    expect(done.ok).toBe(true)
  })

  it('refuse a blank layer name', async () => {
    const done = await runAction('level.renameHlodLayer', { from: 'far', to: '   ' })

    expect(done.ok).toBe(false)
  })

  it('let go of what an actor named, so a new one of that name does not take it back', async () => {
    await runAction('level.setActorPartition', { id: 'a', hlodLayer: 'far', runtimeGrid: 'Far' })

    await runAction('level.setHlodLayers', {
      layers: [{ name: 'near', builder: 'instanced' }],
      default: 'near',
    })
    await runAction('level.setPartitionGrids', { grids: [GRIDS[0]] })
    await runAction('level.setHlodLayers', { layers: LAYERS, default: 'near' })
    await runAction('level.setPartitionGrids', { grids: GRIDS })

    expect(actor('a')?.partition).toBeUndefined()
  })

  it('are kept in the compiler form, and one undo takes them back', async () => {
    expect(level().partition).toEqual({
      hlod: { layers: LAYERS, default: 'near' },
      partitionGrids: GRIDS,
    })

    await runAction('level.undo')
    expect(level().partition?.partitionGrids).toBeUndefined()
  })

  it('leave nothing in the file once they are all taken away', async () => {
    await runAction('level.setHlodLayers', { layers: [] })
    await runAction('level.setPartitionGrids', { grids: [] })

    expect(level().partition).toBeUndefined()
  })

  it('refuse a builder the engine does not offer, and a default no layer holds', async () => {
    const builder = await runAction('level.setHlodLayers', {
      layers: [{ name: 'near', builder: 'nowhere' }],
    })
    const fallback = await runAction('level.setHlodLayers', { layers: LAYERS, default: 'nowhere' })

    expect([builder.ok, fallback.ok]).toEqual([false, false])
  })
})
