// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Material, Mesh, Object3D, SequenceSpec, World } from 'trillion3d'
import { createDisplay } from '@/engine/displayMode'
import type { Engine } from '@/engine/loadEngine'
import { createActor, newId } from '@/model/factory'
import { MaterialProperties, newMaterial, type MaterialAsset } from '@/model/materialAsset'
import { emptySequence, MATERIAL_COLOR, type Sequence, type TrackKind } from '@/model/sequence'
import { ensureTrack, setKeys } from '@/model/sequenceEdits'
import { SECOND } from '@shared/domain/time'
import { displayWorld, testEngine } from '@/testing/engine-fixtures'
import { framedWorld } from '@/testing/world-fixtures'
import { actorCore, createActorHandle, type ActorWorld } from './actors'
import { ownMaterialOf } from './dressing'
import type { AssetSource } from './build'
import { createIntents } from './intents'
import {
  forgetMaterials,
  materialChanged,
  unwearMaterialFile,
  wearMaterialFile,
} from './materialFiles'
import { ownedMaterials } from './ownedMaterials'
import { createSequencePlayer, type SequencePlayerHost } from './sequencePlayer'
import { createGameSequences, type SequenceStage } from './sequences'
import { currentValues } from './sequenceValues'

/**
 * A material track, or a script's colour, on one of the meshes wearing a material file, on the
 * engine's own sequence player and the engine's materials — plain code, no GPU: the file's build is
 * shared by its wearers, so the mesh written wears a copy of its own while the play holds it. The
 * sequence player is read from the engine checkout; its tests skip where that checkout is not
 * there.
 */

type EngineParts = {
  createSequence: (root: unknown, spec: SequenceSpec) => unknown
  Object3D: new () => Object3D
}

let parts: EngineParts | null = null

// The engine's own modules, transformed from source: a few seconds alone, past the default 10 s
// of a hook when the whole suite loads the machine: given their own time, never a timeout.
beforeAll(async () => {
  const base = '../../.engine/packages/sdk-core/src/world'
  const load = (path: string): Promise<Record<string, unknown> | null> =>
    import(/* @vite-ignore */ `${base}/${path}`).catch(() => null)
  const [tracks, object] = await Promise.all([
    load('sequence/sequenceTracks.ts'),
    load('object/object3d.ts'),
  ])
  if (!tracks || !object) return
  // `as`: the engine's own modules, typed by the members this test calls.
  parts = { createSequence: tracks.createSequence, Object3D: object.Object3D } as EngineParts
}, 60_000)

const ROCK = 'Materials/Rock.mtlx'
const PICTURE = 'Textures/Rock.png'
let files: Record<string, MaterialAsset> = {}
const assets: AssetSource = {
  url: async path => `memory:${path}`,
  read: async path => {
    const file = files[path]
    if (!file) throw new Error(`No material at ${path}`)
    return file
  },
}

afterEach(() => {
  forgetMaterials()
  vi.restoreAllMocks()
})

const a = createActor('mesh', { name: 'A' })
const b = createActor('mesh', { name: 'B' })

/** The first of a mesh's materials, its one or the first of its list. */
function firstOf(material: Mesh['material']): Material {
  const one = Array.isArray(material) ? material[0] : material
  if (!one) throw new Error('The mesh wears nothing')
  return one
}

/** The one material a mesh wears. */
const worn = (mesh: Mesh) => firstOf(mesh.material)

const rgb = ({ color }: Material) => [color.r, color.g, color.b]

/** A and B, two box meshes of one scene, each in its own `made` material, then given to `each`. */
function twoMeshes(made: () => Material, each: (mesh: Mesh) => void = () => undefined) {
  const scene = new testEngine.Scene()
  const [one, other] = [0, 1].map(() => {
    const mesh = testEngine.object.mesh(testEngine.geometry.box(1, 1, 1), made())
    scene.add(mesh)
    each(mesh)
    return mesh
  })
  if (!one || !other) throw new Error('Two meshes')
  return { one, other }
}

