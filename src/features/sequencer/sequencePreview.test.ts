// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Viewport } from '@/engine/viewport'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { composeSequence } from '@/runtime/sequenceCompose'
import { createSequenceVoices } from '@/runtime/sequenceVoice'
import { useLogStore } from '@/stores/editor'
import { createSequencePreview } from './sequencePreview'

vi.mock('@/runtime/sequenceVoice', async importOriginal => ({
  ...(await importOriginal<typeof import('@/runtime/sequenceVoice')>()),
  createSequenceVoices: vi.fn(() => ({ voice: vi.fn(), keepOnly: vi.fn(), stopAll: vi.fn() })),
}))

/** The clock and the ears of a world at rest, which the sounds of a sequence keep the pace of. */
const still = {
  clock: { paused: false, timeDilation: 1, onChange: () => () => undefined },
  listener: { volume: 1, paused: false, timeScale: 1 },
}

describe('a sequence previewed in the viewport', () => {
  beforeEach(() => useLogStore.setState({ entries: [] }))

  // Every other viewport preview tells it there: a person and an agent (`log.read`) both read it.
  it('tells a sound it cannot play in the Output Log', async () => {
    const sequence = {
      playing: false,
      time: 0,
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      dispose: vi.fn(),
      onFinished: () => () => undefined,
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequence },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: () => () => undefined,
      markers: () => [],
      setGameView: vi.fn(),
    }
    // `as`: the members of a viewport a preview uses.
    createSequencePreview(viewport as unknown as Viewport).show({
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))
    const warn = vi.mocked(createSequenceVoices).mock.calls[0]?.[2]

    warn?.('Audio/Rain.ogg could not be played')

    expect(useLogStore.getState().entries[0]).toMatchObject({
      level: 'warn',
      text: 'Audio/Rain.ogg could not be played',
    })
  })

  it('stops playback and says why once, when the sequence cannot be made', async () => {
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: async () => {
            throw new Error('refused')
          },
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: () => () => undefined,
      markers: () => [],
      setGameView: vi.fn(),
    }
    const onFailed = vi.fn()
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as Viewport)
    const frame = {
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      playing: true,
      fromEngine: false,
      onFailed,
      onHead: vi.fn(),
      onEnd: vi.fn(),
    }
    preview.show(frame)
    await new Promise<void>(done => setTimeout(done, 50))
    preview.show(frame)
    await new Promise<void>(done => setTimeout(done, 50))

    expect(onFailed).toHaveBeenCalledOnce()
    expect(useLogStore.getState().entries.filter(one => one.text.includes('refused'))).toHaveLength(
      1,
    )
  })

  it('writes a sequence just made once at its head, even where it already stands', async () => {
    const sequence = {
      playing: false,
      time: 0,
      play: vi.fn(),
      pause: vi.fn(),
      seek: vi.fn(),
      dispose: vi.fn(),
      onFinished: () => () => undefined,
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequence },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: () => () => undefined,
      markers: () => [],
      setGameView: vi.fn(),
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as Viewport)
    preview.show({
      composed: composeSequence(emptySequence('custom', 'level'), () => null),
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))

    // The engine's sequence writes nothing when it is made: only a seek does.
    expect(sequence.seek).toHaveBeenCalledWith(0)
  })

  // A spawnable built again was destroyed while the sequence that held it still stood: letting
  // that sequence go gave back what it found to a node that was gone, and the preview failed.
  it('lets its sequence go before a spawnable that sequence holds is taken away', async () => {
    const order: string[] = []
    let made = 0
    const sequenceOf = () => {
      const name = `sequence ${++made}`
      return {
        playing: false,
        time: 0,
        play: vi.fn(),
        pause: vi.fn(),
        seek: vi.fn(),
        dispose: () => void order.push(`${name} let go`),
        onFinished: () => () => undefined,
      }
    }
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: { sequence: async () => sequenceOf() },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: (actor: Actor) => () => void order.push(`${actor.name} taken away`),
      markers: () => [],
      setGameView: vi.fn(),
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as Viewport)
    const composed = composeSequence(emptySequence('custom', 'level'), () => null)
    const frame = (spawn: Actor) => ({
      composed: { ...composed, spawns: [spawn] },
      time: 0,
      level: emptyLevel('Test'),
      lockCuts: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    const ghost = createActor('mesh', { name: 'Ghost' })
    preview.show(frame(ghost))
    await new Promise<void>(done => setTimeout(done, 50))

    preview.show(frame({ ...ghost, visible: false }))
    await new Promise<void>(done => setTimeout(done, 50))
    expect(order).toEqual(['sequence 1 let go', 'Ghost taken away'])
  })

  /**
   * A preview whose engine makes each sequence when the test says (`make`), its spawnables a ghost
   * whose template the test edits (`edit`); what is let go and taken away, in its order.
   */
  function editedGhost() {
    const order: string[] = []
    const asked: (() => void)[] = []
    let made = 0
    let built = 0
    const viewport = {
      engine: {
        camera: { perspective: () => ({}) },
        animation: {
          sequence: () =>
            new Promise(resolve =>
              asked.push(() => {
                const name = `sequence ${++made}`
                resolve({
                  playing: false,
                  time: 0,
                  play: vi.fn(),
                  pause: vi.fn(),
                  seek: vi.fn(),
                  dispose: () => void order.push(`${name} let go`),
                  onFinished: () => () => undefined,
                })
              }),
            ),
        },
      },
      world: {
        scene: {},
        camera: {},
        beforeFrame: () => () => undefined,
        invalidate: vi.fn(),
        ...still,
      },
      objectOf: () => null,
      spawnPreview: (actor: Actor) => {
        const name = `${actor.name} ${++built}`
        return () => void order.push(`${name} taken away`)
      },
      markers: () => [],
      setGameView: vi.fn(),
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as Viewport)
    const composed = composeSequence(emptySequence('custom', 'level'), () => null)
    let ghost = createActor('mesh', { name: 'Ghost' })
    const show = () =>
      preview.show({
        composed: { ...composed, spawns: [ghost] },
        time: 0,
        level: emptyLevel('Test'),
        lockCuts: false,
        playing: false,
        fromEngine: false,
        onFailed: vi.fn(),
        onHead: vi.fn(),
        onEnd: vi.fn(),
      })
    const pass = () => new Promise<void>(done => setTimeout(done, 50))
    return {
      order,
      preview,
      show,
      pass,
      edit: () => void (ghost = { ...ghost, visible: !ghost.visible }),
      /** The oldest sequence asked of the engine made, once the frame asks. */
      make: async () => {
        await pass()
        asked.shift()?.()
        await pass()
      },
    }
  }

  // A build still under way held the ghost's old node, which was destroyed as its template changed:
  // let go once it landed, that build gave back what it found to a node gone.
  it('takes an edited spawnable away only once a build that bound it is let go', async () => {
    const { order, show, pass, edit, make } = editedGhost()
    show()
    await pass()

    edit()
    show()
    await pass()
    expect(order).toEqual([])
    await make()
    expect(order).toEqual(['sequence 1 let go', 'Ghost 1 taken away'])
  })

  // Every bound actor and camera went back to its file pose until the new sequence stood: a blink
  // at each edit of a spawnable's template.
  it('plays the old sequence until the new one stands, then takes the old spawnable away', async () => {
    const { order, show, pass, edit, make } = editedGhost()
    show()
    await make()

    edit()
    show()
    await pass()
    expect(order).toEqual([])
    await make()
    expect(order).toEqual(['sequence 1 let go', 'Ghost 1 taken away'])
  })

  it('takes every spawnable away at its end, once a build it left is let go', async () => {
    const { order, preview, show, pass, make } = editedGhost()
    show()
    await pass()

    preview.end()
    expect(order).toEqual([])
    await make()
    expect(order).toEqual(['sequence 1 let go', 'Ghost 1 taken away'])
  })
})
