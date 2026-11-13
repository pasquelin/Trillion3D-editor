import type { Material, Mesh, Object3D } from 'trillion3d'
import { afterEach, describe, expect, it, vi } from 'vitest'
import tableJson from '../../public/engine/material-graph.json'
import {
  FUNCTION_CALL,
  MaterialProperties,
  newFunction,
  newInstance,
  newMaterial,
  STATIC_SWITCH,
  type BlendMode,
  type MaterialAsset,
  type MaterialFile,
} from '@/model/materialAsset'
import { functionPins } from '@/model/materialFunctions'
import { fitsParameter } from '@/model/materialParameters'
import { addNode, callFunction, connect, withStarterGraph } from '@/model/materialGraphEdits'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { isTrial, testEngine } from '@/testing/engine-fixtures'
import { framedWorld } from '@/testing/world-fixtures'
import type { AssetSource } from './build'
import {
  buildMaterialFile,
  forgetMaterials,
  materialChanged,
  onMaterialBuilt,
  pictureChanged,
  resolveMaterial,
  unwearMaterialFile,
  wearBlendable,
  wearLightFunction,
  wearMaterialFile,
  wornMaterial,
} from './materialFiles'
import { buildGraph, resolveGraph } from './materialGraph'

const table = MaterialNodeTable.parse(tableJson)
/** What the editor hands for a material it holds; none, and a read fails as a missing file. */
let held: ((path: string) => Promise<unknown>) | null = null
const holding = (read: typeof held) => {
  held = read
}
const assets: AssetSource = {
  url: async path => `memory:${path}`,
  read: async path => {
    if (!held) throw new Error(`No material at ${path}`)
    return held(path)
  },
}

/** Files as a project would hold them, read by path. */
function reading(files: Record<string, MaterialAsset>) {
  return async (path: string) => {
    const file = files[path]
    if (!file) throw new Error(`No material at ${path}`)
    return file
  }
}

const starter = (): MaterialFile => withStarterGraph(newMaterial(), table)

/** The one material a mesh wears. */
function worn(mesh: Mesh): Material {
  const material = mesh.material
  const one = Array.isArray(material) ? material[0] : material
  if (!one) throw new Error('The mesh wears nothing')
  return one
}

const box = () =>
  testEngine.object.mesh(testEngine.geometry.box(1, 1, 1), testEngine.material.meshBasic({}))

/** A level's root in a world's scene, and a mesh under an actor's node under it. */
function level() {
  const scene = new testEngine.Scene()
  const root = testEngine.object.group()
  const actor = testEngine.object.group()
  const mesh = box()
  scene.add(root)
  root.add(actor)
  actor.add(mesh)
  return { scene, root, actor, mesh }
}

/** How many builds of `path` landed: one per wearer an edit reaches. */
function counting(path: string) {
  let builds = 0
  const off = onMaterialBuilt(built => void (built === path && (builds += 1)))
  return { builds: () => builds, off }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 20))

afterEach(() => {
  holding(null)
  forgetMaterials()
})

/** A graph of one vector parameter holding `value` (of `width`, or four), built: only the nodes
 *  an output reaches are. */
function vectorGraph(value: number[], width?: 2 | 3) {
  const node = { id: 'wet', kind: 'vectorParameter', x: 0, y: 0, inputs: {}, width }
  const graph = {
    nodes: [{ ...node, props: { name: 'wet', value } }],
    outputs: { baseColor: { node: 'wet', output: 0 } },
  }
  return buildGraph(testEngine, resolveGraph(graph), 'surface', new Map())
}