/** A and B, two meshes of one scene wearing `ROCK`, once its build is on both. */
async function wearing(world: ReturnType<typeof framedWorld>['world']) {
  const { one, other } = twoMeshes(
    () => testEngine.material.meshBasic({}),
    mesh => wearMaterialFile(testEngine, mesh, ROCK, false, assets, undefined, world),
  )
  const own = worn(one)
  await expect.poll(() => worn(one)).not.toBe(own)
  await expect.poll(() => worn(other)).toBe(worn(one))
  return { one, other, shared: worn(one) }
}

/**
 * A and B, two meshes of one scene wearing `ROCK`, its build held back until `open`: each wears its
 * own material until then.
 */
function wearingLate() {
  let open: () => void = () => undefined
  const built = new Promise<void>(done => (open = done))
  const gated: AssetSource = {
    ...assets,
    read: async path => {
      await built
      return assets.read(path)
    },
  }
  const { world } = framedWorld()
  const { one, other } = twoMeshes(
    () => testEngine.material.meshBasic({}),
    mesh => wearMaterialFile(testEngine, mesh, ROCK, false, gated, undefined, world),
  )
  return { one, other, own: worn(one), otherOwn: worn(other), open }
}

/** A's material colour keyed from red at 0 s to blue at 1 s. */
function tinted(): Sequence {
  const made = ensureTrack(
    { ...emptySequence('custom', 'lvl'), end: 2 * SECOND },
    a,
    MATERIAL_COLOR,
    newId,
  )
  const red = setKeys(made.sequence, made.trackId, 0, [1, 0, 0], 'linear')
  return setKeys(red, made.trackId, SECOND, [0, 0, 1], 'linear')
}

/** What a sequence player plays `sequence` on: the meshes standing for A and B. */
function hostOf(engine: EngineParts, one: Mesh, other: Mesh): SequencePlayerHost {
  const objects = new Map<string, Object3D>([
    [a.id, one],
    [b.id, other],
  ])
  return {
    // `as`: the members of the engine a sequence player reaches, its sequences the engine's own.
    engine: {
      animation: {
        sequence: async (root: unknown, spec: SequenceSpec) => engine.createSequence(root, spec),
      },
    } as unknown as Engine,
    // `as`: the world's members a player of no cut reads.
    world: { scene: new engine.Object3D(), camera: {} } as unknown as World,
    bound: id => {
      const object = objects.get(id)
      const actor = id === a.id ? a : id === b.id ? b : null
      return object && actor ? { actor, object } : null
    },
    model: () => null,
    emit: () => {},
    log: (level, text) => {
      throw new Error(`${level}: ${text}`)
    },
  }
}

/** The game's player of `sequence` on the meshes standing for A and B. */
const playing = (engine: EngineParts, sequence: Sequence, one: Mesh, other: Mesh) =>
  createSequencePlayer('Tint', sequence, hostOf(engine, one, other))

/** Lets the player's calls, which wait for the engine's sequence, run. */
const settle = () => new Promise<void>(done => setTimeout(done, 0))

