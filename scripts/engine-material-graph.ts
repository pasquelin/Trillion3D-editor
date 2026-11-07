/**
 * The engine's material graph as one JSON file, `public/engine/material-graph.json`, read by the
 * material editor to draw its palette, its pins and its outputs, and by agents to know every node —
 * generated from the engine's own tables so it never drifts:
 * - `nodes`: every node kind (`NODE_SPECS`): its input wires (the `required` ones), the properties
 *   it starts with, the component masks of its outputs, and the engine's sentence for its call;
 * - `outputs`: every output of a graph (`GRAPH_OUTPUTS`), its type and the value it falls back to;
 * - `domains`: the outputs each domain reads (`DOMAIN_OUTPUTS`);
 * - `shadingModels`, `noiseFunctions`, `sceneTextures`: the words a property may take.
 *
 * Beside it, `public/engine/material-check.js`: the engine's own graph compiler (`compileGraph`,
 * which needs no GPU), bundled for the page, so the editor names the node a graph is refused at
 * with the engine's words before any world draws it.
 *
 *   node scripts/engine-material-graph.ts
 */
import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { ENGINE, ENGINE_TYPES, ROOT } from './engine.ts'

const OUT = resolve(ROOT, 'public/engine/material-graph.json')
const CHECK_OUT = resolve(ROOT, 'public/engine/material-check.js')
const SCRATCH = resolve(ROOT, 'node_modules/.cache/engine-material-graph')
const GRAPH = 'packages/sdk-core/src/world/material/graph'

const ENTRY = `
export { NODE_SPECS, NOISE_FUNCTIONS } from '${ENGINE}/${GRAPH}/nodeSpecs.ts'
export { GRAPH_OUTPUTS, DOMAIN_OUTPUTS, GRAPH_SHADING_MODELS } from '${ENGINE}/${GRAPH}/outputs.ts'
`

/**
 * The page's checker. A graph is made again from plain data, a texture node holding a stand-in
 * (only its presence is read), and compiled as the surface pass compiles it. A type error the
 * engine names no node for (« arithmetic between float3 and float2 ») is found by compiling each
 * node alone into the emission, in order: the first that fails is the one.
 */
const CHECK_ENTRY = `
import { MaterialGraph } from '${ENGINE}/${GRAPH}/api.ts'
import { Texture } from '${ENGINE}/packages/sdk-core/src/world/texture/texture.ts'
import { compileGraph } from '${ENGINE}/packages/sdk-browser/src/materials/graph/compile.ts'
import { COLOR_SAMPLE_WGSL } from '${ENGINE}/packages/sdk-browser/src/materials/virtual/wgsl.ts'

const stand = new Texture()
const fault = (error, node, output) => ({
  node: typeof error?.details?.node === 'number' ? error.details.node : node,
  output,
  message: error instanceof Error ? error.message : String(error),
})

function made(data, count, into) {
  const g = new MaterialGraph(data.domain)
  for (const [rank, node] of data.nodes.slice(0, count).entries()) {
    try {
      g.addNode(node.kind, node.props, node.inputs, node.texture ? stand : undefined)
    } catch (error) {
      return { error: fault(error, rank, null) }
    }
  }
  if (into) g.output('emissive', { node: count - 1, output: 0 })
  else
    for (const [name, pin] of Object.entries(data.outputs)) {
      try {
        g.output(name, pin)
      } catch (error) {
        return { error: fault(error, null, name) }
      }
    }
  return { graph: g }
}

function compiled(graph, data) {
  try {
    compileGraph(graph, {
      sample: COLOR_SAMPLE_WGSL,
      derivatives: 'neighbours',
      blend: data.blend,
      lit: data.lit,
      translucent: data.blend === 'blend',
    })
    return null
  } catch (error) {
    return error
  }
}

export function checkGraph(data) {
  const whole = made(data, data.nodes.length, false)
  if (whole.error) return [whole.error]
  const error = compiled(whole.graph, data)
  if (!error) return []
  if (typeof error?.details?.node === 'number') return [fault(error, null, null)]
  for (let count = 1; count <= data.nodes.length; count++) {
    const part = made(data, count, true)
    if (part.error) return [part.error]
    const alone = compiled(part.graph, { ...data, blend: 'opaque', lit: false })
    if (alone) return [fault(alone, count - 1, null)]
  }
  return [fault(error, null, null)]
}
`