describe('a material file’s graph for the engine', () => {
  it('resolves a static switch to the side it picks, and leaves out what no output reaches', () => {
    let file = newMaterial()
    const place = (kind: string, props = {}) => {
      const added = addNode(file, table, kind, { x: 0, y: 0 }, props)
      file = added.file
      return added.id
    }
    const red = place('constant', { value: [1, 0, 0] })
    const blue = place('constant', { value: [0, 0, 1] })
    const toggle = place(STATIC_SWITCH, { name: 'Red', value: false })
    place('abs')
    file = connect(file, table, { node: red, output: 0 }, { node: toggle, input: 'true' })
    file = connect(file, table, { node: blue, output: 0 }, { node: toggle, input: 'false' })
    file = connect(file, table, { node: toggle, output: 0 }, { output: 'baseColor' })
    const resolved = resolveGraph(file.graph ?? { nodes: [], outputs: {} })
    expect(resolved.nodes.map(node => node.id)).toEqual([blue])
    expect(resolved.outputs.baseColor).toEqual({ node: blue, output: 0 })
    expect(resolved.faults).toEqual([])
  })

  it('makes parameters on neutral values and gives theirs by name, so a value is never compiled', () => {
    const resolved = resolveGraph(starter().graph ?? { nodes: [], outputs: {} })
    const built = buildGraph(testEngine, resolved, 'surface', new Map())
    expect(built.faults).toEqual([])
    expect(built.graph?.nodes.find(node => node.kind === 'scalarParameter')?.props.value).toBe(0)
    expect(Object.fromEntries(built.values)).toMatchObject({ Roughness: 0.5, Metallic: 0 })
    const other = buildGraph(
      testEngine,
      resolveGraph(
        withStarterGraph(newMaterial({ ...newMaterial().surface, roughness: 0.9 }), table)
          .graph ?? { nodes: [], outputs: {} },
      ),
      'surface',
      new Map(),
    )
    expect(other.shape).toBe(built.shape)
  })

  it('makes a vector parameter on a neutral value of its declared width', () => {
    const widths: [2 | 3 | undefined, number][] = [
      [2, 2],
      [3, 3],
      [undefined, 4],
    ]
    for (const [width, length] of widths) {
      const built = vectorGraph([0.5, 0.5, 0.5, 0.5], width)
      expect(built.faults).toEqual([])
      expect(built.graph?.nodes[0]?.props.value).toEqual(
        Array.from({ length }, (_, at) => (length === 4 && at === 3 ? 1 : 0)),
      )
      expect(Object.fromEntries(built.values).wet).toHaveLength(length)
    }
    // What `fitsParameter` takes is what a program is made of: two to four numbers.
    expect(fitsParameter('vector', [0.5])).toBe(false)
    expect(fitsParameter('vector', [0.5, 0.5, 0.5, 0.5, 0.5])).toBe(false)
  })

  it('refuses two vector parameters of one name and different widths', () => {
    const node = (id: string, width?: 2 | 3) => ({
      id,
      kind: 'vectorParameter',
      x: 0,
      y: 0,
      inputs: {},
      width,
      props: { name: 'wet', value: [0, 0, 0, 1] },
    })
    const graph = {
      nodes: [node('a'), node('b', 3)],
      outputs: { baseColor: { node: 'a', output: 0 }, emissive: { node: 'b', output: 0 } },
    }
    const built = buildGraph(testEngine, resolveGraph(graph), 'surface', new Map())
    expect(built.graph).toBeNull()
    expect(built.faults.at(-1)).toMatchObject({ node: 'b' })
    expect(built.faults.at(-1)?.message).toContain('one name has one width')
  })

  it('keeps an old vector parameter four numbers wide, whatever its value holds', () => {
    const cases: [number[], number[]][] = [
      [[0.3], [0.3, 0, 0, 1]],
      [
        [0.1, 0.2, 0.3],
        [0.1, 0.2, 0.3, 1],
      ],
      [
        [0.1, 0.2, 0.3, 0.4, 0.5],
        [0.1, 0.2, 0.3, 0.4],
      ],
    ]
    for (const [value, expected] of cases) {
      const built = vectorGraph(value)
      expect(built.faults).toEqual([])
      expect(Object.fromEntries(built.values).wet).toEqual(expected)
      expect(built.graph?.nodes[0]?.props.value).toHaveLength(4)
    }
  })

  it('names the node or the output the engine refuses, and leaves the graph out', () => {
    const file = withStarterGraph({ ...newMaterial(), domain: 'lightFunction' }, table)
    const sample = addNode(file, table, 'textureSample', { x: 0, y: 0 }, {}, 'Images/gone.png')
    const wired = connect(
      sample.file,
      table,
      { node: sample.id, output: 0 },
      { output: 'emissive' },
    )
    const built = buildGraph(
      testEngine,
      resolveGraph(wired.graph ?? { nodes: [], outputs: {} }),
      'lightFunction',
      new Map(),
    )
    expect(built.graph).toBeNull()
    expect(built.faults[0]).toMatchObject({
      node: sample.id,
      message: 'Images/gone.png could not be read',
    })
  })
})

