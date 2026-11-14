// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { Camera, Object3D, SequenceSpec, World } from 'trillion3d'
import { SECOND } from '@shared/domain/time'
import type { Engine } from '@/engine/loadEngine'
import type { BorrowedViewport } from '@/engine/viewport'
import { at, emptyLevel, lightActor, meshActor } from '@/model/factory'
import type { Actor, Level, Vec3 } from '@/model/level'
import {
  appliesTo,
  CAMERA_FOV,
  LIGHT_INTENSITY,
  Sequence,
  SEQUENCE_TEMPLATES,
  trackKey,
  type SequenceTrack,
} from '@/model/sequence'
import { sequenceOf } from '@/model/sequenceFile'
import { composedTransform } from '@/model/transforms'
import { lensOf } from '@/runtime/lens'
// The engine loaded: a cine camera's lens is worked out on the engine's own.
import '@/testing/engine-fixtures'
import { composeSequence } from '@/runtime/sequenceCompose'
import { valueAt } from '@/runtime/sequenceCurve'
import { createSequencePlayer } from '@/runtime/sequencePlayer'
import { camera, group } from '@/templates/build'
import type { EngineSchema } from '@/engine/engineSchema'
import schemaText from '../../../../public/engine/schema.json?raw'
import { skippedBecause } from '../keyableFields'
import { createSequencePreview } from '../sequencePreview'
import { quatOf, rotated } from '@/model/transforms'
import { forwardOf, lookAt, lookOf } from './pose'
import type { SequencePlayerSettings } from '@/model/sequencePlayer'
import { presetSequence, SEQUENCE_FAMILIES, SEQUENCE_PRESETS, SequencePreset } from '.'

const scene = (actors: Actor[]): Level => ({ ...emptyLevel('Test'), actors })

/** The sequence a preset makes for `level`, `selection` selected. */
const templateSequence = (
  preset: SequencePreset,
  level: Level | null,
  selection: readonly string[],
): Sequence => presetSequence(preset, { level, selection }).sequence

const mainCamera = () => camera('Main', { position: [0, 2, 6], rotation: [-15, 0, 0] })
/** The main camera with a cine lens: its field follows from its focal length, its fov aside. */
const cineCamera = () => ({ ...mainCamera(), cine: { focalLength: 50 } })
const lamp = () => lightActor('point', 'Lamp')
const prop = () => meshActor('box', 'Crate', at([0, 0.5, 0]))

type Stage = { name: string; level: Level | null; selection: readonly string[] }

function stages(): Stage[] {
  const selected = prop()
  return [
    { name: 'no scene at all', level: null, selection: [] },
    { name: 'an empty scene', level: scene([]), selection: [] },
    {
      name: 'a scene with a camera and a light',
      level: scene([mainCamera(), lamp()]),
      selection: [],
    },
    {
      name: 'a scene with a selected mesh',
      level: scene([mainCamera(), lamp(), selected]),
      selection: [selected.id],
    },
    {
      name: 'a scene with a cine camera and a selected mesh',
      level: scene([cineCamera(), lamp(), selected]),
      selection: [selected.id],
    },
  ]
}

const allKeys = (sequence: Sequence) =>
  sequence.bindings.flatMap(binding =>
    binding.tracks.flatMap(track =>
      track.channels.flatMap(channel => channel.keys.map(key => ({ track, key }))),
    ),
  )

const actorOf = (sequence: Sequence, level: Level | null, id: string): Actor | undefined =>
  level?.actors.find(actor => actor.id === id) ??
  sequence.bindings.find(binding => binding.actorId === id)?.spawn

/** Everything a sequence says, ids aside, and how it is played: two saying the same are one. */
const contentOf = (sequence: Sequence, player?: SequencePlayerSettings): string =>
  JSON.stringify({
    end: sequence.end,
    player,
    events: sequence.events.map(({ at: time, name }) => [time, name]),
    tracks: sequence.bindings.map(binding =>
      binding.tracks.map(track => [
        trackKey(track),
        track.channels.map(channel =>
          channel.keys.map(key => [key.time, key.value, key.interpolation]),
        ),
      ]),
    ),
  })

