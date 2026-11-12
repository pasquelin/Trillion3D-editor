/**
 * The engine's material graph as one JSON file, `public/engine/material-graph.json`, read by the
 * material editor to draw its palette, its pins and its outputs, and by agents to know every node —
 * generated from the engine's own tables so it never drifts:
 * - `nodes`: every node kind (`NODE_SPECS`): its input wires (the `required` ones), the properties
 *   it starts with, the component masks of its outputs, and the engine's sentence for its call;
 * - `outputs`: every output of a graph (`GRAPH_OUTPUTS`), its type and the value it falls back to;
 * - `domains`: the outputs each domain reads (`DOMAIN_OUTPUTS`);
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
export { NODE_SPECS, NOISE_FUNCTIONS, VECTOR_NOISE_FUNCTIONS } from '${ENGINE}/${GRAPH}/nodeSpecs.ts'
export { GRAPH_OUTPUTS, DOMAIN_OUTPUTS, GRAPH_SHADING_MODELS } from '${ENGINE}/${GRAPH}/outputs.ts'
`

/** The declarations whose methods are the node calls, read for their documentation. */
const CALLS = ['math.d.ts', 'inputs.d.ts', 'wired.d.ts'].map(file =>
  resolve(ENGINE_TYPES, 'sdk-core/src/world/material/graph', file),
)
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
    vectorNoiseFunctions: plain(tables.VECTOR_NOISE_FUNCTIONS),
    sceneTextures: literals(program, POST, 'SceneTextureId'),
  }
  await writeFile(OUT, `${JSON.stringify(out)}\n`)
  console.log(`engine material graph: ${Object.keys(nodes).length} nodes → ${OUT}`)
}

if (import.meta.main) await main()
