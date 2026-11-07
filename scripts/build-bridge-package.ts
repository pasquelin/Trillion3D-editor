/**
 * The MCP bridge (`bridge/server.ts`) as one Node file in `packages/trillion3d-mcp/dist/`, the
 * package a visitor of the published editor runs with `npx`: their Claude then drives the editor
 * open in their browser. Its own `package.json` takes the editor's version; publishing is left to
 * a person (`npm publish` in that folder).
 *
 *   pnpm bridge:package
 */
import { build } from 'esbuild'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { ROOT } from './engine.ts'

const PACKAGE = resolve(ROOT, 'packages/trillion3d-mcp')
const OUT = resolve(PACKAGE, 'dist/trillion3d-mcp.mjs')

type Manifest = { version: string } & Record<string, unknown>

async function manifest(path: string): Promise<Manifest> {
  const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || !('version' in parsed))
    throw new Error(`${path} has no version`)
  // Checked just above: an object with a version, whatever else it holds.
  return parsed as Manifest
}

const editor = await manifest(resolve(ROOT, 'package.json'))
const own = await manifest(resolve(PACKAGE, 'package.json'))
if (own.version !== editor.version) {
  own.version = editor.version
  await writeFile(resolve(PACKAGE, 'package.json'), `${JSON.stringify(own, null, 2)}\n`)
}

await rm(resolve(PACKAGE, 'dist'), { recursive: true, force: true })
await build({
  entryPoints: [resolve(ROOT, 'bridge/server.ts')],
  outfile: OUT,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20.11',
  legalComments: 'none',
  // `ws` and parts of the MCP SDK are CommonJS: their `require` of Node's own modules needs one.
  banner: {
    js: [
      '#!/usr/bin/env node',
      "import { createRequire as __createRequire } from 'node:module'",
      'const require = __createRequire(import.meta.url)',
    ].join('\n'),
  },
})
console.log(`bridge package: ${OUT}`)