describe('the families of the sequence library', () => {
  it('open on the five essentials, in their order', () => {
    expect(SEQUENCE_FAMILIES[0]).toEqual({ id: 'essentials', templates: SEQUENCE_TEMPLATES })
  })

  it('list every preset once', () => {
    const listed = SEQUENCE_FAMILIES.flatMap(family => family.templates)
    expect(new Set(listed).size).toBe(listed.length)
    expect([...listed].sort()).toEqual([...SEQUENCE_PRESETS].sort())
    expect(SequencePreset.options).toEqual(SEQUENCE_PRESETS)
  })

  it('offer ninety starting points at the least', () => {
    expect(SEQUENCE_PRESETS.length).toBeGreaterThanOrEqual(90)
  })

  it('never say the same thing twice', () => {
    const first = stages()[3]
    if (!first) throw new Error('no stage')
    const contents = new Map<string, string>()
    for (const preset of SEQUENCE_PRESETS) {
      const made = presetSequence(preset, { level: first.level, selection: first.selection })
      const content = contentOf(made.sequence, made.player)
      const twin = contents.get(content)
      // ADS's five open bare: what tells them apart is what they were made for.
      if (twin && !SEQUENCE_TEMPLATES.some(id => id === preset))
        throw new Error(`${preset} is the same as ${twin}`)
      contents.set(content, preset)
    }
  })
})

// The reference's cine camera zooms by its Current Focal Length: its field follows from it.
describe('the lens moves on a cine camera', () => {
  const cine = cineCamera()
  const level = scene([cine, prop()])
  /** The focal lengths `preset` keys on the camera, which keys no field of view. */
  const focalKeys = (preset: SequencePreset) => {
    const { tracks = [] } =
      templateSequence(preset, level, []).bindings.find(one => one.actorId === cine.id) ?? {}
    expect(tracks.map(trackKey), preset).not.toContain(trackKey(CAMERA_FOV))
    const lens = tracks.find(track => trackKey(track) === 'camera.focalLength')
    return lens?.channels[0]?.keys.map(key => key.value) ?? []
  }

  it('zoom through its focal length, from the one it has', () => {
    const zoomed = focalKeys('zoomIn')
    expect(zoomed[0]).toBe(50)
    // Half the field it draws, by a longer lens.
    const narrowed = lensOf({ ...cine, cine: { focalLength: zoomed.at(-1) ?? 0 } }).fov
    expect(narrowed).toBeCloseTo(lensOf(cine).fov * 0.5, 4)
    const lensMoves: SequencePreset[] = ['dollyZoomIn', 'crashZoom', 'sniperZoom', 'pushIn']
    for (const preset of lensMoves) expect(focalKeys(preset).length, preset).toBeGreaterThan(1)
  })
})

