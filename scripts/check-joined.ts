/**
 * `pnpm check:joined`: no read of an engine object's own properties. The engine builds its
 * objects read every frame as class instances, every member on the prototype (`joined()`, the
 * `JoinedObject` brand): an object spread or rest, `Object.keys`/`values`/`entries` and their kin,
 * `Object.assign` from one, `structuredClone`, `JSON.stringify` and `for…in` see nothing of it,
 * silently. The editor reads them by name; this gate reads the type of each of those reads through
 * the compiler and refuses one whose type carries the brand — the engine's own gate
 * (`scripts/check/check-joined-spreads.ts`), on the editor's program.
 */
import { dirname, relative, resolve } from 'node:path'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')

/** The calls that read the own properties of their first argument, by object and name;
 *  `Object.assign` reads those of every argument after its target. */
const OWN_READERS: Record<string, readonly string[]> = {
  Object: [
    'keys',
    'values',
    'entries',
    'getOwnPropertyNames',
    'getOwnPropertySymbols',
    'getOwnPropertyDescriptors',
    'hasOwn',
  ],
  Reflect: ['ownKeys'],
  JSON: ['stringify'],
}

/** Whether `declaration` is the brand's member: `[JOINED]` of the type `JoinedObject`. */
const isBrand = (declaration: ts.Declaration): boolean =>
  ts.isPropertySignature(declaration) &&
  ts.isComputedPropertyName(declaration.name) &&
  ts.isIdentifier(declaration.name.expression) &&
  declaration.name.expression.text === 'JOINED' &&
  ts.isTypeLiteralNode(declaration.parent) &&
  ts.isTypeAliasDeclaration(declaration.parent.parent) &&
  declaration.parent.parent.name.text === 'JoinedObject'

/** Whether `type` carries the brand: itself, a member of its union or intersection, or the
 *  constraint of a type parameter. */
function carriesBrand(checker: ts.TypeChecker, type: ts.Type, seen = new Set<ts.Type>()): boolean {
  if (seen.has(type)) return false
  seen.add(type)
  if (type.isUnionOrIntersection()) return type.types.some(one => carriesBrand(checker, one, seen))
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = checker.getBaseConstraintOfType(type)
    return !!constraint && carriesBrand(checker, constraint, seen)
  }
  if (!(type.flags & ts.TypeFlags.Object)) return false
  return checker
    .getPropertiesOfType(type)
    .some(member => member.declarations?.some(isBrand) ?? false)
}

/** The reads of own properties `node` makes: what each is, and the expression it reads. */
function ownReads(node: ts.Node): [string, ts.Node][] {
  if (ts.isSpreadAssignment(node)) return [['an object spread of', node.expression]]
  if (ts.isObjectBindingPattern(node) && node.elements.some(element => element.dotDotDotToken))
    return [['an object rest of', node]]
  if (ts.isForInStatement(node)) return [['for…in over', node.expression]]
  if (!ts.isCallExpression(node)) return []
  const [first, ...others] = node.arguments
  if (!first) return []
  const callee = node.expression
  if (ts.isIdentifier(callee))
    return callee.text === 'structuredClone' ? [['structuredClone of', first]] : []
  if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression)) return []
  const owner = callee.expression.text
  const name = callee.name.text
  if (owner === 'Object' && name === 'assign')
    return others.map(source => ['Object.assign from', source])
  return OWN_READERS[owner]?.includes(name) ? [[`${owner}.${name} of`, first]] : []
}

/** Every read of a joined object's own properties in the editor's program, one line each. */
function joinedHits(): string[] {
  const configPath = resolve(ROOT, 'tsconfig.json')
  const config = ts.readConfigFile(configPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dirname(configPath))
  const program = ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options })
  const checker = program.getTypeChecker()
  const hits: string[] = []
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || !file.fileName.startsWith(resolve(ROOT, 'src'))) continue
    const visit = (node: ts.Node): void => {
      for (const [read, of] of ownReads(node)) {
        if (!carriesBrand(checker, checker.getTypeAtLocation(of))) continue
        const { line, character } = file.getLineAndCharacterOfPosition(of.getStart())
        hits.push(
          `${relative(ROOT, file.fileName)}:${line + 1}:${character + 1}: ${read} a joined object sees none of its members.`,
        )
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return hits
}

const hits = joinedHits()
for (const hit of hits) console.error(hit)
if (hits.length) console.error('Read an engine object by its members, by name.')
console.log(`check:joined: ${hits.length ? `${hits.length} hits` : 'ok'}`)
process.exit(hits.length ? 1 : 0)
