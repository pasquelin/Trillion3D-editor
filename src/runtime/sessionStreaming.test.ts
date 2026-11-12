import { afterEach, describe, expect, it, vi } from 'vitest'
import type { World } from 'trillion3d'
import { createActor, createComponent } from '@/model/factory'
import type { Component } from '@/model/level'
import type { ActorCore } from './actors'
import { addStreamingSources } from './sessionStreaming'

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

let made = 0
function core(components: Component[]): ActorCore {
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

afterEach(() => warn.mockClear())

describe('a game’s streaming sources', () => {
  it('ask nothing of the world while no actor carries one', async () => {
    const { world: held, asked } = world()
    await addStreamingSources(held, [core([createComponent('rotator')])], warn)
    expect(asked).not.toHaveBeenCalled()
  })

  it('stand at their actors, their settings written, then leave with the game', async () => {
    const { world: held, partition, standing } = world()
    const walker = core([source({ priority: 64, targetGrids: ['MainGrid'] })])
    const off = core([{ ...source(), enabled: false }])
    const sources = await addStreamingSources(held, [walker, off], warn)

    expect(partition.addSource).toHaveBeenCalledTimes(1)
    expect(partition.addSource).toHaveBeenCalledWith({ object: walker.object })
    expect([...standing][0]).toMatchObject({ priority: 64, targetGrids: ['MainGrid'] })

    sources.dispose()
    expect(standing.size).toBe(0)
  })

  it('say a refused setting, the others written', async () => {
    const { world: held, standing } = world()
    const actor = core([source({ priority: 900, targetState: 'loaded' })])
    await addStreamingSources(held, [actor], warn)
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
    await addStreamingSources(held, [refused, core([source()])], warn)
    expect(standing.size).toBe(1)
    expect(warn).toHaveBeenCalledWith(`${refused.name}, streaming source: not in this world`)
  })

  it('let go of every source of an actor destroyed, the others kept', async () => {
    const { world: held, standing } = world()
    const gone = core([source(), source()])
    const kept = core([source()])
    const sources = await addStreamingSources(held, [gone, kept], warn)
    expect(standing.size).toBe(3)
    sources.remove(gone)
    expect(standing.size).toBe(1)
  })

  it('play without them, said, when the partition cannot be fetched', async () => {
    const { world: held } = world(Promise.reject(new Error('offline')))
    const sources = await addStreamingSources(held, [core([source()])], warn)
    expect(warn).toHaveBeenCalledWith('Streaming sources left out: offline')
    sources.dispose()
  })
})