describe.each(stages())('every preset, built for $name', ({ level, selection }) => {
  const built = SEQUENCE_PRESETS.map(preset => ({
    preset,
    sequence: templateSequence(preset, level, selection),
  }))

  it('is sound under the schema, and for that scene', () => {
    for (const { sequence } of built) {
      expect(Sequence.parse(sequence)).toEqual(sequence)
      expect(sequence.levelId).toBe(level?.id ?? null)
    }
  })

  it('cuts only to a camera the scene holds or the sequence carries, inside its range', () => {
    for (const { preset, sequence } of built) {
      const cuts = [...sequence.cuts].sort((one, other) => one.start - other.start)
      cuts.forEach((cut, index) => {
        expect(actorOf(sequence, level, cut.cameraId)?.kind, preset).toBe('camera')
        expect(cut.start + cut.duration, preset).toBeLessThanOrEqual(sequence.end)
        const next = cuts[index + 1]
        if (next) expect(cut.start + cut.duration, preset).toBeLessThanOrEqual(next.start)
      })
    }
  })

  it('keeps its keys and its events inside the range, on a frame', () => {
    for (const { preset, sequence } of built) {
      const frame = Math.round(SECOND / sequence.fps)
      for (const { key } of allKeys(sequence)) {
        expect(key.time, preset).toBeGreaterThanOrEqual(sequence.start)
        expect(key.time, preset).toBeLessThanOrEqual(sequence.end)
        expect(key.time % frame, preset).toBe(0)
        expect(Number.isFinite(key.value), preset).toBe(true)
      }
      for (const event of sequence.events) {
        expect(event.at, preset).toBeLessThanOrEqual(sequence.end)
        expect(event.at % frame, preset).toBe(0)
      }
    }
  })

  it('drives only what its actors have, within what the engine takes', () => {
    // The engine's own table of fields: a field track keys one its actor has, of its type.
    const schema: EngineSchema = JSON.parse(schemaText)
    for (const { preset, sequence } of built)
      for (const binding of sequence.bindings) {
        const actor = actorOf(sequence, level, binding.actorId)
        if (!actor) throw new Error(`${preset} binds an actor nobody holds`)
        for (const track of binding.tracks) {
          const key = trackKey(track)
          expect(appliesTo(track, actor.kind), `${preset}: ${key}`).toBe(true)
          if (track.property === 'field')
            expect(skippedBecause(schema, actor, null, track), `${preset}: ${key}`).toBeNull()
          const values = track.channels.flatMap(channel => channel.keys.map(key => key.value))
          for (const value of values) {
            if (key === trackKey(CAMERA_FOV)) {
              expect(value, preset).toBeGreaterThanOrEqual(10)
              expect(value, preset).toBeLessThanOrEqual(150)
              // A lens rules a cine camera's field: its fov would be keyed for nothing.
              expect(actor.kind === 'camera' && actor.cine?.focalLength, preset).toBe(undefined)
            }
            // Within the lens' limits, the engine's 4 to 1000 mm where it names none.
            if (key === 'camera.focalLength') {
              expect(value, preset).toBeGreaterThanOrEqual(4)
              expect(value, preset).toBeLessThanOrEqual(1000)
            }
            if (key === trackKey(LIGHT_INTENSITY)) expect(value, preset).toBeGreaterThanOrEqual(0)
            if (track.property === 'field' && track.type === 'color') {
              expect(value, preset).toBeGreaterThanOrEqual(0)
              expect(value, preset).toBeLessThanOrEqual(1)
            }
          }
        }
      }
  })

  it('comes through its file as it went in', () => {
    for (const { preset, sequence } of built) {
      // Through JSON, as a file is: what goes through it must be plain data.
      const read = sequenceOf(JSON.parse(JSON.stringify(sequence)))
      expect(contentOf(read), preset).toBe(contentOf(sequence))
      expect(read.cuts, preset).toEqual(sequence.cuts)
    }
  })
})

describe('a preset beyond the essentials', () => {
  const essentials = new Set<string>(SEQUENCE_TEMPLATES)

  it('comes keyed, or at least with events to answer', () => {
    for (const { level, selection } of stages())
      for (const preset of SEQUENCE_PRESETS) {
        if (essentials.has(preset)) continue
        const sequence = templateSequence(preset, level, selection)
        expect(allKeys(sequence).length + sequence.events.length, preset).toBeGreaterThan(0)
      }
  })

  it('is the same each time it is made', () => {
    const stage = stages()[3]
    if (!stage) throw new Error('no stage')
    for (const preset of SEQUENCE_PRESETS) {
      const one = templateSequence(preset, stage.level, stage.selection)
      const other = templateSequence(preset, stage.level, stage.selection)
      expect(contentOf(one), preset).toBe(contentOf(other))
    }
  })
})