describe('a material track on one mesh of a material file several wear', () => {
  // Seen in the Sequence editor: keying the colour of one crate's material changed every crate wearing
  // the same file, in play, the exported game and the preview.
  it('changes that mesh alone, which wears a copy of its own of the file’s build', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    files = { [ROCK]: newMaterial() }
    const { world } = framedWorld()
    const { one, other, shared } = await wearing(world)
    const rest = rgb(shared)
    const shown = currentValues(MATERIAL_COLOR, b, other)

    const player = playing(engine, tinted(), one, other)
    player.handle.seek(1)
    await settle()

    expect(rgb(worn(one))).toEqual([0, 0, 1])
    expect(worn(one)).not.toBe(shared)
    expect(worn(other)).toBe(shared)
    expect(rgb(shared)).toEqual(rest)
    // What « Add key » reads of each: the animated mesh's own colour, the other the file's.
    expect(currentValues(MATERIAL_COLOR, a, one)).toEqual([0, 0, 1])
    expect(currentValues(MATERIAL_COLOR, b, other)).toEqual(shown)
    player.dispose()
  })

  it('gives the shared build back exactly when the play is let go, the copy freed after a frame', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    files = { [ROCK]: newMaterial() }
    const { world, frame } = framedWorld()
    const { one, other, shared } = await wearing(world)
    const rest = rgb(shared)
    const player = playing(engine, tinted(), one, other)
    player.handle.seek(1)
    await settle()
    const copy = worn(one)
    expect(copy).not.toBe(shared)
    const freed = vi.spyOn(copy, 'dispose')

    player.dispose()

    expect(worn(one)).toBe(shared)
    expect(rgb(shared)).toEqual(rest)
    // A frame waiting on the device may still draw it.
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
  })

  it('follows each rebuild of the file, what the play wrote kept on its copy', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    files = { [ROCK]: newMaterial() }
    const { world, frame } = framedWorld()
    const { one, other, shared } = await wearing(world)
    const rest = rgb(shared)
    const player = playing(engine, tinted(), one, other)
    // Paused where it was sought: nothing writes the colour again but what the copy keeps.
    player.handle.seek(1)
    await settle()
    const first = worn(one)

    // A value alone: written into the shared build in place, the copy made again from it.
    files = { [ROCK]: newMaterial({ ...newMaterial().surface, roughness: 0.2 }) }
    materialChanged(ROCK)
    await expect.poll(() => worn(one).roughness).toBeCloseTo(0.2)
    expect(worn(other)).toBe(shared)
    expect(shared.roughness).toBeCloseTo(0.2)
    expect(rgb(shared)).toEqual(rest)
    expect(rgb(worn(one))).toEqual([0, 0, 1])
    const freed = vi.spyOn(first, 'dispose')
    frame()
    expect(freed).toHaveBeenCalledOnce()

    // Another shape: a new build for both, the copy made again from the new one.
    files = {
      [ROCK]: { ...newMaterial(), properties: MaterialProperties.parse({ twoSided: true }) },
    }
    materialChanged(ROCK)
    await expect.poll(() => worn(other).side).toBe('double')
    await expect.poll(() => worn(one).side).toBe('double')
    expect(worn(one)).not.toBe(worn(other))
    expect(rgb(worn(one))).toEqual([0, 0, 1])
    expect(rgb(worn(other))).toEqual(rest)
    player.dispose()
    expect(worn(one)).toBe(worn(other))
  })

  // Paused, nothing writes the colour again: the copy holds what the play wrote, or nothing does.
  it('keeps what a paused play wrote before the file’s first build landed', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    files = { [ROCK]: newMaterial() }
    const { one, other, own, otherOwn, open } = wearingLate()
    const player = playing(engine, tinted(), one, other)
    player.handle.seek(1)
    await settle()
    expect(rgb(own)).toEqual([0, 0, 1])

    open()
    await expect.poll(() => worn(one)).not.toBe(own)
    await expect.poll(() => worn(other)).not.toBe(otherOwn)
    expect(worn(one)).not.toBe(worn(other))
    expect(rgb(worn(one))).toEqual([0, 0, 1])
    player.dispose()
  })

  // Seen in review: played before the file had landed — in an exported game, read from the
  // network —, a field only the file's material has (a physical one's transmission) never played.
  it('plays a field only the file’s material holds once its first build lands', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    files = { [ROCK]: newMaterial({ ...newMaterial().surface, kind: 'physical' }) }
    const { one, other, own, open } = wearingLate()
    expect(Reflect.get(own, 'transmission')).toBeUndefined()
    const glass: TrackKind = {
      property: 'field',
      target: 'material',
      field: 'transmission',
      type: 'number',
    }
    const made = ensureTrack(
      { ...emptySequence('custom', 'lvl'), end: 2 * SECOND },
      a,
      glass,
      newId,
    )
    const keyed = setKeys(
      setKeys(made.sequence, made.trackId, 0, [0.25], 'linear'),
      made.trackId,
      SECOND,
      [0.75],
      'linear',
    )
    const player = playing(engine, keyed, one, other)
    player.handle.seek(1)
    await settle()

    open()
    await expect.poll(() => worn(one)).not.toBe(own)
    await expect.poll(() => Reflect.get(worn(one), 'transmission')).toBeCloseTo(0.75)
    expect(Reflect.get(worn(other), 'transmission')).toBe(0)
    player.dispose()
  })

  it('keeps what the play wrote when the mesh is given another file meanwhile', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const SAND = 'Materials/Sand.mtlx'
    files = { [ROCK]: newMaterial(), [SAND]: newMaterial() }
    const { world } = framedWorld()
    const { one, other } = await wearing(world)
    const player = playing(engine, tinted(), one, other)
    player.handle.seek(1)
    await settle()
    const first = worn(one)

    wearMaterialFile(testEngine, one, SAND, false, assets, undefined, world)
    await expect.poll(() => worn(one)).not.toBe(first)
    expect(rgb(worn(one))).toEqual([0, 0, 1])
    player.dispose()
  })

  it('frees every copy and gives back the textures they held once all is let go', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const textures: ReturnType<typeof vi.fn>[] = []
    vi.spyOn(testEngine.loader, 'texture').mockImplementation(async () => {
      const texture = testEngine.texture.data(new Uint8Array(4), 1, 1)
      const dispose = vi.fn()
      texture.dispose = dispose
      textures.push(dispose)
      return texture
    })
    files = { [ROCK]: newMaterial({ ...newMaterial().surface, map: PICTURE }) }
    const { world, frame } = framedWorld()
    const { one, other, shared } = await wearing(world)
    const copies: Material[] = []
    const prototype: Material = Object.getPrototypeOf(shared)
    const clone = prototype.clone
    vi.spyOn(prototype, 'clone').mockImplementation(function (this: Material) {
      const copy = clone.call(this)
      copies.push(copy)
      vi.spyOn(copy, 'dispose')
      return copy
    })
    const player = playing(engine, tinted(), one, other)
    player.handle.seek(1)
    await settle()
    expect(worn(one)).not.toBe(shared)
    expect(worn(one).map).toBe(shared.map)

    // A new shape: a new build, the old one and the first copy freed after a frame.
    files = {
      [ROCK]: {
        ...newMaterial({ ...newMaterial().surface, map: PICTURE }),
        properties: MaterialProperties.parse({ twoSided: true }),
      },
    }
    materialChanged(ROCK)
    await expect.poll(() => worn(one).side).toBe('double')
    frame()
    player.dispose()
    frame()
    expect(copies).toHaveLength(2)
    for (const copy of copies) expect(copy.dispose).toHaveBeenCalledOnce()
    // Given back as each holder went (a texture goes once its read is settled): the build worn
    // still holds it.
    await settle()
    expect(textures).toHaveLength(1)
    expect(textures[0]).not.toHaveBeenCalled()

    unwearMaterialFile(one)
    unwearMaterialFile(other)
    await settle()
    expect(textures[0]).toHaveBeenCalledOnce()
  })
})