/** The declarations whose methods are the node calls, read for their documentation. */
const CALLS = ['math.d.ts', 'inputs.d.ts', 'wired.d.ts'].map(file =>
  resolve(ENGINE_TYPES, 'sdk-core/src/world/material/graph', file),
)
const POST = resolve(ENGINE_TYPES, 'sdk-core/src/world/material/postProcessMaterial.d.ts')

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

/** The checker, bundled for the browser beside the engine. */
async function checker(): Promise<void> {
  await mkdir(SCRATCH, { recursive: true })
  const entry = resolve(SCRATCH, 'check.js')
  await writeFile(entry, CHECK_ENTRY)
  await build({
    entryPoints: [entry],
    outfile: CHECK_OUT,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    logLevel: 'warning',
  })
}

async function engineTables(): Promise<Record<string, unknown>> {
  await mkdir(SCRATCH, { recursive: true })
  const entry = resolve(SCRATCH, 'entry.ts')
  const out = resolve(SCRATCH, 'tables.mjs')
  await writeFile(entry, ENTRY)
  await build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'warning',
  })
  return import(`${pathToFileURL(out).href}?t=${Date.now()}`)
}

/** Each method's sentence, by its name: a node kind is the name of the call that adds it. */
function callDocs(program: ts.Program): Record<string, string> {
  const checker = program.getTypeChecker()
  const docs: Record<string, string> = {}
  for (const file of CALLS) {
    const source = program.getSourceFile(file)
    if (!source) throw new Error(`No declarations at ${file}`)
    const visit = (node: ts.Node) => {
      if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
        const symbol = checker.getSymbolAtLocation(node.name)
        const text = symbol ? ts.displayPartsToString(symbol.getDocumentationComment(checker)) : ''
        if (text) docs[node.name.text] = text.replace(/\s+/g, ' ').trim()
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return docs
}

/** The string literals of the union `name` declares in `file`. */
function literals(program: ts.Program, file: string, name: string): string[] {
  const checker = program.getTypeChecker()
  const source = program.getSourceFile(file)
  if (!source) throw new Error(`No declarations at ${file}`)
  let found: ts.TypeAliasDeclaration | undefined
  const visit = (node: ts.Node) => {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === name) found = node
    else ts.forEachChild(node, visit)
  }
  visit(source)
  if (!found) throw new Error(`No ${name} in ${file}`)
  const type = checker.getTypeAtLocation(found.name)
  return (type.isUnion() ? type.types : [type]).flatMap(member =>
    member.isStringLiteral() ? [member.value] : [],
  )
}

/** A table of the engine as plain JSON: its own values, frozen arrays included. */
const plain = (value: unknown): Json => JSON.parse(JSON.stringify(value))

async function main(): Promise<void> {
  const tables = await engineTables()
  const program = ts.createProgram([...CALLS, POST], { skipLibCheck: true })
  const docs = callDocs(program)
  const specs = plain(tables.NODE_SPECS)
  if (!specs || typeof specs !== 'object' || Array.isArray(specs)) throw new Error('NODE_SPECS')
  const nodes: Record<string, Json> = {}
  for (const [kind, spec] of Object.entries(specs)) {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) continue
    nodes[kind] = { ...spec, description: docs[kind] ?? '' }
  }
  const out = {
    generatedFrom: 'trillion3d',
    nodes,
    outputs: plain(tables.GRAPH_OUTPUTS),
    domains: plain(tables.DOMAIN_OUTPUTS),
    shadingModels: plain(tables.GRAPH_SHADING_MODELS),
    noiseFunctions: plain(tables.NOISE_FUNCTIONS),
    sceneTextures: literals(program, POST, 'SceneTextureId'),
  }
  await writeFile(OUT, `${JSON.stringify(out)}\n`)
  await checker()
  console.log(`engine material graph: ${Object.keys(nodes).length} nodes → ${OUT}, ${CHECK_OUT}`)
}

if (import.meta.main) await main()
