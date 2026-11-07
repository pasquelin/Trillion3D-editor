import { transform } from 'sucrase'
import { scanModule, type StaticImport } from './imports'
import { GAME_GLOBAL, GAME_MODULE } from './scripting'
import { messageOf } from '@shared/guards'
import type { CompileError } from './compileErrors'

/**
 * A game script, TypeScript to JavaScript. Types are stripped (sucrase keeps every line where it
 * was, so a stack trace points into the source) and `import … from '@game'` becomes a read of
 * the API the runtime publishes on `globalThis`: the compiled module resolves nothing, and runs
 * the same from a Blob URL in the editor as from a file in an exported game.
 */

export type CompileResult = { ok: true; code: string } | { ok: false; errors: CompileError[] }

export function compileScript(source: string, path: string): CompileResult {
  let code: string
  try {
    code = transform(source, { transforms: ['typescript'], disableESTransforms: true }).code
  } catch (error) {
    return { ok: false, errors: [syntaxError(error)] }
  }
  const scan = scanModule(code)
  const errors: CompileError[] = []
  for (const refusal of scan.refused) {
    const message =
      refusal.what === 'dynamicImport'
        ? `A script cannot load modules with import(): everything it uses comes from '${GAME_MODULE}'`
        : 'A script cannot re-export another module'
    errors.push({ ...locate(code, refusal.at), message })
  }
  for (const found of scan.imports)
    if (found.source !== GAME_MODULE)
      errors.push({
        ...locate(code, found.start),
        message: `Only '${GAME_MODULE}' can be imported in a game script, not '${found.source}'`,
      })
  if (!scan.hasDefaultExport)
    errors.push({
      line: 1,
      column: 1,
      message: 'A script exports its behaviour: `export default defineScript({ … })`',
    })
  if (errors.length) return { ok: false, errors }
  return { ok: true, code: `${rewriteImports(code, scan.imports)}\n//# sourceURL=${path}\n` }
}

function syntaxError(error: unknown): CompileError {
  const message = messageOf(error)
  const loc = typeof error === 'object' && error !== null && 'loc' in error ? error.loc : null
  const at =
    typeof loc === 'object' && loc !== null && 'line' in loc && 'column' in loc
      ? { line: Number(loc.line), column: Number(loc.column) }
      : { line: 1, column: 1 }
  return { ...at, message: message.replace(/ \(\d+:\d+\)$/, '') }
}

function locate(code: string, offset: number): { line: number; column: number } {
  const before = code.slice(0, offset)
  const line = before.split('\n').length
  return { line, column: offset - before.lastIndexOf('\n') }
}

/** Each `@game` import as one statement on its first line, its other lines kept empty. */
function rewriteImports(code: string, imports: readonly StaticImport[]): string {
  let out = ''
  let at = 0
  for (const found of imports) {
    const lines = code.slice(found.start, found.end).split('\n').length - 1
    out += code.slice(at, found.start) + bindingsOf(found.clause) + '\n'.repeat(lines)
    at = found.end
  }
  return out + code.slice(at)
}

/** `G, { a, b as c }` → `const G = globalThis.__t3dGame; const { a, b: c } = globalThis.__t3dGame;` */
function bindingsOf(clause: string): string {
  const api = `globalThis.${GAME_GLOBAL}`
  const statements: string[] = []
  const named = /\{([^}]*)\}/.exec(clause)
  const rest = clause.replace(/\{[^}]*\}/, '')
  for (const part of rest.split(',')) {
    const name = part.replace(/^\s*\*\s*as\s+/, '').trim()
    if (name) statements.push(`const ${name} = ${api};`)
  }
  if (named) {
    const specifiers = (named[1] ?? '')
      .split(',')
      .map(part => part.trim())
      .filter(part => part && !part.startsWith('type '))
      .map(part => part.replace(/\s+as\s+/, ': '))
    if (specifiers.length) statements.push(`const { ${specifiers.join(', ')} } = ${api};`)
  }
  return statements.join(' ')
}
