import { describe, expect, it } from 'vitest'
import type { Clip, Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { animationGraphOf } from '@shared/domain/animationGraph'
import { createModelAnimator, passedNotify, type ModelAnimatorDeps } from './modelAnimator'
import type { ClipSource } from '@shared/domain/sceneModel'
import { libraryWalk } from './motion-fixtures'
import { createModelClips, type LoadedModelLike, type MotionLibrary } from './modelClips'

/** Just what the animator asks of the engine: a mixer of actions, and clips. */
function fakeEngine() {
  const actions: { clip: Clip; playingNow: boolean; weight: number; time: number }[] = []
  const engine = {
    animation: {
      createMixer: () => ({
        clipAction: (clip: Clip) => {
          const action = {
            clip,
            playingNow: false,
            weight: 1,
            time: 0,
            timeScale: 1,
            loop: 'repeat',
            play() {
              action.playingNow = true
            },
            stop() {
              action.playingNow = false
            },
          }
          actions.push(action)
          return action
        },
        stopAll: () => actions.forEach(action => (action.playingNow = false)),
      }),
      clip: (name: string, duration: number) => ({ name, duration, tracks: [] }),
    },
  }
  return { engine: engine as unknown as Engine, actions } // the two members the animator reads
}

const clip = (name: string, duration: number): Clip => ({ name, duration, tracks: [] })

/** A group holding a loaded model with its own clips. */
function loaded(): Object3D {
  const model = { name: '', children: [], animations: [clip('Walk', 1), clip('Run', 0.5)] }
  return { children: [model] } as unknown as Object3D // the one field `loadedIn` walks
}

const noLibrary: MotionLibrary = {
  asset: () => Promise.reject(new Error('no file')),
  bundled: () => Promise.reject(new Error('no file')),
}

function setup(patch: Partial<ActorOf<'model'>>, graph?: unknown) {
  const base = createActor('model', { name: 'Hero' })
  if (base.kind !== 'model') throw new Error('a model actor')
  const actor: ActorOf<'model'> = {
    ...base,
    source: 'Models/Hero/native/full/manifest.json',
    ...patch,
  }
  const heard: [string, Record<string, unknown>][] = []
  const { engine, actions } = fakeEngine()
  const deps: ModelAnimatorDeps = {
    engine,
    library: noLibrary,
    readGraph: async () => animationGraphOf(graph),
    warn: () => {},
    emit: (event, data) => heard.push([event, data]),
  }
  return { animator: createModelAnimator(actor, loaded(), deps), heard, actions }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('a model playing one clip', () => {
  it('plays it from its start position at its rate, and tells its notifies', async () => {
    const { animator, heard } = setup({
      animation: {
        mode: 'asset',
        clip: 'Walk',
        playRate: 2,
        start: 0.1,
        notifies: [{ clip: 'Walk', at: 0.5, name: 'Footstep' }],
      },
    })
    animator.step(0, null)
    await settle()
    animator.step(0.25, null)
    expect(animator.shown()).toEqual([{ key: 'Walk', time: 0.6, weight: 1 }])
    expect(heard).toEqual([
      ['Footstep', { actor: 'Hero', clip: 'Walk' }],
      ['AnimationEvent', { actor: 'Hero', clip: 'Walk', event: 'Footstep' }],
    ])
  })

  it('holds the pose of its start position when it does not play', async () => {
    const { animator } = setup({
      animation: { mode: 'asset', clip: 'Walk', playing: false, start: 0.4 },
    })
    animator.step(0, null)
    await settle()
    animator.step(1, null)
    expect(animator.shown()).toEqual([{ key: 'Walk', time: 0.4, weight: 1 }])
  })

  it('cross-fades into another clip a script asks for, and answers what plays', async () => {
    const { animator } = setup({ animation: { mode: 'asset', clip: 'Walk' } })
    animator.step(0, null)
    await settle()
    animator.control.crossfade('Run', 0.2)
    await settle()
    animator.step(0.1, null)
    expect(animator.shown().map(pose => [pose.key, pose.weight])).toEqual([
      ['Walk', 0.5],
      ['Run', 0.5],
    ])
    expect(animator.control.state).toBe('Run')
    expect(animator.control.clips).toEqual(['Walk', 'Run'])
  })

  it('stops, and holds still when paused', async () => {
    const { animator } = setup({ animation: { mode: 'asset', clip: 'Walk' } })
    animator.step(0, null)
    await settle()
    animator.control.pause()
    animator.step(0.3, null)
    expect(animator.control.time).toBe(0)
    animator.control.stop()
    animator.step(0.1, null)
    expect(animator.shown()).toEqual([])
    expect(animator.control.playing).toBe(false)
  })
})

describe('a model playing a graph', () => {
  const graph = {
    version: 1,
    id: 'moves',
    parameters: [{ id: 'dancing', kind: 'boolean' }],
    layers: [
      {
        id: 'base',
        initial: 'walk',
        states: [
          { id: 'walk', source: { kind: 'embedded', name: 'Walk' } },
          { id: 'run', source: { kind: 'embedded', name: 'Run' } },
        ],
        transitions: [
          { from: 'walk', to: 'run', when: [{ param: 'dancing', op: '==', value: true }] },
        ],
      },
    ],
  }

  it('follows its own parameters, which a script sets, and a state a script forces', async () => {
    const { animator } = setup(
      { animator: { graph: 'Animations/moves.anim.json', body: '' } },
      graph,
    )
    animator.step(0, null)
    await settle()
    await settle()
    animator.step(0.1, null)
    expect(animator.control.state).toBe('walk')
    animator.control.set('dancing', true)
    animator.step(0.1, null)
    expect(animator.control.state).toBe('run')
    animator.control.set('dancing', false)
    animator.control.play('walk')
    animator.step(0.1, null)
    expect(animator.control.state).toBe('walk')
  })
})

describe("a Level Sequence's track over a model", () => {
  const walk = {
    id: 'walk',
    clip: 'Run',
    start: 0,
    duration: 1_000_000,
    offset: 0,
    playRate: 1,
    loop: true,
    fadeIn: 500_000,
    fadeOut: 0,
  }

  it("blends its section in over the model's own clip, and lets go of it", async () => {
    const { animator } = setup({ animation: { mode: 'asset', clip: 'Walk' } })
    animator.step(0, null)
    await settle()
    animator.sequence({ lanes: [{ id: 'l', sections: [walk] }], time: 250_000 })
    await settle()
    animator.step(0, null)
    expect(animator.shown()).toEqual([
      { key: 'Walk', time: 0, weight: 0.5 },
      { key: 'Run', time: 0.25, weight: 0.5 },
    ])
    animator.sequence(null)
    animator.step(0, null)
    expect(animator.shown()).toEqual([{ key: 'Walk', time: 0, weight: 1 }])
  })

  it('shows one clip twice at once on two engine actions', async () => {
    const { animator, actions } = setup({ animation: { mode: 'asset', clip: 'Run' } })
    animator.step(0, null)
    await settle()
    animator.sequence({ lanes: [{ id: 'l', sections: [{ ...walk, fadeIn: 0 }] }], time: 0 })
    animator.step(0, null)
    animator.sequence({ lanes: [{ id: 'l', sections: [walk] }], time: 250_000 })
    animator.step(0, null)
    const playing = actions.filter(action => action.playingNow)
    expect(playing).toHaveLength(2)
    expect(new Set(playing.map(action => action.clip))).toHaveProperty('size', 2)
  })
})

describe("a motion file's own notifies", () => {
  it('are heard as the clip passes them, round its loop, and never on a jump', () => {
    expect(passedNotify(0.2, 0.3, 0.25, 1, 0.1)).toBe(true)
    expect(passedNotify(0.95, 0.05, 0, 1, 0.1)).toBe(true)
    expect(passedNotify(0.1, 0.9, 0.5, 1, 0.1)).toBe(false)
    expect(passedNotify(undefined, 0.05, 0, 1, 0.1)).toBe(true)
    expect(passedNotify(undefined, 0.6, 0.5, 1, 0.1)).toBe(false)
  })

  it("go on the game's bus while the model plays the file's clip", async () => {
    const walk = libraryWalk()
    const clip = walk.clips[0]
    if (!clip) throw new Error('the fixture holds a clip')
    const motion = {
      ...walk,
      clips: [{ ...clip, notifies: [{ id: 'n', name: 'Step', time: 0.25 }] }],
    }
    const base = createActor('model', { name: 'Hero' })
    if (base.kind !== 'model') throw new Error('a model actor')
    const actor: ActorOf<'model'> = {
      ...base,
      source: 'Models/Hero/native/full/manifest.json',
      animation: { mode: 'asset', clip: 'Animations/Walk.glb' },
    }
    const heard: string[] = []
    const animator = createModelAnimator(actor, loaded(), {
      engine: fakeEngine().engine,
      library: { asset: async () => motion, bundled: async () => motion },
      readGraph: async () => animationGraphOf({}),
      warn: () => {},
      emit: event => heard.push(event),
    })
    animator.step(0, null)
    await settle()
    animator.step(0.2, null)
    expect(heard).toEqual([])
    animator.step(0.1, null)
    expect(heard).toEqual(['Step', 'AnimationEvent'])
  })
})

describe('the clips of a model', () => {
  it('reads a motion file again once it failed: it may have been written meanwhile', async () => {
    let reads = 0
    const library: MotionLibrary = {
      asset: async () => {
        if (++reads === 1) throw new Error('not written yet')
        return libraryWalk()
      },
      bundled: () => Promise.reject(new Error('no file')),
    }
    const warned: string[] = []
    const [model] = loaded().children
    if (!model) throw new Error('a loaded model')
    // The fixture's model: a node with its own clips, what `createModelClips` reads.
    const clips = createModelClips(fakeEngine().engine, model as LoadedModelLike, library, text =>
      warned.push(text),
    )
    const source: ClipSource = { kind: 'asset', assetId: 'Animations/Walk.glb', name: 'Walk' }
    expect(await clips.resolve(source)).toBeNull()
    expect(warned).toHaveLength(1)
    expect((await clips.resolve(source))?.duration).toBe(1)
    expect(reads).toBe(2)
  })
})
