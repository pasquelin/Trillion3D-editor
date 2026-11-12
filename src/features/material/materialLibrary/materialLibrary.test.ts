import type { GraphProblem, GraphReadingOptions, MaterialGraph } from 'trillion3d'
import { describe, expect, it, vi } from 'vitest'
import { costMaterial, inspectMaterial } from '@/engine/materialCheck'
import {
  MaterialAsset,
  newMaterial,
  type GraphNodeDoc,
  type MaterialFile,
} from '@/model/materialAsset'
import { materialText, readMaterialText } from '@/model/materialMtlx'
import { MaterialNodeTable, inputsOf } from '@/model/materialNodeTable'
import materialTableJson from '../../../../public/engine/material-graph.json'
import {
  MATERIAL_FAMILIES,
  MATERIAL_TEMPLATES,
  templateAsset,
  templateDomain,
} from '../materialTemplates'

/** The counts the mocked engine was asked for. */
const counted = vi.hoisted(() => ({ asked: 0 }))

/** The engine's own check, from its pinned sources, with no GPU: what `material.check` runs. */
vi.mock('@/engine/loadEngine', async () => {
  const graphApi = '#engine/packages/sdk-core/src/world/material/graph/api.ts'
  const check = '#engine/packages/sdk-browser/src/materials/graph/graphCode.ts'
  const { Texture } = await import('#engine/packages/sdk-core/src/world/texture/texture.ts')
  // Named through a variable, these keep the engine's browser sources out of the typecheck.
  const { MaterialGraph: Graph } = (await import(/* @vite-ignore */ graphApi)) as {
    MaterialGraph: new (domain: string) => MaterialGraph
  }
  const { checkGraph } = (await import(/* @vite-ignore */ check)) as {
    checkGraph: (graph: MaterialGraph, reading: GraphReadingOptions) => GraphProblem[]
  }
  const engine = {
    material: {
      graph: (domain: string) => new Graph(domain),
      check: async (graph: MaterialGraph, options: GraphReadingOptions = {}) =>
        checkGraph(graph, options),
      cost: async () => {
        counted.asked += 1
        return { counted: counted.asked }
      },
    },
    texture: { data: () => new Texture() },
  }
  return { loadEngine: async () => engine }
})

const TABLE = MaterialNodeTable.parse(materialTableJson)

const ESSENTIALS = [
  'default',
  'metal',
  'glass',
  'emissive',
  'graph',
  'lightFunction',
  'postProcess',
  'volume',
  'function',
  'instance',
]

const built = MATERIAL_TEMPLATES.map(id => ({ id, asset: templateAsset(id, TABLE, 'Parent.mtlx') }))
const files = built.flatMap(({ id, asset }) =>
  asset.type === 'material' ? [{ id, file: asset }] : [],
)
const graphs = files.filter(({ file }) => file.graph)

/** The nodes `output` reads, walking up the wires. */
function reachedBy(file: MaterialFile, output: string): GraphNodeDoc[] {
  const nodes = new Map(file.graph?.nodes.map(node => [node.id, node]))
  const seen = new Map<string, GraphNodeDoc>()
  const walk = (id: string | undefined) => {
    const node = id ? nodes.get(id) : undefined
    if (!node || seen.has(node.id)) return
    seen.set(node.id, node)
    for (const pin of Object.values(node.inputs)) walk(pin.node)
  }
  walk(file.graph?.outputs[output]?.node)
  return [...seen.values()]
}

/** What the passes that cut a mask do not have: `maskProgram.ts` refuses such a graph at draw. */
const BLIND_TO = [
  'worldPosition',
  'cameraPosition',
  'objectPosition',
  'cameraVector',
  'vertexNormal',
  'pixelNormal',
  'vertexColor',
  'fresnel',
]

describe('the domain a template says it has', () => {
  // The library asks this before building: a wrong answer shows a sphere for a post-process.
  it.each(MATERIAL_TEMPLATES.map(id => [id]))('%s is what its file holds', id => {
    const asset = templateAsset(id, TABLE, 'Parent.mtlx')
    expect(templateDomain(id)).toBe(asset.type === 'material' ? asset.domain : null)
  })
})

/** A graph the real compiler refuses: a noise read at two numbers. */
function noiseAtTwoNumbers(): MaterialFile {
  return {
    ...newMaterial(),
    graph: {
      nodes: [
        { id: 'n1', kind: 'texCoord', x: 0, y: 0, props: {}, inputs: {} },
        {
          id: 'n2',
          kind: 'noise',
          x: 0,
          y: 0,
          props: { ...TABLE.nodes.noise?.props },
          inputs: { position: { node: 'n1', output: 0 } },
        },
      ],
      outputs: { baseColor: { node: 'n2', output: 0 } },
    },
  }
}

