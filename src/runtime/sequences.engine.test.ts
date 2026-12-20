import { beforeAll, describe, expect, it, vi } from 'vitest'
import type {
  Camera,
  Object3D,
  Quaternion,
  SequenceSpec,
  SequenceView,
  Vector3,
  World,
} from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { patchedActor } from '@/model/edits'
import { createActor } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import {
  emptySequence,
  type CameraCut,
  type Sequence,
  type SequenceBinding,
} from '@/model/sequence'
import { addCut, ensureAnimTrack, putEvent, putSection } from '@/model/sequenceEdits'
import { SECOND } from '@shared/domain/time'
import type { SequencePlayerHost } from './sequencePlayer'
import { createGameSequences, type SequenceStage } from './sequences'

/**
 * The game's sequences on the engine's own sequence player — its head, its event and camera cut
 * tracks, the frame that moves them —, which is plain code and runs without a GPU: read from the
 * engine checkout, the tests skip where that checkout is not there.
 */

type EngineParts = {
  createSequence: (root: unknown, spec: SequenceSpec) => unknown
  Object3D: new () => Object3D
  advanceSequences: (scene: unknown, seconds: number) => boolean
  Camera: new (projection: 'perspective', lens?: { fov?: number }) => Camera
  Vector3: new () => Vector3
  Quaternion: new () => Quaternion
}

let parts: EngineParts | null = null

// The engine's own modules, transformed from source: a few seconds alone, past the default 10 s
// of a hook when the whole suite loads the machine: given their own time, never a timeout.
beforeAll(async () => {
  const base = '../../.engine/packages/sdk-core/src/world'
  const load = (path: string): Promise<Record<string, unknown> | null> =>
    import(/* @vite-ignore */ `${base}/${path}`).catch(() => null)
  const [tracks, object, steps, camera, vector, quaternion] = await Promise.all([
    load('sequence/sequenceTracks.ts'),
    load('object/object3d.ts'),
    load('animation/sequenceSteps.ts'),
    load('camera/camera.ts'),
    load('math/vector3.ts'),
    load('math/quaternion.ts'),
  ])
  if (!tracks || !object || !steps || !camera || !vector || !quaternion) return
  // `as`: the engine's own modules, typed by the members this test calls.
  parts = {
    createSequence: tracks.createSequence,
    Object3D: object.Object3D,
    advanceSequences: steps.advanceSequences,
    Camera: camera.Camera,
    Vector3: vector.Vector3,
    Quaternion: quaternion.Quaternion,
  } as EngineParts
}, 60_000)

/** An engine object as the cut cameras touch it: a pose read, a pose written. */
const fakeObject = (): Object3D =>
  // `as`: a stand-in carrying only the members the cut cameras touch.
  ({
    position: { set: vi.fn() },
    quaternion: { set: vi.fn() },
    updateWorldMatrix: vi.fn(),
    updateMatrixWorld: vi.fn(),
    getWorldPosition: vi.fn(),
    getWorldQuaternion: vi.fn(),
  }) as unknown as Object3D

const stage: SequenceStage = {
  lockControls: () => {},
  hideAvatar: () => {},
  hideHud: () => {},
  driveAvatar: () => {},
  pressed: () => false,
  on: () => () => {},
  loadScene: () => {},
  blendReads: () => {},
}

/** Lets the players' calls, which wait for the engine's sequence, run. */
const settle = () => new Promise<void>(done => setTimeout(done, 0))

const A = 'Sequences/A.seq.json'
const B = 'Sequences/B.seq.json'