describe('a preset uses what the scene offers', () => {
  it('films through the main camera, round the mesh selected', () => {
    const crate = prop()
    const other = meshActor('sphere', 'Other', at([20, 0, 0]))
    const main = mainCamera()
    const sequence = templateSequence('orbitFull', scene([other, main, crate]), [crate.id])
    expect(sequence.bindings.map(binding => binding.actorId)).toEqual([main.id])
    expect(sequence.cuts.map(cut => cut.cameraId)).toEqual([main.id])
    // Aimed at the crate at every instant, not at the first mesh of the scene.
    expect(worstAimAt(sequence, [0, 0.5, 0])).toBeLessThan(1)
  })

  it('takes the first prop when nothing is selected, never the floor', () => {
    const floor = meshActor('plane', 'Floor')
    const ground = meshActor('box', 'Ground', at([0, -1, 0]))
    const big = { ...ground, size: { width: 200, height: 2, depth: 200 } }
    const crate = prop()
    const sequence = templateSequence('spin', scene([floor, big, crate]), [])
    expect(sequence.bindings.map(binding => binding.actorId)).toEqual([crate.id])
  })

  it('brings no one when the scene has them all', () => {
    const crate = prop()
    const level = scene([mainCamera(), lamp(), crate])
    for (const preset of [
      'dollyIn',
      'orbitHalf',
      'doorSwing',
      'flicker',
    ] satisfies SequencePreset[])
      expect(
        templateSequence(preset, level, [crate.id]).bindings.some(b => b.spawn),
        preset,
      ).toBe(false)
  })

  it('brings a camera framed on a stand-in into an empty scene', () => {
    const sequence = templateSequence('dollyIn', scene([]), [])
    const spawns = composeSequence(sequence, () => null).spawns
    expect(spawns.map(actor => actor.kind).sort()).toEqual(['camera', 'mesh'])
    const eye = spawns.find(actor => actor.kind === 'camera')
    const standIn = spawns.find(actor => actor.kind === 'mesh')
    if (!eye || !standIn) throw new Error('nobody brought')
    expect(sequence.cuts[0]?.cameraId).toBe(eye.id)
    const look = forwardOf(lookOf(eye.transform.rotation))
    const want = forwardOf(lookAt(eye.transform.position, standIn.transform.position))
    expect(look[0]).toBeCloseTo(want[0], 3)
    expect(look[1]).toBeCloseTo(want[1], 3)
    expect(look[2]).toBeCloseTo(want[2], 3)
  })

  it('finds the light a cue needs: a sun for a sunrise, a spot for a sweep', () => {
    const sun = lightActor('directional', 'Sun')
    const bulb = lamp()
    const level = scene([bulb, sun])
    expect(templateSequence('sunrise', level, []).bindings[0]?.actorId).toBe(sun.id)
    expect(templateSequence('flicker', level, []).bindings[0]?.actorId).toBe(bulb.id)
    const sweep = templateSequence('spotlightSweep', level, [])
    expect(sweep.bindings[0]?.spawn).toMatchObject({ kind: 'light', light: 'spot' })
  })

  it('keeps a light’s own level as what its shares are of', () => {
    const dim = { ...lamp(), intensity: 2 }
    const sequence = templateSequence('lightBreathing', scene([dim]), [])
    const values = allKeys(sequence).map(({ key }) => key.value)
    expect(Math.max(...values)).toBeCloseTo(2.2)
  })
})

/** Each transform track's values at a time, as a channel with no key leaves the actor's. */
const transformAt = (track: SequenceTrack, own: Actor, time: number) => {
  const { position, rotation, scale } = own.transform
  const standing = [...position, ...rotation, ...scale]
  return track.channels.map((channel, index) => valueAt(channel.keys, time) ?? standing[index] ?? 0)
}

const cameraTrack = (sequence: Sequence): SequenceTrack => {
  const track = sequence.bindings.flatMap(binding =>
    binding.tracks.filter(one => one.property === 'transform'),
  )[0]
  if (!track) throw new Error('no transform track')
  return track
}

/** The most its view leaves `target` by, between the keys too, in degrees. */
function worstAimAt(sequence: Sequence, target: Vec3, parent?: Actor): number {
  const track = cameraTrack(sequence)
  let worst = 0
  for (let time = 0; time <= sequence.end; time += SECOND / 50) {
    const [px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0] = track.channels.map(
      channel => valueAt(channel.keys, time) ?? 0,
    )
    const local = {
      position: [px, py, pz] satisfies Vec3,
      rotation: [rx, ry, rz] satisfies Vec3,
      scale: [1, 1, 1] satisfies Vec3,
    }
    const { position, rotation } = parent ? composedTransform(parent.transform, local) : local
    const view = rotated([0, 0, -1], quatOf(rotation))
    const want = forwardOf(lookAt(position, target))
    const cosine = view[0] * want[0] + view[1] * want[1] + view[2] * want[2]
    worst = Math.max(worst, (Math.acos(Math.min(1, cosine)) * 180) / Math.PI)
  }
  return worst
}

