import { describe, expect, it, vi } from 'vitest'
import type { ActorHandle } from '@game'
import type { LoadedModel, PartitionSource, WorldPartition } from 'trillion3d'
import type { ActorCore } from './actors'
import { createGameStreaming } from './gameStreaming'
import type { StreamingSources } from './sessionStreaming'

const core = { id: 'a', name: 'City' } as unknown as ActorCore
const handle = { id: 'a' } as unknown as ActorHandle
const model = {} as unknown as LoadedModel
const source = {} as unknown as PartitionSource

/** A partition that tells what it was asked and keeps its listeners. */
function partition() {
  const listeners = new Set<(event: object) => void>()
  const fake = {
    isStreamingComplete: vi.fn((asked?: PartitionSource[]) => asked === undefined),
    grids: vi.fn(() => [{ name: 'MainGrid', loadingRange: 300 }]),
    onCell: vi.fn((listener: (event: object) => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }),
  }
  return { listeners, fake, partition: fake as unknown as WorldPartition }
}

function setup(ready: boolean) {
  const held = partition()
  let found: WorldPartition | null = null
  const streaming = {
    partition: () =>
      Promise.resolve().then(() => {
        found = held.partition
        return found
      }),
    ready: () => (ready ? held.partition : found),
    sourcesOf: (cores: Iterable<ActorCore>) => ([...cores].length ? [source] : []),
  } as unknown as StreamingSources
  const log = vi.fn()
  const game = createGameStreaming({
    streaming,
    log,
    coreNamed: actor => (actor === 'City' || actor === handle ? core : null),
    modelOf: () => model,
    actorOfModel: () => handle,
  })
  return { game, held, log }
}

describe('game.streaming', () => {
  it('says false and none until the partition has loaded, then asks it', async () => {
    const { game, held } = setup(false)
    expect(game.isComplete()).toBe(false)
    expect(game.grids('City')).toEqual([])
    expect(await game.whenReady()).toBe(true)
    expect(game.isComplete()).toBe(true)
    expect(held.fake.isStreamingComplete).toHaveBeenLastCalledWith()
    expect(game.grids(handle)).toHaveLength(1)
  })

  it('asks for the sources of the actors named only', () => {
    const { game, held } = setup(true)
    expect(game.isComplete(['City'])).toBe(false)
    expect(held.fake.isStreamingComplete).toHaveBeenLastCalledWith([source])
    game.isComplete(['Nobody'])
    expect(held.fake.isStreamingComplete).toHaveBeenLastCalledWith([])
  })

  it('tells each cell with its actor, and lets go of every listener with the game', async () => {
    const { game, held, log } = setup(true)
    const heard = vi.fn()
    game.onCell(heard)
    game.onCell(() => {
      throw new Error('script fault')
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(held.listeners.size).toBe(2)
    for (const listener of held.listeners) listener({ model, state: 'shown', grid: 0 })
    expect(heard).toHaveBeenCalledWith({ actor: handle, state: 'shown', grid: 0 })
    expect(log).toHaveBeenCalledWith('error', expect.stringContaining('script fault'))
    game.dispose()
    expect(held.listeners.size).toBe(0)
  })

  it('hears nothing from a listener stopped before the partition came', async () => {
    const { game, held } = setup(false)
    game.onCell(vi.fn())()
    await Promise.resolve()
    await Promise.resolve()
    expect(held.fake.onCell).not.toHaveBeenCalled()
  })
})