describe('a sequence’s events on the engine’s own sequence player', () => {
  // Seen in play mode: the scene's sequences played while its scripts compiled, its world's frames
  // already running, and the intro was half over — B's cut gone — by the game's second second.
  it('plays the sequence an event says then, its cut on air, from the game’s start on', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'Cam' })
    // An intro of events alone: no track, no cut.
    const a = putEvent(
      { ...emptySequence('intro', 'lvl'), end: 8 * SECOND },
      { id: 'e1', at: SECOND, name: 'GoB', then: { kind: 'playSequence', sequence: B } },
    )
    const b = addCut(
      { ...emptySequence('custom', 'lvl'), end: 8 * SECOND },
      { id: 'cut', cameraId: cam.id, start: 0, duration: 5 * SECOND },
    )
    const intro = patchedActor(createActor('sequencePlayer', { name: 'A' }), { sequence: A })
    const scene = new engine.Object3D()
    const own = fakeObject()
    const world = { scene, camera: own }
    const emit = vi.fn()
    const log = vi.fn()
    const sequences = createGameSequences(
      [
        { path: A, sequence: a },
        { path: B, sequence: b },
      ],
      // `as`: a sequence player made above.
      { players: [intro as ActorOf<'sequencePlayer'>], avatar: null },
      stage,
      {
        // `as`: the members of the engine a sequence player reaches, its sequences the engine's.
        engine: {
          camera: { perspective: () => fakeObject() },
          animation: {
            sequence: async (root: unknown, spec: SequenceSpec) =>
              engine.createSequence(root, spec),
          },
        } as unknown as Engine,
        world: world as unknown as World,
        bound: id => (id === cam.id ? { actor: cam, object: fakeObject() } : null),
        model: () => null,
        emit,
        log,
      },
    )
    /** Frames of a tenth of a second, as the world draws them, the game stepped or not. */
    const frames = async (count: number, stepped: boolean) => {
      for (let at = 0; at < count; at += 1) {
        engine.advanceSequences(scene, 0.1)
        if (stepped) sequences.step(0.1)
        await settle()
      }
    }
    // Four seconds of the scene loading: the world draws, the game has not begun.
    await settle()
    await frames(40, false)
    expect(emit).not.toHaveBeenCalled()
    expect(world.camera).toBe(own)

    sequences.start()
    await settle()
    await frames(22, true)
    expect(log).not.toHaveBeenCalled()
    expect(emit.mock.calls.map(([event]) => event)).toEqual(['GoB'])
    expect(world.camera).not.toBe(own)
    sequences.dispose()
    expect(world.camera).toBe(own)
  })

  // Seen in play mode: A's cut and B's, each on its own engine camera, were put on the view in
  // turn twice a frame — the character re-pointed at each —, and neither showed.
  it('gives the view to the latest play asking for a cut, the earlier one’s back after it', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const { sequences, own, made, aired, log, after } = game(
      engine,
      [introOf(8, shot('cutA', cam, 0, 8)), plays(shot('cutB', cam, 0, 5))],
      intro(),
      [cam],
    )
    sequences.start()
    await settle()
    const [mine] = made
    expect(await after(0.5)).toEqual({ camera: mine, where: 'BCam' })
    // B played by A's event at 1 s: its cut has the view, at BCam.
    const onB = await after(1.7)
    expect(made).toHaveLength(2)
    expect(onB).toEqual({ camera: made[1], where: 'BCam' })
    // B over (its 5 s from about 1 s): A's cut is back, at BCam.
    expect(await after(4.8)).toEqual({ camera: mine, where: 'BCam' })
    // A over: the game's own camera.
    expect((await after(1.5)).camera).toBe(own)
    // One write per change: A's cut, B's, A's again, the game's camera.
    expect(aired).toEqual([mine, made[1], mine, own])
    expect(log).not.toHaveBeenCalled()
    sequences.dispose()
  })

  // Seen in review: A, waiting on a model that loaded once its event had begun B, was made again,
  // asked for its cut anew and, the last to ask, took the view from B for good.
  it('keeps the view on the play begun last when an earlier one is made again', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const hero = createActor('model', { name: 'Hero' })
    const loading = waitingOn(hero)
    const { sequences, made, aired, log, after } = game(
      engine,
      [walks(hero, introOf(8, shot('cutA', cam, 0, 8))), plays(shot('cutB', cam, 0, 5))],
      intro(),
      [cam, hero],
      loading.model,
    )
    sequences.start()
    await settle()
    expect((await after(1.7)).camera).toBe(made[1])
    loading.loaded()
    expect(await after(0.5)).toEqual({ camera: made[1], where: 'BCam' })
    // B over: A's cut, its camera kept by its sequence made again, is back.
    expect(made).toHaveLength(2)
    expect(await after(4.5)).toEqual({ camera: made[0], where: 'BCam' })
    expect(aired).toEqual([made[0], made[1], made[0]])
    expect(log).not.toHaveBeenCalled()
    sequences.dispose()
  })

  // Seen in review: made again alone, A gave the game's camera back while its sequence was being
  // made, the character re-pointed at it, then put its cut on air again.
  it('hands a play’s cut on to its sequence made again, the game’s camera never between', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const hero = createActor('model', { name: 'Hero' })
    const loading = waitingOn(hero)
    const alone = addCut(
      { ...emptySequence('intro', 'lvl'), end: 8 * SECOND },
      shot('cutA', cam, 0, 8),
    )
    const { sequences, made, aired, after } = game(
      engine,
      [walks(hero, alone), plays()],
      intro(),
      [cam, hero],
      loading.model,
    )
    sequences.start()
    await settle()
    expect((await after(1)).camera).toBe(made[0])
    loading.loaded()
    // Made again, A looks through the same camera: nothing more is put on air.
    expect(await after(0.5)).toEqual({ camera: made[0], where: 'ACam' })
    expect(aired).toEqual([made[0]])
    sequences.dispose()
  })

  // Seen in review: A's next shot after a gap asked for the view anew and took it from B, begun
  // after A.
  it.for([
    { between: 'after a gap', from: 3 },
    { between: 'with no gap', from: 2 },
  ])(
    'keeps the view on the play begun last when an earlier one’s next shot comes $between',
    async ({ from }, ctx) => {
      const engine = parts
      if (!engine) return ctx.skip()
      const first = createActor('camera', { name: 'ACam1' })
      const next = createActor('camera', { name: 'ACam2' })
      const cam = createActor('camera', { name: 'BCam' })
      const { sequences, made, aired, after } = game(
        engine,
        [
          introOf(8, shot('cut1', first, 0, 2), shot('cut2', next, from, 8 - from)),
          plays(shot('cutB', cam, 0, 5)),
        ],
        intro(),
        [first, next, cam],
      )
      sequences.start()
      await settle()
      // A's two cameras made with its sequence, then B's.
      expect((await after(1.7)).camera).toBe(made[2])
      expect(await after(2)).toEqual({ camera: made[2], where: 'BCam' })
      expect(aired).toEqual([made[0], made[2]])
      sequences.dispose()
    },
  )

  // Seen in review: let go together — the game stopped, a scene opened —, B gave the view back to
  // A's cut, then A to the game's camera: A's cut on air for nothing, the character re-pointed.
  it('gives the game’s camera back once when the plays are let go together', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const { sequences, own, made, aired, after } = game(
      engine,
      [introOf(8, shot('cutA', cam, 0, 8)), plays(shot('cutB', cam, 0, 5))],
      intro(),
      [cam],
    )
    sequences.start()
    await settle()
    expect((await after(2)).camera).toBe(made[1])
    const before = aired.length
    sequences.dispose()
    expect(aired.slice(before)).toEqual([own])
  })

  // Seen in review: B over, the view went back to A's cut, A held at its end; the character,
  // re-pointed at it, placed it where it stood, and only a playing sequence placed its cut camera.
  it('places a held play’s cut camera at its actor when the view comes back to it', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const { sequences, made, after } = game(
      engine,
      [introOf(3, shot('cutA', cam, 0, 3)), plays(shot('cutB', cam, 0, 5))],
      intro({ pauseAtEnd: true }),
      [cam],
    )
    sequences.start()
    await settle()
    // A held at its end, B's cut on air.
    expect((await after(3.5)).camera).toBe(made[1])
    expect(await after(3)).toEqual({ camera: made[0], where: 'BCam' })
    sequences.dispose()
  })

  it('puts a held play’s cut on air when it is played again, after the one on air', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const { sequences, made, after } = game(
      engine,
      [introOf(3, shot('cutA', cam, 0, 3)), plays(shot('cutB', cam, 0, 5))],
      intro({ pauseAtEnd: true }),
      [cam],
    )
    sequences.start()
    await settle()
    expect((await after(3.5)).camera).toBe(made[1])
    sequences.find(A)?.play()
    expect(await after(0.2)).toEqual({ camera: made[0], where: 'BCam' })
    sequences.dispose()
  })

  // Seen in review: A, held at its end on its second shot under B's cut, played again put that
  // held shot on air for a frame before its first one, the character re-pointed at each.
  it('puts a held play played again on air at its first shot, never its held one', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const first = createActor('camera', { name: 'ACam1' })
    const last = createActor('camera', { name: 'ACam2' })
    const cam = createActor('camera', { name: 'BCam' })
    const { sequences, made, aired, after } = game(
      engine,
      [
        introOf(3, shot('cut1', first, 0, 2), shot('cut2', last, 2, 1)),
        plays(shot('cutB', cam, 0, 5)),
      ],
      intro({ pauseAtEnd: true }),
      [first, last, cam],
    )
    sequences.start()
    await settle()
    // A's two cameras made with its sequence, then B's: A held on its second, B's on air.
    expect((await after(3.5)).camera).toBe(made[2])
    const before = aired.length
    sequences.find(A)?.play()
    expect(await after(0.2)).toEqual({ camera: made[0], where: 'ACam1' })
    expect(aired.slice(before)).toEqual([made[0]])
    sequences.dispose()
  })

  // Seen in review: A, stopped, then sought while B played, kept the place of its first play and
  // stayed under B's cut.
  it('puts a stopped play’s cut on air when it is sought, after the one on air', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const { sequences, made, after } = game(
      engine,
      [introOf(8, shot('cutA', cam, 0, 8)), plays(shot('cutB', cam, 0, 5))],
      intro(),
      [cam],
    )
    sequences.start()
    await settle()
    expect((await after(1.7)).camera).toBe(made[1])
    sequences.find(A)?.stop()
    sequences.find(A)?.seek(2)
    expect(await after(0.2)).toEqual({ camera: made[0], where: 'BCam' })
    sequences.dispose()
  })

  // Seen in review: made again while B's cut was on air, A let its cut camera go before its
  // sequence was made again; B over meanwhile, that camera came back on air where the character
  // had put it.
  it('keeps placing a play’s cut camera while its sequence is made again', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const hero = createActor('model', { name: 'Hero' })
    const loading = waitingOn(hero)
    const { sequences, made, aired, hold, after } = game(
      engine,
      [walks(hero, introOf(8, shot('cutA', cam, 0, 8))), plays(shot('cutB', cam, 0, 5))],
      intro(),
      [cam, hero],
      loading.model,
    )
    sequences.start()
    await settle()
    expect((await after(1.7)).camera).toBe(made[1])
    const open = hold()
    loading.loaded()
    // B over while A is being made again: A's cut back on air, at its actor.
    expect(await after(4.5)).toEqual({ camera: made[0], where: 'BCam' })
    open()
    // Made again, A looks through the same camera: nothing more is put on air.
    expect(await after(0.5)).toEqual({ camera: made[0], where: 'BCam' })
    expect(aired).toEqual([made[0], made[1], made[0]])
    sequences.dispose()
  })

  // Seen in review: let go — a scene opened — while its sequence was being made again, A kept the
  // camera its old sequence gave back, and put it on the view once the build was over, over the
  // next scene's cut.
  it('gives the camera back at once when a play is let go while being made again', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const hero = createActor('model', { name: 'Hero' })
    const loading = waitingOn(hero)
    const alone = addCut(
      { ...emptySequence('intro', 'lvl'), end: 8 * SECOND },
      shot('cutA', cam, 0, 8),
    )
    const { sequences, own, made, view, hold, after } = game(
      engine,
      [walks(hero, alone), plays()],
      intro(),
      [cam, hero],
      loading.model,
    )
    sequences.start()
    await settle()
    expect((await after(1)).camera).toBe(made[0])
    const open = hold()
    loading.loaded()
    await settle()
    sequences.dispose()
    expect(view.camera).toBe(own)
    // The next scene's cut on air, then the old build over.
    const next = fakeObject()
    view.camera = next
    open()
    await settle()
    expect(view.camera).toBe(next)
  })

  // Seen in review: game.playSequence of a sequence a script was playing gave the game's camera
  // back as it stopped the old play, the character re-pointed at it, then the new play's first
  // shot took the view a frame later.
  it('hands a play’s cut on to the play replacing it, the game’s camera never between', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const { sequences, made, aired, view, after } = game(
      engine,
      [plays(), plays(shot('cutB', cam, 0, 5))],
      intro({ when: 'script' }),
      [cam],
    )
    sequences.start()
    sequences.launch('B', {})
    await settle()
    expect((await after(0.5)).camera).toBe(made[0])
    sequences.launch('B', {})
    // Replaced, its cut stays on air until the new play's first shot takes its place.
    expect(view.camera).toBe(made[0])
    await settle()
    expect(await after(0.1)).toEqual({ camera: made[1], where: 'BCam' })
    expect(aired).toEqual([made[0], made[1]])
    sequences.dispose()
  })

  it('gives the game’s camera back once a replacing play is made with no shot at its head', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const { sequences, own, made, aired, view, after } = game(
      engine,
      [plays(), plays(shot('cutB', cam, 1, 4))],
      intro({ when: 'script' }),
      [cam],
    )
    sequences.start()
    sequences.launch('B', {})
    await settle()
    expect((await after(1.5)).camera).toBe(made[0])
    sequences.launch('B', {})
    expect(view.camera).toBe(made[0])
    await settle()
    expect(view.camera).toBe(own)
    expect((await after(1.2)).camera).toBe(made[1])
    expect(aired).toEqual([made[0], own, made[1]])
    sequences.dispose()
  })

  // Seen in review: a script's camera, put on the world while a cut was on air, stayed there over
  // the cut until its next shot.
  it('keeps a cut on air over a camera the game puts there, which comes back after the cut', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const alone = addCut(
      { ...emptySequence('intro', 'lvl'), end: 3 * SECOND },
      shot('cutA', cam, 0, 3),
    )
    const { sequences, world, made, aired, after } = game(engine, [alone, plays()], intro(), [cam])
    sequences.start()
    await settle()
    expect((await after(0.5)).camera).toBe(made[0])
    // A script's own camera, written on the world.
    const mine = fakeObject()
    world.camera = mine
    expect((await after(0.1)).camera).toBe(made[0])
    // Its end gives back the game's camera: the one the script put, not the one it read.
    expect((await after(3)).camera).toBe(mine)
    expect(aired).toEqual([made[0], made[0], mine])
    sequences.dispose()
  })
})