describe('an orbit', () => {
  const crate = prop()
  const heights = [0, 0.1, 0.5, 2, 6]

  it.each([
    'orbitFull',
    'orbitFast',
    'orbitHalf',
    'turntable',
    'arcLeft',
    'arcRight',
  ] satisfies SequencePreset[])(
    '%s stays on its subject and never spins back the long way',
    preset => {
      for (const height of heights) {
        const main = camera('Main', { position: [3, height, 5] })
        const level = scene([main, crate])
        const sequence = templateSequence(preset, level, [crate.id])
        const track = cameraTrack(sequence)
        expect(worstAimAt(sequence, [0, 0.5, 0]), `height ${height}`).toBeLessThan(1.5)

        // Keyed yaw by yaw, one way round, with no key further than a small step.
        const times = track.channels[3]?.keys.map(key => key.time) ?? []
        const yaws = times.map(
          time =>
            lookOf([
              valueAt(track.channels[3]?.keys ?? [], time) ?? 0,
              valueAt(track.channels[4]?.keys ?? [], time) ?? 0,
              valueAt(track.channels[5]?.keys ?? [], time) ?? 0,
            ]).yaw,
        )
        const steps = yaws.slice(1).map((yaw, index) => {
          const step = yaw - (yaws[index] ?? 0)
          return ((step + 540) % 360) - 180
        })
        expect(Math.max(...steps.map(Math.abs)), `height ${height}`).toBeLessThan(12)
        const signs = new Set(steps.filter(step => Math.abs(step) > 1e-3).map(Math.sign))
        expect(signs.size, `height ${height}`).toBe(1)

        // The stored angles themselves never jump: that is what a curve between keys spins over.
        for (const channel of track.channels.slice(3, 6)) {
          const values = channel.keys.map(key => key.value)
          for (const [index, value] of values.slice(1).entries())
            expect(Math.abs(value - (values[index] ?? 0)), `height ${height}`).toBeLessThan(120)
        }
      }
    },
  )

  it('keeps aiming in the world when its camera has a parent', () => {
    const rig = group('Rig', { position: [10, 1, -4], rotation: [0, 70, 0], scale: [2, 2, 2] })
    const main = { ...camera('Main', { position: [0, 2, 6] }), parentId: rig.id }
    const sequence = templateSequence('orbitFull', scene([rig, main, crate]), [crate.id])
    expect(worstAimAt(sequence, [0, 0.5, 0], rig)).toBeLessThan(1.5)
  })
})

describe('a door on its hinges', () => {
  it('turns about its edge, which stays where it is', () => {
    const door = {
      ...meshActor('box', 'Door', at([4, 1, 2], { rotation: [0, 30, 0] })),
      size: { width: 2, height: 2, depth: 0.1 },
    }
    const sequence = templateSequence('doorSwing', scene([door]), [door.id])
    const track = cameraTrack(sequence)
    const edge = rotated([-1, 0, 0], quatOf([0, 30, 0]))
    for (let time = 0; time <= sequence.end; time += SECOND / 25) {
      const [px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0] = transformAt(track, door, time)
      const [x, y, z] = rotated([-1, 0, 0], quatOf([rx, ry, rz]))
      expect(px + x).toBeCloseTo(4 + edge[0], 1)
      expect(py + y).toBeCloseTo(1 + edge[1], 1)
      expect(pz + z).toBeCloseTo(2 + edge[2], 1)
    }
  })
})

/** An engine object as the player and the preview write and read it. */
function fakeObject(): Object3D {
  const pose = {
    position: { x: 0, y: 0, z: 0, set: vi.fn() },
    rotation: { x: 0, y: 0, z: 0, set: vi.fn() },
    scale: { x: 1, y: 1, z: 1, set: vi.fn() },
    quaternion: { set: vi.fn() },
    visible: true,
    hidden: [],
    fov: 50,
    add: vi.fn(),
    removeFromParent: vi.fn(),
    updateWorldMatrix: vi.fn(),
    updateMatrixWorld: vi.fn(),
    // The engine writes the pose into the vector it is given.
    getWorldPosition: (out: { set(...values: number[]): void }) => out.set(0, 0, 0),
    getWorldQuaternion: (out: { set(...values: number[]): void }) => out.set(0, 0, 0, 1),
  }
  // `as`: a stand-in carrying only the members they touch.
  return pose as unknown as Object3D
}

