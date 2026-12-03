import { describe, expect, it } from 'vitest'
import { READS_EVERY_FILE } from '@/testing/sourceScan-fixtures'

/** The browser's navigator, or its class's prototype, which holds the same `gpu`. */
const NAVIGATOR = String.raw`(?:navigator|(?:Worker)?Navigator\s*\.\s*prototype)\b`
/** The same, reached through an object first (`window.navigator`). */
const REACHED = String.raw`(?:\w+\s*\??\.\s*)*${NAVIGATOR}`
const probe = (source: string) => new RegExp(source, 'g')

/**
 * Whether this machine can draw with WebGPU is the engine's to say (`detectCapabilities`), asked
 * through `src/engine/webGpuRefusal.ts`: no source of the editor tests the browser itself. Five
 * copies of that test once answered apart from the engine, and differed from it — a browser whose
 * shader language lacked what the engine needs was told it had WebGPU, then failed with no word of
 * it. The tests and their fixtures, which play such browsers, are left out. Each probe reads a
 * file's whole text, a spelling cut across lines included. A text guard cannot follow an alias
 * (`const nav = navigator; nav.gpu`): its `.gpu` reads like any other (`facts.gpu`).
 */
const PROBES: [string, RegExp][] = [
  // `navigator.gpu`, `navigator?.gpu`, `window.navigator.gpu`, `Navigator.prototype.gpu`.
  ['reads navigator.gpu', probe(String.raw`\b${NAVIGATOR}\s*\??\.\s*gpu\b`)],
  // `navigator['gpu']`, `navigator?.["gpu"]`.
  [
    "reads navigator['gpu']",
    probe(String.raw`\b${NAVIGATOR}\s*(?:\?\.)?\s*\[\s*['"\x60]gpu['"\x60]\s*\]`),
  ],
  // `const { gpu } = navigator`, `const { gpu: entry } = window.navigator`.
  ['takes gpu out of navigator', probe(String.raw`\{[^{}]*\bgpu\b[^{}]*\}\s*=\s*${REACHED}`)],
  // `'gpu' in navigator`, `'gpu' in window.navigator`.
  ["tests 'gpu' in navigator", probe(String.raw`['"\x60]gpu['"\x60]\s+in\s+${REACHED}`)],
  // `Reflect.has(navigator, 'gpu')`, `Reflect.get(…)`, `Object.hasOwn(…)`, a descriptor.
  [
    'asks navigator for gpu by name',
    probe(
      String.raw`\b(?:Reflect\.(?:has|get|getOwnPropertyDescriptor)|Object\.(?:hasOwn|getOwnPropertyDescriptor))\s*\(\s*${REACHED}\s*,\s*['"\x60]gpu['"\x60]`,
    ),
  ],
  // Called, passed or bound: any use of the adapter request.
  ['asks for an adapter', probe(String.raw`\brequestAdapter\b`)],
]

/** What `text` holds of a probe, each with the line it starts on. */
const findings = (text: string): [string, number][] =>
  PROBES.flatMap(([what, pattern]) =>
    Array.from(text.matchAll(pattern), (match): [string, number] => [
      what,
      text.slice(0, match.index).split('\n').length,
    ]),
  )

/** Texts a copy of the test could be written as, across lines too, each refused; and texts of the
 *  editor's own that name neither, each let through. */
const REFUSED = [
  'if (!navigator.gpu) return false',
  'const entry = navigator?.gpu',
  'const entry = window.navigator.gpu',
  "const entry = navigator['gpu']",
  'const entry = navigator?.["gpu"]',
  'const { gpu } = navigator',
  'const { gpu: entry } = window.navigator',
  "if (!('gpu' in navigator)) return",
  "if ('gpu' in window.navigator) start()",
  "if (Reflect.has(navigator, 'gpu')) start()",
  'const ask = entry.requestAdapter.bind(entry)',
  'await entry.requestAdapter()',
  'probe(entry.requestAdapter)',
  'const {\n  gpu,\n} = navigator',
  'const entry = navigator\n  .gpu',
  "if (\n  'gpu' in\n  navigator\n) start()",
  "if ('gpu' in Navigator.prototype) start()",
  "if (Reflect.has(Navigator.prototype, 'gpu')) start()",
  "const entry = Object.getOwnPropertyDescriptor(Navigator.prototype, 'gpu')",
  'const { gpu } = Navigator.prototype',
]
const LET_THROUGH = [
  'const refusal = await webGpuRefusal()',
  'navigator.languages.length > 0 ? navigator.languages : [navigator.language]',
  "const { gpu } = await engine.capabilities('gpu')",
  "writeLog('warning', 'viewport', `No WebGPU: ${refusal}`)",
  'const {\n  gpu,\n} = facts',
  'const facts = { gpu: await pageBakes(known) }\nconst lang = navigator.language',
  'function f(facts) {\n  if (facts.gpu) start()\n  const { languages } = navigator',
]

/**
 * Every source of the editor, as text, read through Vite rather than through `fs`: `src` has no
 * filesystem. A glob never returns the module that runs it.
 */
const SOURCES: Record<string, string> = import.meta.glob(
  ['./**/*.{ts,tsx}', '!./**/*{.test,-fixtures}.{ts,tsx}'],
  { query: '?raw', import: 'default', eager: true },
)

/** `./features/x.ts`, as the repository names it. */
const repoPath = (path: string) => path.replace(/^\.\//, 'src/')

describe('the question whether WebGPU can draw here', () => {
  it('is asked of the engine alone, never by a source of the editor', READS_EVERY_FILE, () => {
    const found = Object.entries(SOURCES).flatMap(([path, text]) =>
      findings(text).map(([what, line]) => `${repoPath(path)}:${line} ${what}`),
    )
    expect(found).toEqual([])
  })

  it.each(REFUSED)('refuses %s', text => {
    expect(findings(text)).not.toEqual([])
  })

  it.each(LET_THROUGH)('lets through %s', text => {
    expect(findings(text)).toEqual([])
  })
})