describe('a cut’s eases, blended by the view the game shares', () => {
  it('blends into the first shot from the game’s camera where it stands, then holds the shot', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const a = film(8, { ...shot('cutA', cam, 0, 8), easeIn: 2 * SECOND, blend: 'linear' })
    const { sequences, own, made, aired, head, after } = posedGame(
      engine,
      [a, plays()],
      [[cam, 10]],
    )
    sequences.start()
    await settle()
    const mid = await after(0.5)
    const [shotCamera, blend] = made
    expect(mid.camera).toBe(blend)
    expect(mid.x).toBeCloseTo((10 * head()) / 2)
    expect(mid.camera.fov).toBeCloseTo(30 + ((shotCamera?.fov ?? 0) - 30) * (head() / 2))
    // The game's camera moved: the blend leaves from where it stands now.
    own.position.set(-10, 0, 0)
    const moved = await after(0.1)
    expect(moved.x).toBeCloseTo(-10 + (20 * head()) / 2)
    // Over, the shot itself: one write each, and none once settled.
    expect(await after(2)).toEqual({ camera: shotCamera, x: 10 })
    await after(1)
    expect(aired).toEqual([blend, shotCamera])
    sequences.dispose()
    expect(aired.at(-1)).toBe(own)
  })

  it('blends between two shots over the later one’s ease in, from the shot before', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const first = createActor('camera', { name: 'ACam1' })
    const next = createActor('camera', { name: 'ACam2' })
    const a = film(8, shot('cut1', first, 0, 2), {
      ...shot('cut2', next, 2, 6),
      easeIn: SECOND,
      blend: 'linear',
    })
    const { sequences, made, aired, head, after } = posedGame(
      engine,
      [a, plays()],
      [
        [first, 10],
        [next, 20],
      ],
    )
    sequences.start()
    await settle()
    const [one, two] = made
    expect(await after(1.5)).toEqual({ camera: one, x: 10 })
    const mid = await after(1)
    const blend = made[2]
    expect(mid.camera).toBe(blend)
    expect(mid.x).toBeCloseTo(10 + 10 * (head() - 2))
    expect(await after(1)).toEqual({ camera: two, x: 20 })
    expect(aired).toEqual([one, blend, two])
    sequences.dispose()
  })

  it('blends back to the game’s camera over the last shot’s ease out, then gives it back', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const a = film(3, { ...shot('cutA', cam, 0, 3), easeOut: SECOND, blend: 'linear' })
    const { sequences, own, made, aired, head, after } = posedGame(
      engine,
      [a, plays()],
      [[cam, 10]],
    )
    sequences.start()
    await settle()
    const [shotCamera] = made
    expect(await after(1)).toEqual({ camera: shotCamera, x: 10 })
    const mid = await after(1.5)
    expect(mid.camera).toBe(made[1])
    expect(mid.x).toBeCloseTo(10 * (1 - (head() - 2)))
    expect(await after(1)).toEqual({ camera: own, x: 0 })
    expect(aired).toEqual([shotCamera, made[1], own])
    sequences.dispose()
  })

  it('holds a short shot’s eases together to its length: the shot alone where they meet', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const first = createActor('camera', { name: 'ACam1' })
    const next = createActor('camera', { name: 'ACam2' })
    // A shot of a second, easing in and out over three quarters of a second each.
    const a = film(4, shot('cut1', first, 0, 2), {
      ...shot('cut2', next, 2, 1),
      easeIn: 0.75 * SECOND,
      easeOut: 0.75 * SECOND,
      blend: 'linear',
    })
    const { sequences, head, after } = posedGame(
      engine,
      [a, plays()],
      [
        [first, 10],
        [next, 20],
      ],
    )
    sequences.start()
    await settle()
    // In from the shot before over its whole ease in; out to the game's camera over what it leaves.
    const into = await after(2.7)
    expect(into.x).toBeCloseTo(10 + 10 * ((head() - 2) / 0.75))
    const out = await after(0.2)
    expect(out.x).toBeCloseTo(20 * (1 - (head() - 2.75) / 0.25))
    sequences.dispose()
  })

  it('blends a cut begun under another play from where that play’s camera stands now', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const first = createActor('camera', { name: 'ACam' })
    const next = createActor('camera', { name: 'BCam' })
    const a = film(8, shot('cutA', first, 0, 8))
    const b = plays({ ...shot('cutB', next, 0, 5), easeIn: 2 * SECOND, blend: 'linear' })
    const { sequences, made, nodes, after } = posedGame(
      engine,
      [a, b],
      [
        [first, 10],
        [next, 20],
      ],
    )
    sequences.start()
    await settle()
    expect(await after(0.5)).toEqual({ camera: made[0], x: 10 })
    const played = sequences.launch('B', {})
    await settle()
    await after(0.5)
    // A's camera actor moves while B's blend, not A's cut, is on air.
    nodes.get(first.id)?.object.position.set(30, 0, 0)
    const mid = await after(0.1)
    expect(mid.x).toBeCloseTo(30 - 10 * ((played?.time ?? 0) / 2))
    sequences.dispose()
  })

  it('gives the game’s camera back at once when a play is stopped during a blend', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const a = film(8, { ...shot('cutA', cam, 0, 8), easeIn: 2 * SECOND })
    const { sequences, world, own, made, aired, after } = posedGame(
      engine,
      [a, plays()],
      [[cam, 10]],
    )
    sequences.start()
    await settle()
    expect((await after(0.5)).camera).toBe(made[1])
    sequences.find(A)?.stop()
    await settle()
    expect(world.camera).toBe(own)
    await after(0.5)
    expect(aired).toEqual([made[1], own])
    sequences.dispose()
  })

  // The play replacing it eases in from the game's camera again: the old one's shot, never shown
  // while the blend ran, is not put on air for the frames the new one is made.
  it('holds a blend replaced by a new play until that play eases in afresh', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'BCam' })
    const b = plays({ ...shot('cutB', cam, 0, 5), easeIn: 2 * SECOND })
    const { sequences, world, own, made, aired, after } = posedGame(
      engine,
      [plays(), b],
      [[cam, 10]],
      intro({ when: 'script' }),
    )
    sequences.start()
    sequences.launch('B', {})
    await settle()
    const mid = await after(0.5)
    // The shot's camera made with its sequence, then the blend's.
    const blend = made[1]
    expect(mid.camera).toBe(blend)
    sequences.launch('B', {})
    sequences.step(0.1)
    expect(world.camera).toBe(blend)
    expect(world.camera.position.x).toBeCloseTo(mid.x)
    await settle()
    expect(world.camera).toBe(own)
    expect((await after(0.5)).camera).toBe(blend)
    expect(aired).toEqual([blend, own, blend])
    sequences.dispose()
  })
})