describe('material files worn by the scene', () => {
  it('resolves an instance of an instance: the overrides nearest the file win', async () => {
    const files = {
      'Materials/Base.mtlx': starter(),
      'Materials/Red.mtlx': {
        ...newInstance('Materials/Base.mtlx'),
        overrides: { BaseColor: [1, 0, 0, 1], Roughness: 0.2 },
        properties: { twoSided: true },
      },
      'Materials/Shiny.mtlx': {
        ...newInstance('Materials/Red.mtlx'),
        overrides: { Roughness: 0.05 },
      },
    }
    const { file, chain } = await resolveMaterial('Materials/Shiny.mtlx', assets, reading(files))
    expect(chain).toEqual(['Materials/Shiny.mtlx', 'Materials/Red.mtlx', 'Materials/Base.mtlx'])
    const values = Object.fromEntries(
      (file.graph?.nodes ?? []).map(node => [node.props.name, node.props.value]),
    )
    expect(values).toEqual({ BaseColor: [1, 0, 0, 1], Roughness: 0.05, Metallic: 0 })
    expect(file.properties).toMatchObject({ twoSided: true, blendMode: 'opaque' })
  })

  it('refuses a chain that loops and an instance with no parent', async () => {
    const files = {
      'Materials/A.mtlx': newInstance('Materials/B.mtlx'),
      'Materials/B.mtlx': newInstance('Materials/A.mtlx'),
      'Materials/C.mtlx': newInstance(''),
    }
    await expect(resolveMaterial('Materials/A.mtlx', assets, reading(files))).rejects.toThrow(
      /loop/,
    )
    await expect(resolveMaterial('Materials/C.mtlx', assets, reading(files))).rejects.toThrow(
      /no parent/,
    )
  })

  it('draws a material calling a function as one graph, the function in its chain', async () => {
    const fn = newFunction()
    let file: MaterialFile = { ...newMaterial(), graph: { nodes: [], outputs: {} } }
    const added = addNode(file, table, FUNCTION_CALL, { x: 0, y: 0 })
    file = callFunction(added.file, added.id, 'Functions/Glow.mtlx', functionPins(fn))
    file = connect(file, table, { node: added.id, output: 0 }, { output: 'emissive' })
    const files = { 'Materials/Lamp.mtlx': file, 'Functions/Glow.mtlx': fn }

    const resolved = await resolveMaterial('Materials/Lamp.mtlx', assets, reading(files))

    expect(resolved.chain).toEqual(['Materials/Lamp.mtlx', 'Functions/Glow.mtlx'])
    expect(resolved.faults).toEqual([])
    expect(resolved.file.graph?.nodes.map(one => one.kind)).toEqual(['constant'])
    const built = await buildMaterialFile(testEngine, resolved.file, assets, false)
    expect(built.faults).toEqual([])
    expect(built.material.graph).toBeTruthy()
  })

  it('refuses a function as an instance’s parent, and previews one alone', async () => {
    const files = {
      'Functions/Glow.mtlx': newFunction(),
      'Materials/Odd.mtlx': newInstance('Functions/Glow.mtlx'),
    }
    await expect(resolveMaterial('Materials/Odd.mtlx', assets, reading(files))).rejects.toThrow(
      /function/,
    )
    const alone = await resolveMaterial('Functions/Glow.mtlx', assets, reading(files))
    expect(Object.keys(alone.file.graph?.outputs ?? {})).toEqual(['emissive'])
  })

  it('makes a post-process material where it joins the image, and a volume', async () => {
    const post = await buildMaterialFile(
      testEngine,
      {
        ...starter(),
        domain: 'postProcess',
        graph: { nodes: [], outputs: {} },
        properties: MaterialProperties.parse({
          blendableLocation: 'sceneColorBeforeBloom',
          blendablePriority: 2,
        }),
      },
      assets,
      false,
    )
    expect(post.material.kind).toBe('postProcess')
    expect(post.material.blendableLocation).toBe('sceneColorBeforeBloom')
    expect(post.material.blendablePriority).toBe(2)
    const volume = await buildMaterialFile(
      testEngine,
      { ...newMaterial(), domain: 'volume' },
      assets,
      false,
    )
    expect(volume.material.domain).toBe('volume')
  })

  it('lights a graph by its own shading model, or lets the graph pick it', async () => {
    const lit = await buildMaterialFile(testEngine, starter(), assets, false)
    expect(lit.material.shadingModel).toBe('defaultLit')
    const picked = await buildMaterialFile(
      testEngine,
      {
        ...starter(),
        properties: MaterialProperties.parse({ shadingModel: 'fromMaterialExpression' }),
      },
      assets,
      false,
    )
    expect(picked.material.shadingModel).toBe('fromMaterialExpression')
  })

  it('joins a post-process file to an image until it is let go', async () => {
    const blendables = new testEngine.Blendables()
    const post: MaterialFile = { ...starter(), domain: 'postProcess' }
    holding(reading({ 'Materials/Grade.mtlx': post }))

    const worn = wearBlendable(testEngine, blendables, 'Materials/Grade.mtlx', 0.5, assets)

    await expect.poll(() => blendables.size).toBe(1)
    expect(blendables.entries[0]?.weight).toBe(0.5)
    worn.release()
    expect(blendables.size).toBe(0)
  })

  // A domain's own few fields are what its build writes: an edit of one reaches the image.
  it('follows an edit of a post-process file’s own fields', async () => {
    const blendables = new testEngine.Blendables()
    const grade = (blendablePriority: number): MaterialFile => ({
      ...starter(),
      domain: 'postProcess',
      properties: MaterialProperties.parse({ blendablePriority }),
    })
    const files: Record<string, MaterialAsset> = { 'Materials/Grade.mtlx': grade(1) }
    holding(reading(files))
    const worn = wearBlendable(testEngine, blendables, 'Materials/Grade.mtlx', 1, assets)
    await expect.poll(() => blendables.entries[0]?.material.blendablePriority).toBe(1)

    files['Materials/Grade.mtlx'] = grade(3)
    materialChanged('Materials/Grade.mtlx')

    await expect.poll(() => blendables.entries[0]?.material.blendablePriority).toBe(3)
    worn.release()
  })

  it('draws the blend modes and domains with the engine’s fields', async () => {
    const masked = await buildMaterialFile(
      testEngine,
      {
        ...starter(),
        properties: MaterialProperties.parse({
          blendMode: 'masked',
          twoSided: true,
          opacityMaskClipValue: 0.6,
        }),
      },
      assets,
      false,
    )
    expect(masked.material.opacityMaskClipValue).toBe(0.6)
    expect(masked.material.side).toBe('double')
    expect(masked.material.graph).toBeDefined()
    const glass = await buildMaterialFile(
      testEngine,
      {
        ...newMaterial(),
        properties: MaterialProperties.parse({ blendMode: 'additive' }),
      },
      assets,
      false,
    )
    expect(glass.material.transparent).toBe(true)
    expect(glass.material.blending).toBe('additive')
    const composed: BlendMode[] = ['alphaComposite', 'alphaHoldout']
    for (const blendMode of composed) {
      const built = await buildMaterialFile(
        testEngine,
        { ...newMaterial(), properties: MaterialProperties.parse({ blendMode }) },
        assets,
        false,
      )
      expect(built.material.transparent).toBe(true)
      expect(built.material.blending).toBe(blendMode)
    }
    const light = await buildMaterialFile(
      testEngine,
      { ...starter(), domain: 'lightFunction', graph: undefined },
      assets,
      false,
    )
    expect(light.material.kind).toBe('lightFunction')
  })

  it('follows an edit of the parent: values in place, a new material for a new shape', async () => {
    const files: Record<string, MaterialAsset> = {
      'Materials/Base.mtlx': starter(),
      'Materials/Red.mtlx': {
        ...newInstance('Materials/Base.mtlx'),
        overrides: { Roughness: 0.2 },
      },
    }
    holding(reading(files))
    const { mesh } = level()
    wearMaterialFile(testEngine, mesh, 'Materials/Red.mtlx', false, assets)
    await expect.poll(() => worn(mesh).graph).toBeDefined()
    const first = worn(mesh)

    files['Materials/Base.mtlx'] = {
      ...starter(),
      surface: { ...starter().surface, kind: 'standard', color: '#00ff00' },
    }
    materialChanged('Materials/Base.mtlx')
    await settle()
    expect(worn(mesh)).toBe(first)

    files['Materials/Base.mtlx'] = {
      ...starter(),
      properties: MaterialProperties.parse({ blendMode: 'translucent' }),
    }
    materialChanged('Materials/Base.mtlx')
    await expect.poll(() => worn(mesh) !== first).toBe(true)
    expect(worn(mesh).transparent).toBe(true)
  })

  // Its last build was freed as the new one went on, while a frame waiting on the device — a new
  // shape compiles — may still draw it.
  it('frees the build a new shape replaced after the next frame', async () => {
    const files: Record<string, MaterialAsset> = { 'Materials/Glass.mtlx': starter() }
    holding(reading(files))
    const { world, frame } = framedWorld()
    const { mesh } = level()
    wearMaterialFile(testEngine, mesh, 'Materials/Glass.mtlx', false, assets, undefined, world)
    await expect.poll(() => worn(mesh).graph).toBeDefined()
    const first = worn(mesh)
    const freed = vi.spyOn(first, 'dispose')

    files['Materials/Glass.mtlx'] = {
      ...starter(),
      properties: MaterialProperties.parse({ blendMode: 'translucent' }),
    }
    materialChanged('Materials/Glass.mtlx')
    await expect.poll(() => worn(mesh) !== first).toBe(true)
    expect(freed).not.toHaveBeenCalled()
    frame()
    expect(freed).toHaveBeenCalledOnce()
  })

  it('lets a script change one wearer alone, kept through the file’s rebuilds', async () => {
    const files: Record<string, MaterialAsset> = { 'Materials/Plain.mtlx': newMaterial() }
    holding(reading(files))
    const dress = () => {
      const { mesh } = level()
      wearMaterialFile(testEngine, mesh, 'Materials/Plain.mtlx', false, assets)
      return mesh
    }
    const mine = dress()
    const other = dress()
    await expect.poll(() => wornMaterial(mine)?.parameters().length ?? 0).toBeGreaterThan(0)
    const handle = wornMaterial(mine)

    handle?.set('roughness', 0.1)

    await expect.poll(() => worn(mine).roughness).toBeCloseTo(0.1)
    expect(worn(other).roughness).toBeCloseTo(0.5)
    expect(() => handle?.set('nothing', 1)).toThrow(/no parameter/)
    expect(() => handle?.set('roughness', '#fff')).toThrow(/scalar/)
    files['Materials/Plain.mtlx'] = {
      ...newMaterial(),
      surface: { ...newMaterial().surface, metalness: 1 },
    }
    materialChanged('Materials/Plain.mtlx')
    await expect.poll(() => worn(mine).metalness).toBe(1)
    expect(worn(mine).roughness).toBeCloseTo(0.1)
    handle?.reset()
    await expect.poll(() => worn(mine).roughness).toBeCloseTo(0.5)
  })
})

