import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { ROOT } from './engine.ts'
import { editorHits } from './check-joined.ts'

// A source of the editor that reads the engine's `World` through its declarations. Each line that
// ends `// hit` must be reported, and no other: the engine's rules (each tested by the engine
// itself) apply to the editor's program and see the engine's brand, and the brand `trillion3d`
// exports marks a type of the editor's own: declaring as it is not reported, spreading it is.
const planted = `import type { JoinedObject, World } from 'trillion3d'
type Loading = { loading: unknown }
export function read(world: World) {
  const plain = { loading: 1 }
  const spread = { ...world } // hit
  const held: Loading = world // hit
  const plainSpread = { ...plain }
  const kept: World = world
  const branded: Loading & JoinedObject = world
  const again = { ...branded } // hit
  return [spread, held, plainSpread, kept, branded, again]
}
`

it('reports the reads and the dropped brands of an engine object in the editor, by line', () => {
  const file = resolve(ROOT, 'src/planted-joined.ts')
  const lines = editorHits([file], new Map([[file, planted]])).map(hit => Number(hit.split(':')[1]))
  const marked = planted
    .split('\n')
    .flatMap((line, index) => (line.endsWith('// hit') ? [index + 1] : []))
  expect(lines).toEqual(marked)
}, 60_000) // Checking the types through the engine's declarations takes a few seconds.

// The editor's own project, its `trillion3d` sent to a file that is not there: what a tree without
// the engine's declarations reads.
it('stops on a project in which `trillion3d` does not resolve, instead of passing unseen', () => {
  const folder = mkdtempSync(join(tmpdir(), 'check-joined-'))
  try {
    const config = join(folder, 'tsconfig.json')
    const project = {
      extends: resolve(ROOT, 'tsconfig.json'),
      compilerOptions: { paths: { trillion3d: ['./absent.d.ts'] } },
      include: [],
      files: ['planted.ts'],
    }
    writeFileSync(config, JSON.stringify(project))
    expect(() => editorHits(undefined, undefined, config)).toThrow(/trillion3d/)
  } finally {
    rmSync(folder, { recursive: true })
  }
})
