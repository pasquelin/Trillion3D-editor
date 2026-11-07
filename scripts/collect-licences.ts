/**
 * Builds the offline notices the Licences window shows (`src/shared/licences.json`) from the
 * shipped packages' own manifests and texts — AI Desktop Studio's `collect-licences.mjs`, cut down
 * to what this page ships: its npm packages, the two that end up in its stylesheet, the fonts it
 * serves and the engine it runs on. Run `node scripts/collect-licences.ts` after a dependency moves.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Licence } from '../src/shared/domain/licence.ts'
import { ROOT } from './engine.ts'

const OUTPUT = join(ROOT, 'src', 'shared', 'licences.json')
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

/** Dependencies the bridge runs, on the visitor's machine, and never the page. */
const BRIDGE_ONLY = new Set(['@modelcontextprotocol/sdk', 'ws'])
/** Development dependencies whose code is compiled into the stylesheet the page ships. */
const IN_THE_STYLESHEET = ['daisyui', 'tailwindcss']

const LICENCE_FILES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'COPYING', 'COPYING.md']

function licenceText(root: string): string {
  for (const candidate of LICENCE_FILES) {
    const file = join(root, candidate)
    if (existsSync(file)) return readFileSync(file, 'utf8').trim()
  }
  // Some packages fold the terms into the readme rather than shipping a file of their own.
  const readme = readdirSync(root).find(entry => /^readme\.md$/i.test(entry))
  return readme ? `See ${readme} of the package.` : ''
}

function collect(name: string): Licence {
  const root = join(ROOT, 'node_modules', name)
  if (!existsSync(root)) throw new Error(`${name} is not installed — run pnpm install first`)
  const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const spdx = typeof own.license === 'string' ? own.license : 'UNKNOWN'
  return { name, version: own.version, spdx, text: licenceText(root) }
}

/** The typefaces the page serves for a GUI's text; the Open Font License travels with the files. */
function fontLicences(): Licence[] {
  const folder = join(ROOT, 'public', 'fonts')
  return [
    ['Lato', 'Lato-OFL.txt', 'https://fonts.google.com/specimen/Lato'],
    ['IBM Plex Serif', 'IBMPlex-OFL.txt', 'https://fonts.google.com/specimen/IBM+Plex+Serif'],
    ['IBM Plex Mono', 'IBMPlex-OFL.txt', 'https://fonts.google.com/specimen/IBM+Plex+Mono'],
  ].map(([name = '', notice = '', sources]) => ({
    name,
    // No version: a typeface file carries none, and the window says so in the reader's language.
    spdx: 'OFL-1.1',
    text: readFileSync(join(folder, notice), 'utf8').trim(),
    sources,
  }))
}

/** The engine, from its pinned checkout: its commit is its version. */
function engineLicence(): Licence {
  return {
    name: 'Trillion3D',
    version: String(manifest.trillion3d.commit).slice(0, 7),
    spdx: 'PolyForm-Noncommercial-1.0.0',
    text: readFileSync(join(ROOT, '.engine', 'LICENSE'), 'utf8').trim(),
  }
}

const packages = [
  ...Object.keys(manifest.dependencies).filter(name => !BRIDGE_ONLY.has(name)),
  ...IN_THE_STYLESHEET,
].map(collect)

const licences = [engineLicence(), ...packages, ...fontLicences()].sort((a, b) =>
  a.name.localeCompare(b.name, 'en'),
)

writeFileSync(OUTPUT, `${JSON.stringify(licences, null, 2)}\n`)
console.log(`${licences.length} notices written to ${OUTPUT}`)
