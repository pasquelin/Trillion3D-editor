import { describe, expect, it } from 'vitest'
import { staleActors } from '@/features/level/builtWorld'
import { at, createActor, emptyLevel, meshActor } from '@/model/factory'
import type { ActorOf, Level } from '@/model/level'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { holdGeometry } from '@/runtime/geometryBlocks'
import type { SavedGraph } from '@/runtime/materialGraph'
import { MESH_PREFIX, stampKeyOf, type MaterialLook, type MeshWorldParts } from './meshIdentity'
import { sceneWorldOf, worldSettingsOf } from './sceneWorld'
import { sceneHlodFolder, worldActorsIn, worldSources } from './worldFile'

/** A model actor of `Models/<name>`, at `x` under `parentId`. */
function model(id: string, name: string, x = 0, parentId: string | null = null): ActorOf<'model'> {
  const made = createActor('model', { name })
  if (made.kind !== 'model') throw new Error('createActor made no model')
  return {
    ...made,
    id,
    parentId,
    source: `Models/${name}/native/full/manifest.json`,
    transform: { position: [x, 0, 0], rotation: [0, 90, 0], scale: [1, 1, 1] },
  }
}

/** A group 10 m out, the tower under it. */
const block = { ...createActor('group', { name: 'Block' }), id: 'block' }

const scene = (...actors: Level['actors']): Level => ({ ...emptyLevel('Main'), actors })

const files = () =>
  memoryFileSystem({
    'Models/Tower.glb': 'glb',
    'Models/Shop.glb': 'glb',
    'Models/Kiosk.gltf': '{}',
  })

describe('a scene as one world', () => {
  it('places each model actor by its source, under its id, where it stands in the world', async () => {
    const level = scene(
      { ...block, transform: { ...block.transform, position: [10, 0, 0] } },
      model('tower', 'Tower', 5, 'block'),
      model('shop', 'Shop', -3),
    )
    const built = await sceneWorldOf(files(), level)
    const actors = worldActorsIn(built.world)

    expect(actors.map(actor => [actor.id, actor.source])).toEqual([
      ['tower', 'Models/Tower.glb'],
      ['shop', 'Models/Shop.glb'],
    ])
    // Under its group moved 10 m: 15 m out, turned a quarter about y.
    expect(actors[0]?.translation).toEqual([15, 0, 0])
    expect(actors[0]?.rotation.map(n => Math.round(n * 1000) / 1000)).toEqual([0, 0.707, 0, 0.707])
    expect(worldSources(built.world)).toEqual(['Models/Tower.glb', 'Models/Shop.glb'])
    expect(built.options.hlod).toEqual({})
  })

  it('leaves out, with the reason, what it cannot place', async () => {
    const hidden = { ...model('hidden', 'Shop'), visible: false }
    // A mesh wearing a material graph is left out as any mesh is.
    const rust = { ...meshActor('box', 'Rust'), materialFile: 'Materials/Rust.mtlx' }
    const level = scene(meshActor('box', 'Crate'), rust, hidden, model('lost', 'Nowhere'))
    const built = await sceneWorldOf(files(), level)

    expect(built.actors).toEqual([])
    expect(built.leftOut.map(one => one.reason)).toEqual(['mesh', 'mesh', 'hidden', 'unsourced'])
  })

  it('writes an actor’s rule under the world’s names, its layer as hlod', () => {
    expect(
      worldSettingsOf({ hlodLayer: 'HLOD/Far.hlod.json', hlodInclude: false, runtimeGrid: null }),
    ).toEqual({ hlod: 'HLOD/Far.hlod.json', hlodInclude: false })
    expect(worldSettingsOf(undefined)).toBeUndefined()
  })

  it('is built beside its scene', () => {
    expect(sceneHlodFolder('Scenes/City/Main.scene.json')).toBe('Scenes/City/Main_HLOD')
  })
})