describe('a sequence’s camera aimed at another of its bindings', () => {
  /** `sequence` binding `camera`, aimed as `aim` says at the binding `target` of `actor`. */
  const aimed = (
    sequence: Sequence,
    camera: Actor,
    target: Actor,
    aim: Pick<SequenceBinding, 'lookAt' | 'follow'>,
    player = false,
  ): Sequence => ({
    ...sequence,
    bindings: [
      { id: 'camera', actorId: camera.id, name: camera.name, tracks: [], ...aim },
      {
        id: 'target',
        actorId: target.id,
        name: target.name,
        tracks: [],
        ...(player ? { player } : {}),
      },
    ],
  })

  /** The way `camera` looks, in the world: its −z. */
  const ahead = (engine: EngineParts, camera: Camera) =>
    new engine.Vector3().set(0, 0, -1).applyQuaternion(camera.quaternion)

  // An enemy walking along x: the shot stays 2 m above and 5 m behind it, looking at its chest.
  it('follows a moving target frame by frame, and keeps it in frame from there', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const enemy = createActor('mesh', { name: 'Enemy' })
    const a = aimed(film(8, shot('cutA', cam, 0, 8)), cam, enemy, {
      lookAt: { bindingId: 'target', offset: [0, 1, 0] },
      follow: { bindingId: 'target', offset: [0, 2, 5] },
    })
    let walked = 0
    const { sequences, nodes, after } = posedGame(
      engine,
      [a, plays()],
      [
        [cam, 10],
        [enemy, 0],
      ],
      intro(),
      { frame: () => nodes.get(enemy.id)?.object.position.set(walked, 0, 0) },
    )
    sequences.start()
    await settle()
    for (const step of [1, 2, 3]) {
      walked = step
      const { camera } = await after(0.1)
      expect(camera.position.toArray()).toEqual([step, 2, 5])
      const seen = ahead(engine, camera)
      // From (x, 2, 5) to (x, 1, 0): down 1, ahead 5.
      expect(seen.x).toBeCloseTo(0)
      expect(seen.y / seen.z).toBeCloseTo(1 / 5)
    }
    sequences.dispose()
  })

  it('looks at the player’s avatar through the Player binding, and as keyed without an avatar', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const standIn = createActor('mesh', { name: 'Hero' })
    const start = createActor('playerStart')
    const a = aimed(
      film(8, shot('cutA', cam, 0, 8)),
      cam,
      standIn,
      { lookAt: { bindingId: 'target' } },
      true,
    )
    const placed: [Actor, number][] = [
      [cam, 10],
      [standIn, 30],
      [start, -20],
    ]
    const played = posedGame(engine, [a, plays()], placed, intro(), { avatar: start.id })
    played.sequences.start()
    await settle()
    const seen = ahead(engine, (await played.after(0.1)).camera)
    expect(seen.x).toBeCloseTo(-1)
    played.sequences.dispose()

    const alone = posedGame(engine, [a, plays()], placed)
    alone.sequences.start()
    await settle()
    const keyed = ahead(engine, (await alone.after(0.1)).camera)
    expect(keyed.x).toBeCloseTo(0)
    expect(keyed.z).toBeCloseTo(-1)
    alone.sequences.dispose()
  })

  // Speed 2, a frame of 0.1 s: a fifth of the way at each frame.
  it('turns to a target that jumped at its speed, a share of the way each frame', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const enemy = createActor('mesh', { name: 'Enemy' })
    const a = aimed(film(8, shot('cutA', cam, 0, 8)), cam, enemy, {
      lookAt: { bindingId: 'target', speed: 2 },
    })
    const { sequences, nodes, after } = posedGame(
      engine,
      [a, plays()],
      [
        [cam, 10],
        [enemy, 0],
      ],
    )
    sequences.start()
    await settle()
    // Turned to it at once at its first frame.
    expect(ahead(engine, (await after(0.1)).camera).x).toBeCloseTo(-1)
    nodes.get(enemy.id)?.object.position.set(10, 0, -10)
    const wanted = new engine.Camera('perspective')
    wanted.position.set(10, 0, 0)
    wanted.lookAt(10, 0, -10)
    const { camera } = await after(0.1)
    expect(camera.quaternion.angleTo(wanted.quaternion)).toBeCloseTo(0.8 * (Math.PI / 2))
    const later = await after(0.1)
    expect(later.camera.quaternion.angleTo(wanted.quaternion)).toBeCloseTo(0.64 * (Math.PI / 2))
    sequences.dispose()
  })

  // The player walks on while the first shot eases in from his camera, and while the last eases
  // back to it: the blend leaves from and lands on a camera that keeps following him.
  it('tells the rig while a blend reads the game’s camera, which it then keeps stepping', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const cam = createActor('camera', { name: 'ACam' })
    const a = film(4, {
      ...shot('cutA', cam, 0, 4),
      easeIn: SECOND,
      easeOut: SECOND,
      blend: 'linear',
    })
    const told: (Camera | null)[] = []
    let read: Camera | null = null
    let own: Camera | null = null
    const played = posedGame(engine, [a, plays()], [[cam, 10]], intro(), {
      reads: camera => {
        told.push(camera)
        read = camera
      },
      // The rig: the game's camera walks 1 m a frame while it is on air or a blend reads it.
      frame: () => {
        if (own && (read === own || played.world.camera === own)) own.position.x += 1
      },
    })
    own = played.own
    const { sequences, made, head, after } = played
    sequences.start()
    await settle()
    const mid = await after(0.5)
    expect(told).toEqual([own])
    expect(mid.camera).toBe(made[1])
    // Halfway: halfway from where the walking camera stands now, never from where it stood.
    expect(mid.x).toBeCloseTo(played.own.position.x + (10 - played.own.position.x) * head())
    expect(played.own.position.x).toBeGreaterThan(3)
    await after(1)
    expect(told).toEqual([own, null])
    const frozen = played.own.position.x
    await after(1)
    // Under the shot alone, the game's camera stands still.
    expect(played.own.position.x).toBe(frozen)
    const out = await after(1)
    expect(told).toEqual([own, null, own])
    expect(played.own.position.x).toBeGreaterThan(frozen)
    expect(out.x).toBeCloseTo(10 + (played.own.position.x - 10) * (head() - 3))
    await after(1)
    expect(played.world.camera).toBe(own)
    expect(told).toEqual([own, null, own, null])
    sequences.dispose()
  })
})