/** The engine's sequence as a recorder: the specs it was made from, and whether it was let go. */
function fakeAnimation() {
  const specs: SequenceSpec[] = []
  const disposed = vi.fn()
  const sequence = {
    playing: false,
    time: 0,
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    onEvent: vi.fn(),
    onFinished: vi.fn(() => () => undefined),
    dispose: disposed,
  }
  const animation = {
    sequence: async (_root: unknown, spec: SequenceSpec) => {
      specs.push(spec)
      return sequence
    },
  }
  return { specs, disposed, animation }
}

describe('a camera the sequence carries', () => {
  const sequence = templateSequence('orbitFull', scene([]), [])
  const eyeId = sequence.cuts[0]?.cameraId ?? ''

  it('is built and put on air through the engine’s camera cut track in the game', async () => {
    const world = { scene: {}, camera: fakeObject() }
    const built: string[] = []
    const engine = fakeAnimation()
    const player = createSequencePlayer('Orbit', sequence, {
      // `as`: stand-ins for the engine module and the world, as above.
      engine: {
        camera: { perspective: () => fakeObject() },
        animation: engine.animation,
      } as unknown as Engine,
      world: world as unknown as World,
      bound: () => null,
      model: () => null,
      emit: () => undefined,
      log: vi.fn(),
      spawn: actor => {
        built.push(actor.id)
        return { actor, object: fakeObject(), presence: { spawned: true }, remove: vi.fn() }
      },
    })
    player.handle.play()
    await new Promise<void>(done => setTimeout(done, 50))
    expect(built).toContain(eyeId)
    expect(engine.specs[0]?.tracks.some(track => track.kind === 'cameraCut')).toBe(true)
  })

  // The cuts are lent to the sequence's own view: the scene's tab keeps its eye.
  it('stands in its tab’s preview, whose view alone the engine’s cut track looks through', async () => {
    const objects = new Map<string, Object3D>()
    const sight = { camera: fakeObject() }
    const engine = fakeAnimation()
    const world = {
      scene: {},
      camera: fakeObject(),
      beforeFrame: () => () => undefined,
      clock: { paused: false, timeDilation: 1, onChange: () => () => undefined },
      listener: { volume: 1, paused: false, timeScale: 1 },
      invalidate: vi.fn(),
    }
    const viewport = {
      engine: { camera: { perspective: () => fakeObject() }, animation: engine.animation },
      world,
      objectOf: () => null,
      // The stand-ins of what it carries, apart from the scene's actors.
      standInOf: (id: string) => objects.get(id) ?? null,
      spawnPreview: (actor: Actor) => {
        objects.set(actor.id, fakeObject())
        const leave = () => void objects.delete(actor.id)
        return { detach: leave, remove: leave, presence: { spawned: true } }
      },
      markers: () => [],
      setHandlesAside: vi.fn(),
      sight,
    }
    // `as`: the members of a viewport a preview uses.
    const preview = createSequencePreview(viewport as unknown as BorrowedViewport)
    preview.show({
      composed: composeSequence(sequence, () => null),
      time: SECOND,
      level: scene([]),
      lockCuts: true,
      loop: false,
      playing: false,
      fromEngine: false,
      onFailed: vi.fn(),
      onHead: vi.fn(),
      onEnd: vi.fn(),
    })
    await new Promise<void>(done => setTimeout(done, 50))
    expect(objects.has(eyeId)).toBe(true)
    const cuts = engine.specs[0]?.tracks.find(track => track.kind === 'cameraCut')
    // Lent through the view the tab's cuts and their blends share: a shot it puts on air is this
    // view's camera, never the world's.
    // `as`: a stand-in for a shot's camera, which the views only hold.
    const shot = fakeObject() as Camera
    if (cuts && 'view' in cuts) cuts.view.camera = shot
    expect(sight.camera).toBe(shot)
    expect(world.camera).not.toBe(shot)
    preview.end()
    expect(objects.has(eyeId)).toBe(false)
    expect(engine.disposed).toHaveBeenCalled()
  })
})
