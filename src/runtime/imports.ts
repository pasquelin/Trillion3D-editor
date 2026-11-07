/**
 * What a compiled script's top level imports and exports. A small lexer rather than a parser: it
 * only steps over strings, templates, comments and regular expressions, to see the statements
 * at depth 0, where every `import` and `export` declaration sits.
 */

export type StaticImport = {
  start: number
  end: number
  /** Between `import` and `from`: `{ a, b as c }`, `* as G`, `G`; empty for a bare import. */
  clause: string
  source: string
}

export type ModuleScan = {
  imports: StaticImport[]
  /** `import(…)` calls and `export … from` re-exports: things a script may not do. */
  refused: { at: number; what: 'dynamicImport' | 'reExport' }[]
  hasDefaultExport: boolean
}

type Bracket = '{' | '(' | '[' | '${'

const WORD = /[\w$]/
const SPACE = /\s/
const REGEX_AFTER = new Set('([{,;:=!&|?+-*%<>~^}'.split(''))
const REGEX_AFTER_WORDS = new Set(
  'return typeof instanceof in of new delete void throw case do else yield await'.split(' '),
)

export function scanModule(code: string): ModuleScan {
  const scan: ModuleScan = { imports: [], refused: [], hasDefaultExport: false }
  const stack: Bracket[] = []
  let last = ''
  let i = 0
  while (i < code.length) {
    const c = code.charAt(i)
    if (SPACE.test(c)) i++
    else if (c === '/' && code[i + 1] === '/') i = lineEnd(code, i)
    else if (c === '/' && code[i + 1] === '*') i = commentEnd(code, i)
    else if (c === "'" || c === '"') [i, last] = [stringEnd(code, i), 'string']
    else if (c === '`') [i, last] = [templateEnd(code, i + 1, stack), 'string']
    else if (c === '/' && (last === '' || REGEX_AFTER.has(last) || REGEX_AFTER_WORDS.has(last)))
      [i, last] = [regexEnd(code, i), 'regex']
    else if (WORD.test(c)) {
      const word = wordAt(code, i)
      const statement = stack.length === 0 && last !== '.'
      if (statement && word === 'import') i = readImport(code, i, scan)
      else {
        if (statement && word === 'export') readExport(code, i, scan)
        i += word.length
      }
      last = word
    } else if (c === '}' && stack.at(-1) === '${') {
      stack.pop()
      ;[i, last] = [templateEnd(code, i + 1, stack), 'string']
    } else {
      if (c === '{' || c === '(' || c === '[') stack.push(c)
      else if (c === '}' || c === ')' || c === ']') stack.pop()
      last = c
      i++
    }
  }
  return scan
}

function wordAt(code: string, from: number): string {
  let end = from
  while (end < code.length && WORD.test(code.charAt(end))) end++
  return code.slice(from, end)
}

const lineEnd = (code: string, from: number) => {
  const end = code.indexOf('\n', from)
  return end < 0 ? code.length : end
}

const commentEnd = (code: string, from: number) => {
  const end = code.indexOf('*/', from + 2)
  return end < 0 ? code.length : end + 2
}

function stringEnd(code: string, from: number): number {
  const quote = code.charAt(from)
  let i = from + 1
  while (i < code.length && code[i] !== quote && code[i] !== '\n') i += code[i] === '\\' ? 2 : 1
  return i + 1
}

/** Runs through a template's text from `from`: to its closing backquote, or into a `${` hole. */
function templateEnd(code: string, from: number, stack: Bracket[]): number {
  let i = from
  while (i < code.length) {
    if (code[i] === '\\') i += 2
    else if (code[i] === '`') return i + 1
    else if (code[i] === '$' && code[i + 1] === '{') {
      stack.push('${')
      return i + 2
    } else i++
  }
  return i
}

function regexEnd(code: string, from: number): number {
  let i = from + 1
  let inClass = false
  while (i < code.length && code[i] !== '\n') {
    const c = code[i]
    if (c === '\\') i++
    else if (c === '[') inClass = true
    else if (c === ']') inClass = false
    else if (c === '/' && !inClass) break
    i++
  }
  i++
  while (i < code.length && WORD.test(code.charAt(i))) i++
  return i
}

/** The next offset that is neither white space nor a comment. */
function skipTrivia(code: string, from: number): number {
  let i = from
  for (;;) {
    if (SPACE.test(code.charAt(i))) i++
    else if (code.startsWith('//', i)) i = lineEnd(code, i)
    else if (code.startsWith('/*', i)) i = commentEnd(code, i)
    else return i
  }
}

/** Reads the import at `start`, records it, and returns where scanning resumes. */
function readImport(code: string, start: number, scan: ModuleScan): number {
  const after = skipTrivia(code, start + 'import'.length)
  const next = code.charAt(after)
  if (next === '(') {
    scan.refused.push({ at: start, what: 'dynamicImport' })
    return start + 'import'.length
  }
  if (next === '.') return start + 'import'.length
  let at = after
  let clauseEnd = after
  while (at < code.length && code[at] !== "'" && code[at] !== '"') {
    if (code[at] === '{') at = code.indexOf('}', at) + 1 || code.length
    else if (WORD.test(code.charAt(at))) {
      const word = wordAt(code, at)
      if (word === 'from') clauseEnd = at
      at += word.length
    } else at++
    at = skipTrivia(code, at)
  }
  const sourceEnd = stringEnd(code, at)
  let end = sourceEnd
  const tail = skipTrivia(code, end)
  const attributes = wordAt(code, tail)
  if (attributes === 'with' || attributes === 'assert')
    end = code.indexOf('}', tail) + 1 || code.length
  while (code[end] === ' ' || code[end] === '\t') end++
  if (code[end] === ';') end++
  scan.imports.push({
    start,
    end,
    clause: clauseEnd > after ? code.slice(after, clauseEnd).trim() : '',
    source: code.slice(at + 1, sourceEnd - 1),
  })
  return end
}

function readExport(code: string, start: number, scan: ModuleScan): void {
  const after = skipTrivia(code, start + 'export'.length)
  if (wordAt(code, after) === 'default') scan.hasDefaultExport = true
  else if (code[after] === '*') scan.refused.push({ at: start, what: 'reExport' })
  else if (code[after] === '{') {
    const close = code.indexOf('}', after)
    if (close < 0) return
    if (/\bas\s+default\b/.test(code.slice(after, close))) scan.hasDefaultExport = true
    if (wordAt(code, skipTrivia(code, close + 1)) === 'from')
      scan.refused.push({ at: start, what: 'reExport' })
  }
}