describe('the material library', () => {
  it('is checked by the real compiler, which refuses a noise read at two numbers', async () => {
    const wrong = noiseAtTwoNumbers()
    expect((await inspectMaterial(wrong)).length).toBe(1)
  })

  it('counts a clean file once, from the build its check kept, a faulty one never', async () => {
    const clean = templateAsset('graph', TABLE, 'Parent.mtlx')
    if (clean.type !== 'material') throw new Error('Not a material')
    const before = counted.asked
    // Never checked: counted after its check, once however often it is asked.
    const first = await costMaterial(clean)
    expect(await costMaterial(clean)).toBe(first)
    expect(counted.asked - before).toBe(1)
    const faulty = noiseAtTwoNumbers()
    expect(await costMaterial(faulty)).toBeNull()
    expect(counted.asked - before).toBe(1)
  })

  it('offers at least 150 templates', () => {
    expect(MATERIAL_TEMPLATES.length).toBeGreaterThanOrEqual(150)
  })

  it('opens on the essentials, the same ids in the same order', () => {
    expect(MATERIAL_FAMILIES[0]?.id).toBe('essentials')
    expect(MATERIAL_FAMILIES[0]?.templates).toEqual(ESSENTIALS)
  })

  it('lists every template in exactly one family, each family once', () => {
    const listed = MATERIAL_FAMILIES.flatMap(family => family.templates)
    expect(new Set(listed).size).toBe(listed.length)
    expect([...listed].sort()).toEqual([...MATERIAL_TEMPLATES].sort())
    const families = MATERIAL_FAMILIES.map(family => family.id)
    expect(new Set(families).size).toBe(families.length)
  })

  it.each(built)('$id parses as a material asset', ({ asset }) => {
    expect(MaterialAsset.parse(asset)).toEqual(asset)
  })

  it.each(files)('$id survives its file', ({ file }) => {
    expect(
      readMaterialText(materialText(file, 'Materials/x.mtlx'), 'Materials/x.mtlx').asset,
    ).toEqual(file)
  })

  it.each(graphs)('$id wires only what its domain reads and its nodes have', ({ file }) => {
    const read = TABLE.domains[file.domain] ?? []
    expect(read).toEqual(expect.arrayContaining(Object.keys(file.graph?.outputs ?? {})))
    for (const node of file.graph?.nodes ?? []) {
      expect(inputsOf(TABLE, node)).toEqual(expect.arrayContaining(Object.keys(node.inputs)))
      expect(Object.keys(TABLE.nodes[node.kind]?.props ?? {})).toEqual(
        expect.arrayContaining(Object.keys(node.props)),
      )
    }
  })

  it.each(graphs)('$id leaves no node off its outputs', ({ file }) => {
    const used = new Set(
      Object.keys(file.graph?.outputs ?? {}).flatMap(output =>
        reachedBy(file, output).map(node => node.id),
      ),
    )
    expect(file.graph?.nodes.filter(node => !used.has(node.id)).map(node => node.kind)).toEqual([])
  })

  it.each(graphs)('$id names each parameter once', ({ file }) => {
    const names = file.graph?.nodes.flatMap(node =>
      /Parameter$/.test(node.kind) ? [String(node.props.name)] : [],
    )
    expect(new Set(names).size).toBe(names?.length)
  })

  it.each(graphs)('$id compiles with the engine', async ({ file }) => {
    expect(await inspectMaterial(file)).toEqual([])
  })

  it('cuts its masks with what a raster has', () => {
    const masked = graphs.filter(({ file }) => file.graph?.outputs.opacityMask)
    expect(masked.length).toBeGreaterThan(0)
    for (const { file } of masked) {
      const read = reachedBy(file, 'opacityMask')
      expect(read.filter(node => BLIND_TO.includes(node.kind))).toEqual([])
      expect(read.filter(node => node.kind === 'noise' && !node.inputs.position)).toEqual([])
    }
  })

  it('gives a voxel of a volume no coordinates, it has none', () => {
    for (const { file } of graphs.filter(({ file }) => file.domain === 'volume'))
      expect(file.graph?.nodes.filter(node => node.kind === 'texCoord')).toEqual([])
  })

  it('draws no graph on a kind that cannot wear one', () => {
    const undrawn = graphs.filter(({ file }) =>
      ['toon', 'shadow'].includes(file.surface.kind ?? ''),
    )
    expect(undrawn).toEqual([])
  })

  it('keeps water and thin glass see-through: a wired volume asks for no base over it', () => {
    const SEE_THROUGH = ['absorptionCoefficients', 'transmittanceColor']
    for (const { file } of graphs.filter(({ file }) =>
      SEE_THROUGH.some(output => file.graph?.outputs[output]),
    ))
      expect(file.graph?.outputs.opacity).toBeDefined()
  })
})
