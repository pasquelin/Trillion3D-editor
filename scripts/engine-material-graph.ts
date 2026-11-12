/**
 * The engine's material graph as one JSON file, `public/engine/material-graph.json`, read by the
 * material editor to draw its palette, its pins and its outputs, and by agents to know every node —
 * generated from the engine's own tables so it never drifts:
 * - `nodes`, `outputs`, `domains`: the engine's own schema of its graph (`MATERIAL_GRAPH_SCHEMA`):
 *   every node kind, its input wires (the `required` ones), the properties it starts with, the
 *   component masks of its outputs and its sentence; every output of a graph, its type and the
 *   value it falls back to; the outputs each domain reads;
 * - `shadingModels`, `noiseFunctions`, `vectorNoiseFunctions`, `sceneTextures`: the words a
 *   property may take.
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
const SCRATCH = resolve(ROOT, 'node_modules/.cache/engine-material-graph')
const GRAPH = 'packages/sdk-core/src/world/material/graph'

const ENTRY = `
export { NOISE_FUNCTIONS, VECTOR_NOISE_FUNCTIONS } from '${ENGINE}/${GRAPH}/nodeSpecs.ts'
export { GRAPH_SHADING_MODELS } from '${ENGINE}/${GRAPH}/outputs.ts'
export { MATERIAL_GRAPH_SCHEMA } from '${ENGINE}/packages/sdk-core/src/llm/materialGraphSchema.ts'
`

/** Where the scene textures a post-process material reads are declared (a module-private list). */
const POST = resolve(ENGINE_TYPES, 'sdk-core/src/world/material/postProcessMaterial.d.ts')

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }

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

/** The table `name` of the graph's schema; a schema without it is refused. */
function tableOf(graph: { [key: string]: Json }, name: string): { [key: string]: Json } {
  const table = graph[name]
  if (!table || typeof table !== 'object' || Array.isArray(table))
    throw new Error(`MATERIAL_GRAPH_SCHEMA has no ${name}`)
  return table
}

async function main(): Promise<void> {
  const tables = await engineTables()
  const program = ts.createProgram([POST], { skipLibCheck: true })
  const graph = plain(tables.MATERIAL_GRAPH_SCHEMA)
  if (!graph || typeof graph !== 'object' || Array.isArray(graph))
    throw new Error('No graph schema')
  const nodes = tableOf(graph, 'nodes')
  const outputs = tableOf(graph, 'outputs')
  const domains = tableOf(graph, 'domains')
  const out = {
    generatedFrom: 'trillion3d',
    nodes,
    outputs,
    domains,
    shadingModels: plain(tables.GRAPH_SHADING_MODELS),
    noiseFunctions: plain(tables.NOISE_FUNCTIONS),
    vectorNoiseFunctions: plain(tables.VECTOR_NOISE_FUNCTIONS),
    sceneTextures: literals(program, POST, 'SceneTextureId'),
  }
  await writeFile(OUT, `${JSON.stringify(out)}\n`)
  console.log(`engine material graph: ${Object.keys(nodes).length} nodes → ${OUT}`)
}

if (import.meta.main) await main()
