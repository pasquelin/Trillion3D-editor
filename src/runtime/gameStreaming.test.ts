import { describe, expect, it, vi } from 'vitest'
import type { ActorHandle } from '@game'
import type { LoadedModel, PartitionSource, WorldPartition } from 'trillion3d'
import type { ActorCore } from './actors'
import { createGameStreaming } from './gameStreaming'
import type { StreamingSources } from './sessionStreaming'

// `as`: stand-ins carrying only what the streaming reads of them — an id, a name — or nothing.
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
  // `as`: the three members of a partition the streaming calls.
  return { listeners, fake, partition: fake as unknown as WorldPartition }
}

function setup(ready: boolean) {
  const held = partition()
  let found: WorldPartition | null = null
  // `as`: the members of the session's sources `game.streaming` reads.
  const streaming = {
    partition: () =>
      Promise.resolve().then(() => {
        found = held.partition
        return found
      }),
    // Undefined until the partition has answered, as the session's sources say.
    ready: () => (ready ? held.partition : (found ?? undefined)),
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

  it('asks for the sources of the actors named only, and is not complete for one standing for none', () => {
    const { game, held, log } = setup(true)
    expect(game.isComplete(['City'])).toBe(false)
    expect(held.fake.isStreamingComplete).toHaveBeenLastCalledWith([source])
    held.fake.isStreamingComplete.mockClear()
    expect(game.isComplete(['Nobody'])).toBe(false)
    game.isComplete(['Nobody'])
    expect(held.fake.isStreamingComplete).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith('warning', expect.stringContaining('Nobody'))
  })

  it('is complete for actors carrying no source, without asking the engine of every source', () => {
    const { game, held } = setup(true)

    expect(game.isComplete([])).toBe(true)
    expect(held.fake.isStreamingComplete).not.toHaveBeenCalled()
  })

  it('is complete when no partition can be had: nothing streams', () => {
    // `as`: the members of the session's sources `game.streaming` reads.
    const streaming = {
      partition: () => Promise.resolve(null),
      ready: () => null,
      sourcesOf: () => [],
    } as unknown as StreamingSources
    const game = createGameStreaming({
      streaming,
      log: vi.fn(),
      coreNamed: actor => (actor === 'City' ? core : null),
      modelOf: () => model,
      actorOfModel: () => handle,
    })
    expect(game.isComplete()).toBe(true)
    expect(game.isComplete(['Nobody'])).toBe(false)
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