describe('a material track played again by a script', () => {
  // Seen in review: game.playSequence of a sequence playing a colour gave the file's build back as
  // the old play went, the mesh showing the file's colour until the new play was made.
  it('keeps the copy on while the play replacing the old one is made, then plays on it', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    files = { [ROCK]: newMaterial() }
    const { world } = framedWorld()
    const { one, other, shared } = await wearing(world)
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
    const sequences = createGameSequences(
      [{ path: 'Sequences/Tint.seq.json', sequence: tinted() }],
      { players: [], avatar: null },
      stage,
      hostOf(engine, one, other),
    )
    sequences.start()
    sequences.launch('Tint', {})?.seek(1)
    await settle()
    expect(rgb(worn(one))).toEqual([0, 0, 1])

    sequences.launch('Tint', {})?.seek(0)
    expect(worn(one)).not.toBe(shared)
    expect(rgb(worn(one))).toEqual([0, 0, 1])
    await settle()
    expect(worn(one)).not.toBe(shared)
    expect(rgb(worn(one))).toEqual([1, 0, 0])
    sequences.dispose()
    expect(worn(one)).toBe(shared)
  })
})

describe('a field a play holds on a mesh whose own material lacks it', () => {
  // The copy took what the mesh's own material held of each field the play writes: one it lacks
  // left the copy unset there.
  it('keeps the build’s on the copy made when the file’s first build lands', async () => {
    files = { [ROCK]: newMaterial({ ...newMaterial().surface, kind: 'physical' }) }
    const { one, own, open } = wearingLate()
    const owned = ownedMaterials()
    owned.own(one, 'transmission')

    open()
    await expect.poll(() => worn(one)).not.toBe(own)
    expect(Reflect.get(worn(one), 'transmission')).toBe(0)
    owned.release()
  })
})