/** A cut of `seconds` from `start` on `camera`. */
const shot = (id: string, camera: Actor, start: number, seconds: number): CameraCut => ({
  id,
  cameraId: camera.id,
  start: start * SECOND,
  duration: seconds * SECOND,
})

/** A's sequence: `seconds` long, B played by its event at 1 s, on these cuts. */
const introOf = (seconds: number, ...cuts: CameraCut[]): Sequence =>
  cuts.reduce(
    (sequence, cut) => addCut(sequence, cut),
    putEvent(
      { ...emptySequence('intro', 'lvl'), end: seconds * SECOND },
      { id: 'e1', at: SECOND, name: 'GoB', then: { kind: 'playSequence', sequence: B } },
    ),
  )

/** A sequence of `seconds` on these cuts, nothing else. */
const film = (seconds: number, ...cuts: CameraCut[]): Sequence =>
  cuts.reduce((sequence, cut) => addCut(sequence, cut), {
    ...emptySequence('intro', 'lvl'),
    end: seconds * SECOND,
  })

/** B's sequence: 8 s on these cuts. */
const plays = (...cuts: CameraCut[]): Sequence =>
  cuts.reduce((sequence, cut) => addCut(sequence, cut), {
    ...emptySequence('custom', 'lvl'),
    end: 8 * SECOND,
  })

