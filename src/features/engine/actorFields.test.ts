import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, undoLevel, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import schema from '../../../public/engine/schema.json'
import { ENGINE_ACTIONS } from './actions'

/**
 * Several actors' engine fields edited at once: what the action does with them is what the Details
 * panel and an agent both get — a value set whole, or the keys named laid into each actor's own.
 */

// The engine reads a collision to check its words; these suites check what is written.
vi.mock('@/engine/loadEngine', () => ({
  loadEngine: async () => ({ resolveCollision: () => ({}) }),
}))

const body = (id: string, physics: Actor['engine']): Actor => ({
  ...meshActor('box', id),
  id,
  physics: 'dynamic',
  engine: physics,
})

const engineOf = (id: string) =>
  useLevelStore.getState().level?.actors.find(one => one.id === id)?.engine

beforeAll(() => {
  registerActions(ENGINE_ACTIONS)
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(schema)))
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [
      body('a', {
        physics: { collision: { profile: 'BlockAll', responses: { visibility: 'overlap' } } },
      }),
      body('b', { physics: { collision: { enabled: 'queryOnly' } } }),
    ],
  })
})

describe('engine fields edited on several actors at once', () => {
  it('lays the keys an edit names into each actor’s own, one undo step', async () => {
    const edited = await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'physics',
      patch: { collision: { responses: { camera: 'block' } } },
    })

    expect(edited.ok).toBe(true)
    expect(engineOf('a')?.physics?.collision).toEqual({
      profile: 'BlockAll',
      responses: { visibility: 'overlap', camera: 'block' },
    })
    expect(engineOf('b')?.physics?.collision).toEqual({
      enabled: 'queryOnly',
      responses: { camera: 'block' },
    })
    undoLevel()
    expect(engineOf('b')?.physics?.collision).toEqual({ enabled: 'queryOnly' })
  })

  it('starts a structure the engine takes whole from its default', async () => {
    await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'physics',
      patch: { damping: { linear: 0.5 } },
    })
    await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'object',
      patch: { lightingChannels: { channel1: true } },
    })

    expect(engineOf('a')?.physics?.damping).toEqual({ linear: 0.5, angular: 0 })
    expect(engineOf('b')?.object?.lightingChannels).toEqual({
      channel0: true,
      channel1: true,
      channel2: false,
    })
  })

  it('sizes a new collision shape from each body’s own geometry', async () => {
    await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'physics',
      patch: { shape: { type: 'sphere' } },
    })
    expect(engineOf('a')?.physics?.shape).toEqual({ type: 'sphere', radius: 0.5 })
  })

  it('sets a value whole on every actor, their other keys dropped', async () => {
    await runAction('engine.setActorFields', {
      ids: ['a', 'b'],
      target: 'physics',
      values: { collision: { profile: 'NoCollision' } },
    })
    expect(engineOf('a')?.physics?.collision).toEqual({ profile: 'NoCollision' })
    expect(engineOf('b')?.physics?.collision).toEqual({ profile: 'NoCollision' })
  })
})