describe('a script’s colour on one mesh of a material file several wear', () => {
  // Seen in play: `self.setColor` on one crate coloured every crate wearing the same file.
  it('colours that mesh alone, kept through the file’s rebuilds, until the run gives it back', async () => {
    files = { [ROCK]: newMaterial() }
    const { world, frame } = framedWorld()
    const { one, other, shared } = await wearing(world)
    const rest = rgb(shared)
    const owned = ownedMaterials()
    const run: ActorWorld = {
      engine: testEngine,
      playerDistance: () => 0,
      destroy: () => {},
      warn: () => {},
      intents: createIntents(),
      animation: () => null,
      ragdoll: () => null,
      wheels: () => [],
      ownMaterial: owned.own,
    }
    const self = createActorHandle(actorCore(a, one), run, {})

    self.setColor('#ff0000')

    expect(rgb(worn(one))).toEqual([1, 0, 0])
    expect(worn(other)).toBe(shared)
    expect(rgb(shared)).toEqual(rest)
    files = { [ROCK]: newMaterial({ ...newMaterial().surface, roughness: 0.2 }) }
    materialChanged(ROCK)
    await expect.poll(() => worn(one).roughness).toBeCloseTo(0.2)
    expect(rgb(worn(one))).toEqual([1, 0, 0])
    frame()
    const copy = worn(one)
    const freed = vi.spyOn(copy, 'dispose')

    owned.release()

    expect(worn(one)).toBe(shared)
    expect(rgb(shared)).toEqual(rest)
    frame()
    expect(freed).toHaveBeenCalledOnce()
  })
})

/** The solid view of the scene `one` stands in: every surface of it in the one clay it shares. */
function solidView(one: Mesh) {
  const root = one.parent
  if (!root) throw new Error('The mesh stands in no scene')
  const display = createDisplay(testEngine, displayWorld(), root, {
    group: testEngine.object.group(),
    standing: () => [],
  })
  display.setMode('solid')
  const clay = worn(one)
  return { display, clay, rest: rgb(clay) }
}

/** What `mesh` wears as its own, past the view's clay. */
const own = (mesh: Mesh) => firstOf(ownMaterialOf(mesh))

describe('a material track played in the solid view', () => {
  // Seen in the Sequence editor's preview: in the solid or matcap view, a material track wrote the clay
  // the view draws every surface in, which took the animated colour everywhere.
  it('writes the mesh’s own material, the clay left as it is', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    const { one, other } = twoMeshes(() => testEngine.material.meshStandard({ color: '#ffffff' }))
    const mine = worn(one)
    const { display, clay, rest } = solidView(one)

    const player = playing(engine, tinted(), one, other)
    player.handle.seek(1)
    await settle()

    expect(rgb(clay)).toEqual(rest)
    expect(worn(one)).toBe(clay)
    expect(rgb(own(one))).toEqual([0, 0, 1])
    display.setMode('shaded')
    expect(worn(one)).toBe(mine)
    expect(rgb(mine)).toEqual([0, 0, 1])
    player.dispose()
    display.dispose()
  })

  it('puts the copy of a material file beneath the clay, which keeps its colour', async ctx => {
    const engine = parts
    if (!engine) return ctx.skip()
    files = { [ROCK]: newMaterial() }
    const { world } = framedWorld()
    const { one, other, shared } = await wearing(world)
    const fileRest = rgb(shared)
    const { display, clay, rest } = solidView(one)

    const player = playing(engine, tinted(), one, other)
    player.handle.seek(1)
    await settle()

    expect(worn(one)).toBe(clay)
    expect(rgb(clay)).toEqual(rest)
    expect(own(one)).not.toBe(shared)
    expect(rgb(own(one))).toEqual([0, 0, 1])
    expect(own(other)).toBe(shared)
    expect(rgb(shared)).toEqual(fileRest)
    // Let go: the shared build back beneath the clay, and on the mesh once the view is lit.
    player.dispose()
    expect(worn(one)).toBe(clay)
    expect(own(one)).toBe(shared)
    display.setMode('shaded')
    expect(worn(one)).toBe(shared)
    display.dispose()
  })
})