describe('a scene’s built world', () => {
  it('says which of its actors changed since', async () => {
    const level = scene(model('tower', 'Tower', 5), model('shop', 'Shop'))
    const entries = worldActorsIn((await sceneWorldOf(files(), level)).world)
    expect(staleActors(level, entries)).toEqual([])

    const after = scene(model('tower', 'Tower', 6))
    expect(staleActors(after, entries)).toEqual(['tower', 'shop'])

    const swapped = scene({ ...model('tower', 'Shop', 5), id: 'tower' }, model('shop', 'Shop'))
    expect(staleActors(swapped, entries)).toEqual(['tower'])
  })

  // `undersideObjects.ts`, `castingMark.ts`, `offsetRow.ts`: the built world is one model, read
  // by its own root's switches; a model's own word on the grass, its shadows or its marks is read
  // on its own model alone, so the build leaves out the model that says one, which draws itself.
  it('leaves out a model that says what it does to the grass or how it moves, never stale', async () => {
    type Fields = Record<string, string>
    const own = (fields: Fields) => ({
      ...model('tower', 'Tower', 5),
      engine: { object: fields },
    })
    const plain = scene(model('tower', 'Tower', 5), model('shop', 'Shop'))
    const entries = worldActorsIn((await sceneWorldOf(files(), plain)).world)
    // The engine's own default is no word: built as any model, never stale for it.
    const unsaid: Fields[] = [{}, { grassUnder: 'auto' }]
    for (const fields of unsaid) {
      const level = scene(own(fields), model('shop', 'Shop'))
      const built = await sceneWorldOf(files(), level)
      expect(built.actors).toEqual(['tower', 'shop'])
      expect(staleActors(level, entries)).toEqual([])
    }
    const said: Fields[] = [{ grassUnder: 'keep' }, { mobility: 'movable' }, { mobility: 'static' }]
    for (const fields of said) {
      const level = scene(own(fields), model('shop', 'Shop'))
      // Built before it said so: stale, and the next build repairs it.
      expect(staleActors(level, entries)).toEqual(['tower'])
      const built = await sceneWorldOf(files(), level)
      expect(built.actors).toEqual(['shop'])
      expect(built.leftOut).toEqual([{ id: 'tower', reason: 'modelSwitches' }])
      expect(staleActors(level, worldActorsIn(built.world))).toEqual([])
    }
  })
})

/** One triangle: enough geometry for a mesh to be written. */
const TRIANGLE = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  normals: null,
  uvs: null,
  indices: null,
  joints: null,
  weights: null,
}

const RUST_GRAPH: SavedGraph = {
  graph: { domain: 'surface', nodes: [], outputs: {} },
  textures: {
    1: { image: 'Images/rust.png', colorSpace: 'linear', wrapS: 'repeat', wrapT: 'repeat' },
  },
}

const RUST: MaterialLook = {
  surface: meshActor('box', 'Rust').material,
  properties: { blendMode: 'masked', twoSided: true, opacityMaskClipValue: 0.4 },
  content: 'rust',
  files: ['Materials/Rust.mtlx'],
  pictures: ['Images/rust.png'],
  notes: [],
}

const parts: MeshWorldParts = {
  geometry: () => Promise.resolve(TRIANGLE),
  picture: () => Promise.resolve(null),
  look: path => Promise.resolve(path === 'Materials/Rust.mtlx' ? RUST : null),
  graph: path =>
    Promise.resolve({ graph: path === 'Materials/Rust.mtlx' ? RUST_GRAPH : null, notes: [] }),
  stamp: () => Promise.resolve('[[1,2]]'),
}