describe('wearers that leave the scene', () => {
  const PLAIN = 'Materials/Plain.mtlx'

  it('builds again no wearer whose actor left the scene, and frees what it wore', async () => {
    holding(reading({ [PLAIN]: newMaterial() }))
    const { actor, mesh } = level()
    const built = counting(PLAIN)
    wearMaterialFile(testEngine, mesh, PLAIN, false, assets)
    await expect.poll(built.builds).toBe(1)
    const dispose = vi.spyOn(worn(mesh), 'dispose')

    // Taken out for good, as a level lets go of it (`leaveForGood`).
    actor.removeFromParent()
    unwearMaterialFile(mesh)
    materialChanged(PLAIN)
    await settle()

    expect(built.builds()).toBe(1)
    expect(dispose).toHaveBeenCalled()
    built.off()
  })

  it('lets a destroyed run go without reading its nodes', async () => {
    holding(reading({ [PLAIN]: newMaterial() }))
    const { root, mesh } = level()
    const built = counting(PLAIN)
    wearMaterialFile(testEngine, mesh, PLAIN, false, assets)
    await expect.poll(built.builds).toBe(1)

    root.destroy()

    expect(() => materialChanged(PLAIN)).not.toThrow()
    built.off()
  })

  // Its node destroyed with no one letting go of what it wore, it was read and built again at the
  // next edit of its file, only to be dropped then.
  it('drops a wearer whose node was destroyed at its file’s next edit, building nothing', async () => {
    let reads = 0
    holding(async () => {
      reads += 1
      return newMaterial()
    })
    const { root, mesh } = level()
    const built = counting(PLAIN)
    wearMaterialFile(testEngine, mesh, PLAIN, false, assets)
    await expect.poll(built.builds).toBe(1)
    const dispose = vi.spyOn(worn(mesh), 'dispose')

    root.destroy()
    materialChanged(PLAIN)
    await settle()

    expect(reads).toBe(1)
    expect(dispose).toHaveBeenCalled()
    built.off()
  })

  it('frees a build that lands after its wearer went, and dresses nothing with it', async () => {
    let open = () => {}
    const gate = new Promise<void>(resolve => (open = resolve))
    holding(async () => {
      await gate
      return newMaterial()
    })
    const { actor, mesh } = level()
    const own = worn(mesh)
    const proto: Material = Object.getPrototypeOf(own)
    const dispose = vi.spyOn(proto, 'dispose')
    wearMaterialFile(testEngine, mesh, PLAIN, false, assets)
    // The build under way, its file being read.
    await settle()

    actor.removeFromParent()
    unwearMaterialFile(mesh)
    open()
    await settle()

    expect(worn(mesh)).toBe(own)
    expect(dispose.mock.contexts.some(material => material !== own)).toBe(true)
    dispose.mockRestore()
  })

  it('keeps a light function on a light not placed in a scene yet', async () => {
    const file: MaterialFile = { ...starter(), domain: 'lightFunction', graph: undefined }
    holding(reading({ 'Materials/Stripes.mtlx': file }))
    const spot = testEngine.light.spot({ castShadow: false })
    const built = counting('Materials/Stripes.mtlx')
    void wearLightFunction(testEngine, spot, 'Materials/Stripes.mtlx', assets)

    await expect.poll(built.builds).toBe(1)
    expect(spot.lightFunction).not.toBeNull()
    built.off()
  })

  it('leaves a light function stage the preview took out of its scene', async () => {
    const file: MaterialFile = { ...starter(), domain: 'lightFunction', graph: undefined }
    holding(reading({ 'Materials/Stripes.mtlx': file }))
    const scene = new testEngine.Scene()
    const stage: Object3D = testEngine.object.group()
    const spot = testEngine.light.spot({ castShadow: false })
    stage.add(spot)
    scene.add(stage)
    const built = counting('Materials/Stripes.mtlx')
    void wearLightFunction(testEngine, spot, 'Materials/Stripes.mtlx', assets)
    await expect.poll(built.builds).toBe(1)

    stage.removeFromParent()
    unwearMaterialFile(spot)
    materialChanged('Materials/Stripes.mtlx')
    await settle()

    expect(built.builds()).toBe(1)
    built.off()
  })
})