/** The scene's sequence player of A, with these settings. */
const intro = (settings: Partial<ActorOf<'sequencePlayer'>> = {}) =>
  // `as`: a sequence player made here.
  patchedActor(createActor('sequencePlayer', { name: 'A' }), {
    sequence: A,
    ...settings,
  }) as ActorOf<'sequencePlayer'>

/** A fresh id for each track and lane a test adds. */
const ids = (() => {
  let serial = 0
  return () => `id${++serial}`
})()

/** `sequence` with `hero` playing its walk over the first second: a model's animation. */
function walks(hero: Actor, sequence: Sequence): Sequence {
  const walk = ensureAnimTrack(sequence, hero, ids)
  return putSection(walk.sequence, walk.trackId, walk.laneId, {
    id: 'walk',
    clip: 'Walk',
    start: 0,
    duration: SECOND,
    offset: 0,
    playRate: 1,
    loop: true,
    fadeIn: 0,
    fadeOut: 0,
  })
}

/** `hero`'s model, still loading: what a sequence waits on, and the call that says it has loaded. */
function waitingOn(hero: Actor) {
  let told: () => void = () => undefined
  const model: SequencePlayerHost['model'] = id =>
    id === hero.id
      ? {
          tracks: () => null,
          onBound: loaded => {
            told = loaded
            return () => undefined
          },
        }
      : null
  return { model, loaded: () => told() }
}

