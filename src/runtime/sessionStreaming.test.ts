import { afterEach, describe, expect, it, vi } from 'vitest'
import type { World } from 'trillion3d'
import { createActor, createComponent } from '@/model/factory'
import type { Component } from '@/model/level'
import type { ActorCore } from './actors'
import { createStreamingSources } from './sessionStreaming'

// The settings the engine writes by name, a priority past its bounds refused.
vi.mock('@/engine/loadEngine', () => ({
  fieldsByName: () => ({
    partitionSource: {
      set: (source: Record<string, unknown>, name: string, value: unknown) => {
        if (typeof value === 'number' && value > 255) throw new TypeError(`${name} takes 0 to 255`)
        source[name] = value
      },
    },
  }),
}))

/** A world whose partition hands out plain sources and keeps those standing. */
function world(partitioned: Promise<unknown> | null = null) {
  const standing = new Set<object>()
  const partition = {
    addSource: vi.fn((options: { object: object }) => {
      const source = { ...options }
      standing.add(source)
      return source
    }),
    removeSource: (source: object) => standing.delete(source),
  }
  const asked = vi.fn(() => partitioned ?? Promise.resolve(partition))
  // `as`: the one member a game's sources read of a world.
  return { world: { partition: asked } as unknown as World, asked, partition, standing }
}

/** An actor's core whose fall the test says (`alive`): no engine node stands here to fall. */
type Fake = Omit<ActorCore, 'alive'> & { alive: boolean }

let made = 0
function core(components: Component[]): Fake {
  made += 1
  const actor = { ...createActor('group', { name: `Actor ${made}` }), components }
  return {
    id: actor.id,
    name: actor.name,
    tags: [],
    actor,
    // `as`: the node a source stands at, which the engine alone reads.
    object: { name: actor.name } as unknown as ActorCore['object'],
    start: [0, 0, 0],
    alive: true,
  }
}

const source = (props: Component['props'] = {}) => createComponent('streamingSource', props)

const warn = vi.fn<(text: string) => void>()

/** The streaming of a game that starts with `cores`, as the session starts it. */
async function startedSources(held: World, cores: ActorCore[], said: (text: string) => void) {
  const sources = createStreamingSources(held, said)
  await Promise.all(cores.map(core => sources.attach(core)))
  return sources
}

afterEach(() => warn.mockClear())

describe('a game’s streaming sources', () => {
  it('ask nothing of the world while no actor carries one', async () => {
    const { world: held, asked } = world()
    await startedSources(held, [core([createComponent('rotator')])], warn)
    expect(asked).not.toHaveBeenCalled()
  })

  it('stand at their actors, their settings written, then leave with the game', async () => {
    const { world: held, partition, standing } = world()
    const walker = core([source({ priority: 64, targetGrids: ['MainGrid'] })])
    const off = core([{ ...source(), enabled: false }])
    const sources = await startedSources(held, [walker, off], warn)

    expect(partition.addSource).toHaveBeenCalledTimes(1)
    expect(partition.addSource).toHaveBeenCalledWith({ object: walker.object })
    expect([...standing][0]).toMatchObject({ priority: 64, targetGrids: ['MainGrid'] })

    sources.dispose()
    expect(standing.size).toBe(0)
  })

  it('say a refused setting, the others written', async () => {
    const { world: held, standing } = world()
    const actor = core([source({ priority: 900, targetState: 'loaded' })])
    await startedSources(held, [actor], warn)
    expect([...standing][0]).toMatchObject({ targetState: 'loaded' })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toMatch(/^Actor \d+, streaming source: priority/)
  })

  it('say a node the partition refuses, the others standing', async () => {
    const { world: held, partition, standing } = world()
    const refused = core([source()])
    partition.addSource.mockImplementationOnce(() => {
      throw new TypeError('not in this world')
    })
    await startedSources(held, [refused, core([source()])], warn)
    expect(standing.size).toBe(1)
    expect(warn).toHaveBeenCalledWith(`${refused.name}, streaming source: not in this world`)
  })

  it('let go of every source of an actor destroyed, the others kept', async () => {
    const { world: held, standing } = world()
    const gone = core([source(), source()])
    const kept = core([source()])
    const sources = await startedSources(held, [gone, kept], warn)
    expect(standing.size).toBe(3)
    sources.remove(gone)
    expect(standing.size).toBe(1)
  })

  it('play without them, said, when the partition cannot be fetched', async () => {
    const { world: held } = world(Promise.reject(new Error('offline')))
    const sources = await startedSources(held, [core([source()])], warn)
    expect(warn).toHaveBeenCalledWith("The level's streaming is not available: offline")
    sources.dispose()
  })

  it('give an actor spawned later its source, taken away with it', async () => {
    const { world: held, partition, standing } = world()
    const sources = createStreamingSources(held, warn)
    await sources.attach(core([source()]))
    expect(standing.size).toBe(1)

    const spawned = core([source({ priority: 10 })])
    await sources.attach(spawned)
    expect(partition.addSource).toHaveBeenLastCalledWith({ object: spawned.object })
    expect(standing.size).toBe(2)
    expect(sources.sourcesOf([spawned])).toHaveLength(1)

    sources.remove(spawned)
    expect(standing.size).toBe(1)
    expect(sources.sourcesOf([spawned])).toHaveLength(0)
  })

  it('stand at an actor spawned once the partition came, in the same tick: a script asks then', async () => {
    const { world: held } = world()
    const sources = createStreamingSources(held, warn)
    await sources.partition()
    const spawned = core([source()])

    void sources.attach(spawned)
    expect(sources.sourcesOf([spawned])).toHaveLength(1)
  })

  it('give nothing to an actor destroyed, or to a game ended, before the partition came', async () => {
    const { world: held, standing } = world()
    const sources = createStreamingSources(held, warn)
    const gone = core([source()])
    const late = sources.attach(gone)
    gone.alive = false
    await late
    expect(standing.size).toBe(0)

    const after = core([source()])
    sources.dispose()
    await sources.attach(after)
    expect(standing.size).toBe(0)
  })

  it('fetch the partition for a script asking, once, and say when it cannot be had', async () => {
    const { world: held, asked } = world()
    const sources = createStreamingSources(held, warn)
    expect(sources.ready()).toBeUndefined()
    await sources.partition()
    await sources.partition()
    expect(asked).toHaveBeenCalledTimes(1)
    expect(sources.ready()).not.toBeNull()
  })
})