describe('a level of many meshes wearing files', () => {
  // Each object let go copied and walked every wearer of every view: a level of thousands of meshes
  // stalled the page on every stop of its game.
  it('lets go of one object without a walk of every other wearer', () => {
    holding(reading({ 'Materials/Plain.mtlx': newMaterial() }))
    const { root } = level()
    const meshes = Array.from({ length: 200 }, () => {
      const mesh = box()
      root.add(mesh)
      wearMaterialFile(testEngine, mesh, 'Materials/Plain.mtlx', false, assets)
      return mesh
    })
    const iterate = Set.prototype[Symbol.iterator]
    let walked = 0
    const walks = vi.spyOn(Set.prototype, Symbol.iterator).mockImplementation(function (
      this: Set<unknown>,
    ) {
      walked += this.size
      return iterate.call(this)
    })

    for (const mesh of meshes) unwearMaterialFile(mesh)
    walks.mockRestore()

    expect(walked).toBeLessThan(meshes.length)
    expect(meshes.filter(mesh => wornMaterial(mesh) !== null)).toEqual([])
  })
})

describe('one material file worn by several meshes of one world', () => {
  const ROCK = 'Materials/Rock.mtlx'

  /** Four meshes of one scene's level wearing `ROCK`, and the images read for them. */
  function wearers() {
    const loads = vi
      .spyOn(testEngine.loader, 'texture')
      .mockImplementation(async () => testEngine.texture.data(new Uint8Array(4), 1, 1))
    const { scene, root } = level()
    const meshes = [0, 1, 2, 3].map(() => {
      const mesh = box()
      root.add(mesh)
      wearMaterialFile(testEngine, mesh, ROCK, false, assets)
      return mesh
    })
    return { scene, meshes, loads }
  }

  it('is built once per edit and reads each image once, for all of them', async () => {
    const files: Record<string, MaterialAsset> = {
      [ROCK]: { ...newMaterial(), surface: { ...newMaterial().surface, map: 'Textures/Rock.png' } },
    }
    holding(reading(files))
    const { meshes, loads } = wearers()
    const first = meshes[0]
    if (!first) throw new Error('No mesh')
    await expect.poll(() => worn(first).map).toBeTruthy()
    for (const mesh of meshes) await expect.poll(() => worn(mesh)).toBe(worn(first))
    expect(loads).toHaveBeenCalledTimes(1)

    const made = vi.spyOn(testEngine.material, 'meshStandard')
    files[ROCK] = { ...newMaterial(), properties: MaterialProperties.parse({ twoSided: true }) }
    materialChanged(ROCK)
    await expect.poll(() => worn(first).side).toBe('double')
    for (const mesh of meshes) await expect.poll(() => worn(mesh)).toBe(worn(first))
    expect(made.mock.calls.filter(([parameters]) => !isTrial(parameters))).toHaveLength(1)
    made.mockRestore()
    loads.mockRestore()
  })

  // Read at the URL it had, the picture was the same shape: written in place, the old texture kept.
  it('reads a picture written since again and puts the new texture on all of them', async () => {
    const ROCK_PICTURE = 'Textures/Rock.png'
    let revision = 0
    const revised: AssetSource = {
      ...assets,
      url: async path => `memory:${path}?r=${path === ROCK_PICTURE ? revision : 0}`,
    }
    const freed: ReturnType<typeof vi.fn>[] = []
    const loads = vi.spyOn(testEngine.loader, 'texture').mockImplementation(async () => {
      const texture = testEngine.texture.data(new Uint8Array(4), 1, 1)
      const dispose = vi.fn()
      texture.dispose = dispose
      freed.push(dispose)
      return texture
    })
    holding(
      reading({
        [ROCK]: { ...newMaterial(), surface: { ...newMaterial().surface, map: ROCK_PICTURE } },
      }),
    )
    const { root } = level()
    const meshes = [0, 1].map(() => {
      const mesh = box()
      root.add(mesh)
      wearMaterialFile(testEngine, mesh, ROCK, false, revised)
      return mesh
    })
    const [first, second] = meshes
    if (!first || !second) throw new Error('No mesh')
    await expect.poll(() => worn(first).map).toBeTruthy()
    const before = worn(first).map

    pictureChanged('Textures/Other.png')
    await settle()
    expect(worn(first).map).toBe(before)

    revision = 1
    pictureChanged(ROCK_PICTURE)
    await expect.poll(() => worn(first).map).not.toBe(before)
    await expect.poll(() => worn(second)).toBe(worn(first))
    expect(loads).toHaveBeenLastCalledWith(`memory:${ROCK_PICTURE}?r=1`)
    expect(loads).toHaveBeenCalledTimes(2)
    // The first revision's texture is let go once both wear the second; the second is kept.
    await expect.poll(() => freed[0]?.mock.calls.length).toBe(1)
    expect(freed[1]).not.toHaveBeenCalled()
    loads.mockRestore()
  })

  it('writes a value edit once into the material its wearers share, and tells it once', async () => {
    const files: Record<string, MaterialAsset> = { [ROCK]: starter() }
    holding(reading(files))
    const { meshes, loads } = wearers()
    const [first] = meshes
    if (!first) throw new Error('No mesh')
    const own = worn(first)
    await expect.poll(() => worn(first)).not.toBe(own)
    for (const mesh of meshes) await expect.poll(() => worn(mesh)).toBe(worn(first))
    const graph = worn(first).graph
    if (!graph) throw new Error('No graph')
    const set = vi.spyOn(graph, 'set')
    const built = counting(ROCK)

    files[ROCK] = { ...starter(), surface: { ...starter().surface } }
    materialChanged(ROCK)
    await settle()
    const values = set.mock.calls.length
    expect(values).toBeGreaterThan(0)
    expect(values).toBeLessThan(meshes.length * 2)
    expect(built.builds()).toBe(1)
    built.off()
    loads.mockRestore()
  })

  it('frees the build its last wearer lets go of, and no sooner', async () => {
    holding(reading({ [ROCK]: newMaterial() }))
    const { meshes, loads } = wearers()
    const [one] = meshes
    if (!one) throw new Error('No mesh')
    const own = worn(one)
    await expect.poll(() => worn(one)).not.toBe(own)
    for (const mesh of meshes) await expect.poll(() => worn(mesh)).toBe(worn(one))
    const dispose = vi.spyOn(worn(one), 'dispose')

    for (const mesh of meshes.slice(1)) unwearMaterialFile(mesh)
    expect(dispose).not.toHaveBeenCalled()
    unwearMaterialFile(one)
    expect(dispose).toHaveBeenCalledTimes(1)
    loads.mockRestore()
  })
})