/** Where a camera stands, as the cut cameras and the character write it. */
type Placed = { where?: string }

/**
 * A game of A and B on the engine's sequence player, `player` playing A, its view as the world's:
 * the character, re-pointed at the camera put on air, places it where it placed the last
 * (`controls.follow`); a cut camera stands where its actor does, named by the actor.
 */
function game(
  engine: EngineParts,
  [a, b]: [Sequence, Sequence],
  player: ActorOf<'sequencePlayer'>,
  actors: Actor[],
  model: SequencePlayerHost['model'] = () => null,
) {
  const scene = new engine.Object3D()
  const own = fakeObject()
  const world = { scene, camera: own }
  /** The cameras the cuts made, in order. */
  const made: Object3D[] = []
  /** Each camera put on air, in order. */
  const aired: Object3D[] = []
  const view = {
    get camera() {
      return world.camera
    },
    set camera(next: Object3D) {
      aired.push(next)
      world.camera = next
      // `as`: the fake camera's position records who placed it last.
      ;(next.position as Placed).where = 'hero'
    },
  }
  /** Each actor's node: a cut camera is placed where it stands. */
  const nodes = new Map(
    actors.map(actor => {
      const object = {
        ...fakeObject(),
        getWorldPosition: (out: Placed) => {
          out.where = actor.name
          return out
        },
      }
      // `as`: a stand-in node carrying the members the cut cameras read.
      return [actor.id, { actor, object: object as unknown as Object3D }]
    }),
  )
  const log = vi.fn()
  /** What the engine's sequences being made wait for (`hold`); none, they are made at once. */
  let gate: Promise<void> | null = null
  const sequences = createGameSequences(
    [
      { path: A, sequence: a },
      { path: B, sequence: b },
    ],
    { players: [player], avatar: null },
    stage,
    {
      // `as`: the members of the engine a sequence player reaches, its sequences the engine's.
      engine: {
        camera: {
          perspective: () => {
            const camera = fakeObject()
            made.push(camera)
            return camera
          },
        },
        animation: {
          sequence: async (root: unknown, spec: SequenceSpec) => {
            if (gate) await gate
            return engine.createSequence(root, spec)
          },
        },
      } as unknown as Engine,
      world: world as unknown as World,
      // `as`: the fake view stands for the world's, its camera the fakes' objects.
      view: view as unknown as SequenceView,
      bound: id => nodes.get(id) ?? null,
      model,
      emit: vi.fn(),
      log,
    },
  )
  /** The camera on air, and where it stands, after `seconds` more of the game. */
  const after = async (seconds: number) => {
    for (let at = 0; at < Math.round(seconds * 10); at += 1) {
      engine.advanceSequences(scene, 0.1)
      sequences.step(0.1)
      await settle()
    }
    // `as`: the fake camera's position records who placed it last.
    return { camera: world.camera, where: (world.camera.position as Placed).where }
  }
  /** The engine's sequences made from now on wait until the call it answers lets them through. */
  const hold = () => {
    let open: () => void = () => undefined
    gate = new Promise<void>(done => (open = done))
    return () => {
      gate = null
      open()
    }
  }
  return { sequences, world, own, made, aired, log, view, hold, after }
}