describe('a scene’s meshes in its world', () => {
  const crate = { ...meshActor('box', 'Crate'), id: 'crate' }
  const rust = { ...meshActor('box', 'Rust'), id: 'rust', materialFile: 'Materials/Rust.mtlx' }
  const twin = { ...rust, id: 'twin', transform: at([4, 0, 0]) }

  it('writes each mesh as a glTF of its own, shared by the actors made alike', async () => {
    const built = await sceneWorldOf(files(), scene(crate, rust, twin), parts)
    const actors = worldActorsIn(built.world)

    expect(built.actors).toEqual(['crate', 'rust', 'twin'])
    expect(actors[1]?.source).toBe(actors[2]?.source)
    expect(actors[0]?.source).not.toBe(actors[1]?.source)
    expect(actors.every(actor => actor.source.startsWith(MESH_PREFIX))).toBe(true)
    const { extras } = await built.meshes()
    expect([...extras.files.keys()].sort()).toEqual([actors[0]?.source, actors[1]?.source].sort())
  })

  it('names a material file’s graph in the job, with its images and clip value', async () => {
    const built = await sceneWorldOf(files(), scene(rust), parts)
    const meshes = await built.meshes()

    expect(meshes.graphs).toEqual({
      'Materials/Rust.mtlx': {
        graph: {
          graph: RUST_GRAPH.graph,
          textures: RUST_GRAPH.textures,
          opacityMaskClipValue: 0.4,
        },
      },
    })
    expect(meshes.extras.project).toEqual(['Images/rust.png'])
    const [bytes] = [...meshes.extras.files.values()]
    expect(new TextDecoder().decode(bytes)).toContain('"name":"Materials/Rust.mtlx"')
  })

  it('tells a material file it cannot read, the mesh keeping its own material', async () => {
    const lost = { ...rust, materialFile: 'Materials/Lost.mtlx' }
    const built = await sceneWorldOf(files(), scene(lost), parts)

    const meshes = await built.meshes()
    expect(built.actors).toEqual(['rust'])
    expect(meshes.graphs).toEqual({})
    expect(meshes.notes).toHaveLength(1)
  })

  it('leaves out a mesh bound to bones, or drawing nothing', async () => {
    const skinned = { ...crate, id: 'skinned', skin: { joints: ['bone'], inverseBind: [] } }
    const block = { ...TRIANGLE, positions: new Float32Array() }
    const nothing = { ...crate, id: 'nothing', geometry: holdGeometry('test', block) }
    const built = await sceneWorldOf(files(), scene(skinned, nothing), parts)

    expect(built.leftOut).toEqual([
      { id: 'skinned', reason: 'mesh' },
      { id: 'nothing', reason: 'mesh' },
    ])
  })

  it('leaves out a mesh that says what it does to the grass or how it moves, never stale', async () => {
    const entries = worldActorsIn((await sceneWorldOf(files(), scene(crate, rust), parts)).world)
    const own = (fields: Record<string, string>) => ({ ...crate, engine: { object: fields } })
    // The engine's own default is no word: built as any mesh.
    const plain = scene(own({ grassUnder: 'auto' }), rust)
    expect((await sceneWorldOf(files(), plain, parts)).actors).toEqual(['crate', 'rust'])
    expect(staleActors(plain, entries)).toEqual([])
    const said: Record<string, string>[] = [{ grassUnder: 'keep' }, { mobility: 'movable' }]
    for (const fields of said) {
      const level = scene(own(fields), rust)
      // Built before it said so: stale, and the next build leaves it out to draw itself.
      expect(staleActors(level, entries)).toEqual(['crate'])
      const built = await sceneWorldOf(files(), level, parts)
      expect(built.actors).toEqual(['rust'])
      expect(built.leftOut).toEqual([{ id: 'crate', reason: 'modelSwitches' }])
      expect(staleActors(level, worldActorsIn(built.world))).toEqual([])
    }
  })

  it('says a mesh changed when its place, its shape or its material did', async () => {
    const level = scene(crate, rust)
    const entries = worldActorsIn((await sceneWorldOf(files(), level, parts)).world)
    expect(staleActors(level, entries)).toEqual([])

    const wider = { ...crate, size: { ...crate.size, width: 9 } }
    const painted = { ...rust, materialFile: 'Materials/Other.mtlx' }
    expect(staleActors(scene(wider, painted), entries)).toEqual(['crate', 'rust'])
  })

  it('names a mesh by what its material reads: an edited file is another glTF and a stale mesh', async () => {
    const level = scene(rust)
    const before = await sceneWorldOf(files(), level, parts)
    const edited: MeshWorldParts = {
      ...parts,
      look: () => Promise.resolve({ ...RUST, content: 'edited' }),
    }
    const after = await sceneWorldOf(files(), level, edited)
    expect(after.world).not.toBe(before.world)

    const entries = worldActorsIn(before.world)
    // What the project holds now, read apart: another stamp makes the built mesh stale.
    // Stamps are the material's: the one read for it, whatever the pose.
    const key = stampKeyOf(rust)
    expect(
      staleActors(level, entries, { stamps: new Map([[key, 'ffff']]), placed: new Map() }),
    ).toEqual(['rust'])
    expect(
      staleActors(level, entries, { stamps: new Map([['other', 'ffff']]), placed: new Map() }),
    ).toEqual([])
    expect(staleActors(level, entries, { stamps: new Map(), placed: new Map() })).toEqual([])
  })

  it('makes no geometry until the build writes the glTFs, and one per mesh made alike', async () => {
    let read = 0
    const counting: MeshWorldParts = {
      ...parts,
      geometry: (actor, place, surface) => {
        read++
        return parts.geometry(actor, place, surface)
      },
    }
    const built = await sceneWorldOf(files(), scene(crate, rust, twin), counting)
    expect(read).toBe(0)
    await built.meshes()
    expect(read).toBe(2)
  })

  it('says a mesh hidden, bound to bones or emptied since the build is stale', async () => {
    const level = scene(crate, rust)
    const entries = worldActorsIn((await sceneWorldOf(files(), level, parts)).world)

    expect(staleActors(scene({ ...crate, visible: false }, rust), entries)).toEqual(['crate'])
    const skinned = { ...rust, skin: { joints: ['bone'], inverseBind: [] } }
    expect(staleActors(scene(crate, skinned), entries)).toEqual(['rust'])
  })

  it('writes two boxes with world-placed maps as two glTFs, one placed anywhere as one', async () => {
    const world = (id: string, x: number): ActorOf<'mesh'> => ({
      ...crate,
      id,
      transform: at([x, 0, 0]),
      material: { ...crate.material, uvMode: 'world' },
    })
    const placed = await sceneWorldOf(files(), scene(world('a', 0), world('b', 5)), parts)
    const [first, second] = worldActorsIn(placed.world)
    expect(first?.source).not.toBe(second?.source)

    const plain = await sceneWorldOf(
      files(),
      scene({ ...crate, id: 'a' }, { ...crate, id: 'b', transform: at([5, 0, 0]) }),
      parts,
    )
    const [one, other] = worldActorsIn(plain.world)
    expect(one?.source).toBe(other?.source)
  })

  it('reads a material once for the same file spelled two ways', async () => {
    let looked = 0
    const counting: MeshWorldParts = {
      ...parts,
      look: path => {
        looked++
        return parts.look(path)
      },
    }
    const dotted = { ...rust, id: 'dotted', materialFile: './Materials/Rust.mtlx' }
    await sceneWorldOf(files(), scene(rust, dotted), counting)
    expect(looked).toBe(1)
  })

  it('links a picture the project holds by its project path, from a glTF at the world’s top', async () => {
    const linked: MeshWorldParts = {
      ...parts,
      picture: () => Promise.resolve({ mime: 'image/png', bytes: null }),
    }
    const brick = { ...crate, material: { ...crate.material, map: 'Images/brick wall.png' } }
    const built = await sceneWorldOf(files(), scene(brick), linked)
    const meshes = await built.meshes()

    const [source] = [...meshes.extras.files.keys()]
    expect(source).toMatch(/^_scene_mesh-[0-9a-f]+-[0-9a-f]+-[0-9a-f]+\.glb$/)
    const [bytes] = [...meshes.extras.files.values()]
    expect(new TextDecoder().decode(bytes)).toContain('"uri":"Images/brick%20wall.png"')
    expect(meshes.extras.project).toEqual(['Images/brick wall.png'])
  })

  it('compares a mesh’s shape always, even before it is known where its maps lie', async () => {
    const level = scene(rust)
    const entries = worldActorsIn((await sceneWorldOf(files(), level, parts)).world)
    const wider = { ...rust, size: { ...rust.size, width: 9 } }

    expect(staleActors(scene(rust), entries, { stamps: new Map(), placed: null })).toEqual([])
    expect(staleActors(scene(wider), entries, { stamps: new Map(), placed: null })).toEqual([
      'rust',
    ])
  })

  it('names the material of a mesh with no file after its surface, not its name', async () => {
    const one = { ...crate, id: 'one', name: 'Crate' }
    const other = { ...crate, id: 'other', name: 'Barrel' }
    const built = await sceneWorldOf(files(), scene(one, other), parts)
    const [bytes] = [...(await built.meshes()).extras.files.values()]
    const text = new TextDecoder().decode(bytes)
    expect(text).toMatch(/"name":"Material-[0-9a-f]+"/)
    expect(text).not.toContain('"name":"Barrel"')
  })
})
