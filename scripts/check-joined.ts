/**
 * `pnpm check:joined`: the engine's own gate (`scripts/check/check-joined-spreads.ts`), run on the
 * editor's program. The engine's objects keep every member on their prototype, so a spread,
 * `Object.keys`, `JSON.stringify` and their kin see nothing of them; and a type without their brand
 * that one is declared as hides the reads of it further on. The rules are the engine's alone: this
 * file builds the editor's program from `tsconfig.json`, where `trillion3d` reads the engine's
 * declarations, and prints what the engine's gate reports.
 */
import { resolve } from 'node:path'
import { joinedHits } from '#engine/scripts/check/check-joined-spreads.ts'
import { parseProject, projectProgram, readsDist } from '#engine/scripts/check/ts-projects.ts'
import { ROOT } from './engine.ts'

/** The engine gate's hits on the editor's program, by path from the editor's root; `rootNames`
 *  and `sources` (absolute paths) stand in for the project's files and their text, `config` for
 *  the project. A project in which `trillion3d` does not resolve stops the gate: every object of
 *  the engine would read `any` there, and the gate would pass having seen no brand. */
export function editorHits(
  rootNames?: readonly string[],
  sources?: ReadonlyMap<string, string>,
  config = resolve(ROOT, 'tsconfig.json'),
): string[] {
  const project = parseProject(config)
  // The engine's test is true of a project that finds no `trillion3d`, as of one that reads the
  // engine's own build, which no project of the editor does.
  if (readsDist(project))
    throw new Error(
      "`trillion3d` does not resolve to the engine's declarations: run `pnpm engine`.",
    )
  return joinedHits(projectProgram(project, rootNames, sources), ROOT)
}

if (import.meta.main) {
  const hits = editorHits()
  for (const hit of hits) console.error(hit)
  if (hits.length)
    console.error(
      'Read an engine object by its members, by name; give a type an engine object is declared as `& JoinedObject`, from `trillion3d`.',
    )
  console.log(`check:joined: ${hits.length ? `${hits.length} hits` : 'ok'}`)
  process.exit(hits.length ? 1 : 0)
}
