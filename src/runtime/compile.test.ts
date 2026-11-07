import { describe, expect, it } from 'vitest'
import {
  COIN_SCRIPT,
  DOOR_SCRIPT,
  GOAL_SCRIPT,
  LAUNCHER_SCRIPT,
  NEW_SCRIPT,
  ROTATOR_SCRIPT,
} from '@/templates/scripts'
import { compileScript, type CompileResult } from './compile'

const PATH = 'Scripts/Test.ts'

function compiled(source: string): string {
  const result = compileScript(source, PATH)
  if (!result.ok) throw new Error(result.errors.map(e => e.message).join('; '))
  return result.code
}

const errorsOf = (result: CompileResult) => (result.ok ? [] : result.errors)

/** Runs a compiled module as a function: its default export comes back. */
function evaluate(code: string, api: Record<string, unknown>): unknown {
  const body = code.replace('export default', 'return')
  Object.assign(globalThis, { __t3dGame: api })
  return new Function(body)()
}

describe('compileScript', () => {
  it('reads @game from the global the runtime publishes', () => {
    const code = compiled(`import { defineScript } from '@game'\nexport default defineScript({})\n`)
    expect(code).toContain('const { defineScript } = globalThis.__t3dGame;')
    expect(code).not.toMatch(/\bimport\b/)
  })

  it('keeps aliases, namespaces and default imports', () => {
    const code = compiled(
      `import api, { defineScript as define, type Vec3 } from '@game'\nimport * as G from '@game'\nconst v: Vec3 = [0, 0, 0]\nexport default define({ v, api, G })\n`,
    )
    expect(code).toContain('const api = globalThis.__t3dGame;')
    expect(code).toContain('const { defineScript: define } = globalThis.__t3dGame;')
    expect(code).toContain('const G = globalThis.__t3dGame;')
  })

  it('drops type-only imports', () => {
    const code = compiled(
      `import type { Game } from '@game'\nconst g: Game | null = null\nexport default { g }\n`,
    )
    expect(code).not.toContain('__t3dGame')
  })

  it('keeps every line where the source had it', () => {
    const source = `import {\n  defineScript,\n} from '@game'\ntype P = { speed: number }\nexport default defineScript({\n  onUpdate() {\n    throw new Error('x')\n  },\n})\n`
    const code = compiled(source)
    const line = (text: string, needle: string) =>
      text.split('\n').findIndex(l => l.includes(needle))
    expect(line(code, "throw new Error('x')")).toBe(line(source, "throw new Error('x')"))
  })

  it('leaves import-looking text in strings, templates, comments and regexes alone', () => {
    const source = [
      `import { defineScript } from '@game'`,
      `const a = "import x from 'three'"`,
      'const b = `import y from ${"three"} and ${`nested ${1}`}`',
      `// import z from 'three'`,
      `const c = /import w from '[a-z]'/g`,
      `export default defineScript({ props: { a, b, c: c.source } })`,
    ].join('\n')
    expect(compileScript(source, PATH).ok).toBe(true)
  })

  it('refuses any other module, with its line', () => {
    const result = compileScript(
      `import { defineScript } from '@game'\n\nimport * as THREE from 'three'\nexport default defineScript({ props: { v: THREE.REVISION } })`,
      PATH,
    )
    expect(errorsOf(result)).toEqual([
      expect.objectContaining({ line: 3, column: 1, message: expect.stringContaining("'three'") }),
    ])
  })

  it('refuses dynamic imports and re-exports', () => {
    const result = compileScript(
      `export * from 'x'\nconst m = import('y')\nexport default {}`,
      PATH,
    )
    expect(errorsOf(result).map(e => e.line)).toEqual([1, 2])
  })

  it('asks for a default export', () => {
    expect(errorsOf(compileScript(`export const a = 1`, PATH))[0]?.message).toContain(
      'export default',
    )
  })

  it('reports a syntax error with its line and column', () => {
    const [error] = errorsOf(compileScript(`const a = 1\nconst b = (2\nexport default {}`, PATH))
    expect(error?.line).toBe(3)
    expect(error?.column).toBeGreaterThan(0)
    expect(error?.message).not.toMatch(/\(\d+:\d+\)$/)
  })

  it('compiles every script the templates ship into a working definition', () => {
    const api = { defineScript: (definition: unknown) => definition }
    for (const source of [
      COIN_SCRIPT,
      DOOR_SCRIPT,
      GOAL_SCRIPT,
      LAUNCHER_SCRIPT,
      NEW_SCRIPT,
      ROTATOR_SCRIPT,
    ]) {
      const definition = evaluate(compiled(source), api)
      expect(definition).toEqual(expect.objectContaining({ props: expect.any(Object) }))
    }
  })
})