/** What else a posed game holds: the avatar, the rig's frame, what hears a blend read a camera. */
type Posing = {
  /** The actor the player plays, which a Player binding drives; none by default. */
  avatar?: string
  /** Each frame after the engine's, before the game's sequences step: the rig, the scripts. */
  frame?: () => void
  reads?: (camera: Camera | null) => void
}

/**
 * A game of A and B as `game` plays it, on the engine's own cameras and nodes: each actor stands at
 * its `x`, the game's camera at 0 with a field of 30° — where the camera on air stands says which
 * it is, or how far a blend between two has gone.
 */
function posedGame(
  engine: EngineParts,
  [a, b]: [Sequence, Sequence],
  placed: readonly (readonly [Actor, number])[],
  player: ActorOf<'sequencePlayer'> = intro(),
  { avatar, frame = () => {}, reads = () => {} }: Posing = {},
) {
  const scene = new engine.Object3D()
  const own = new engine.Camera('perspective', { fov: 30 })
  const world = { scene, camera: own }
  /** The cameras made — the cuts' as each sequence is made, the blend's at its first blend. */
  const made: Camera[] = []
  /** Each camera put on air, in order. */
  const aired: Camera[] = []
  const view = {
    get camera() {
      return world.camera
    },
    set camera(next: Camera) {
      aired.push(next)
      world.camera = next
    },
  }
  const nodes = new Map(
    placed.map(([actor, x]) => {
      const object = new engine.Object3D()
      object.position.set(x, 0, 0)
      return [actor.id, { actor, object }]
    }),
  )
  const sequences = createGameSequences(
    [
      { path: A, sequence: a },
      { path: B, sequence: b },
    ],
    { players: [player], avatar: avatar ? { id: avatar, frameOf: () => null } : null },
    { ...stage, blendReads: reads },
    {
      // `as`: the members of the engine a sequence player and the view's blend reach.
      engine: {
        camera: {
          perspective: (lens?: { fov?: number }) => {
            const camera = new engine.Camera('perspective', lens)
            made.push(camera)
            return camera
          },
        },
        math: { vector3: () => new engine.Vector3(), quaternion: () => new engine.Quaternion() },
        animation: {
          sequence: async (root: unknown, spec: SequenceSpec) => engine.createSequence(root, spec),
        },
      } as unknown as Engine,
      // `as`: the world's scene and camera, which the sequences reach.
      world: world as unknown as World,
      view,
      bound: id => nodes.get(id) ?? null,
      model: () => null,
      emit: vi.fn(),
      log: vi.fn(),
    },
  )
  /** The camera on air, and where it stands, after `seconds` more of the game. */
  const after = async (seconds: number) => {
    for (let at = 0; at < Math.round(seconds * 10); at += 1) {
      engine.advanceSequences(scene, 0.1)
      frame()
      sequences.step(0.1)
      await settle()
    }
    return { camera: world.camera, x: world.camera.position.x }
  }
  /** Seconds into A's range its head stands at, else B's. */
  const head = () => (sequences.find(A)?.playing ? sequences.find(A) : sequences.find(B))?.time ?? 0
  return { sequences, world, own, made, aired, nodes, head, after }
}
