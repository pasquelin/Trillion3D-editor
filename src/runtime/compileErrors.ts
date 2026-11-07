/**
 * What a script that does not compile reports — apart from the compiler (`compile.ts`, which
 * carries sucrase): the editor names errors at start-up and fetches the compiler with the first
 * script it compiles.
 */

export type CompileError = { line: number; column: number; message: string }

/** One line per error, `path:line:column message`, as the Output Log and the agents read it. */
export function formatCompileErrors(path: string, errors: readonly CompileError[]): string {
  return errors.map(e => `${path}:${e.line}:${e.column} ${e.message}`).join('\n')
}
