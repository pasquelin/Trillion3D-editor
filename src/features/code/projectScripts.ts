import type { JsonValue } from '@/model/level'
import { isScriptPath } from '@/model/project'
import { projectPathsWhere } from '@/features/content/fileOps'
import { formatCompileErrors, type CompileError } from '@/runtime/compileErrors'
import type { ScriptModule, ScriptSource } from '@/runtime/contract'
import { importModule, propsOfModule } from '@/runtime/scriptProps'
import { installGameModule } from '@/runtime/scripting'
import { projectFs } from '@/stores/project'
import { readText } from '@/vfs/types'

/** The project's scripts as the editor runs them: read from the project, compiled, imported. */

/** The compiler and sucrase under it, fetched with the first script compiled, not at start-up. */
const compileScript = async (source: string, path: string) =>
  (await import('@/runtime/compile')).compileScript(source, path)

/** A script of the project, compiled and imported now: what the play mode runs. */
async function loadProjectScript(path: string): Promise<ScriptModule> {
  const source = await readText(projectFs(), path)
  const compiled = await compileScript(source, path)
  if (!compiled.ok) throw new Error(formatCompileErrors(path, compiled.errors))
  installGameModule()
  return importModule(compiled.code)
}

/** Read again at every load, so a game restarted after an edit runs the script as saved. */
export const projectScriptSource: ScriptSource = { load: loadProjectScript }

/** The props a script declares and their defaults, for the Details panel. Empty when it does not compile. */
export async function scriptPropsOf(path: string): Promise<Record<string, JsonValue>> {
  try {
    return propsOfModule(await loadProjectScript(path))
  } catch {
    // A script that does not compile has no props to show yet; `script.check` says why.
    return {}
  }
}

export type ScriptCheck = { path: string; ok: boolean; errors: CompileError[] }

export async function checkScript(path: string): Promise<ScriptCheck> {
  const compiled = await compileScript(await readText(projectFs(), path), path)
  return { path, ok: compiled.ok, errors: compiled.ok ? [] : compiled.errors }
}

/** Every script of the project. */
export function projectScriptPaths(): Promise<string[]> {
  return projectPathsWhere(projectFs(), isScriptPath)
}
