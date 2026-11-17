/**
 * Checks a translator's output (`.i18n-round/out/<lang>/<part>.json`) against its part: every id
 * once, placeholders, numbers and names kept, code copied as the French writes it, no ASCII quote,
 * the language's own script, no English left, « scène » never said « level », the glossary's
 * words. A PROBLEM refuses the part (`apply.ts` leaves it out until it is fixed); a warning is the
 * translator's to judge.
 *
 *   node scripts/i18n/check.ts <lang> <part>   every problem and warning of one part
 *   node scripts/i18n/check.ts <lang>          one line per part
 *   node scripts/i18n/check.ts all             every language
 */
import { existsSync } from 'node:fs'
import {
  ADS_I18N,
  bareWords,
  flatBundle,
  I18N,
  isMain,
  isTarget,
  pathsOf,
  positional,
  readJson,
  ROUND,
  shown,
  type Target,
  TARGETS,
} from './bundle.ts'
import { readCognates } from './cognates.ts'
import {
  isPlural,
  type LineItem,
  outPath,
  type Part,
  partsOf,
  type PluralItem,
  readPart,
} from './roundFiles.ts'

const LATIN: readonly Target[] = ['de', 'es', 'id', 'it', 'pt', 'tr', 'vi']
const SCRIPT: Partial<Record<Target, RegExp>> = {
  ru: /\p{Script=Cyrillic}/u,
  ar: /\p{Script=Arabic}/u,
  hi: /\p{Script=Devanagari}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
  ko: /\p{Script=Hangul}/u,
  zh: /\p{Script=Han}/u,
}
const ENGLISH =
  /(?<!\p{L})(the|and|with|when|which|whether|enabled|disabled|by default|is|are|of|this|that|from|into|your|opens|shows|settings)(?!\p{L})/iu
const CAMEL = /(?<!\p{L})[a-z]+(?:[A-Z][a-z0-9]*)+(?!\p{L})/u
/** Each language's old word for a level: where the French says « scène » (and no « niveau »), it is refused. */
const LEVEL: Partial<Record<Target, RegExp>> = {
  de: /Level/u,
  es: /(?<!\p{L})nivel(es)?(?!\p{L})/iu,
  hi: /लेवल/u,
  id: /(?<!\p{L})level(?!\p{L})/iu,
  ja: /レベル/u,
  ko: /레벨/u,
  pt: /(?<!\p{L})(nível|níveis)(?!\p{L})/iu,
  ru: /уров[ен]/iu,
  tr: /(?<!\p{L})seviye/iu,
  vi: /màn chơi/iu,
  zh: /关卡/u,
  ar: /مستوى|مستويات/u,
}
/** Borrowings reviewed by hand: the word is that language's own (pt « Motor »). */
const REVIEWED: Partial<Record<Target, string[]>> = { de: ['motor'], es: ['motor'], pt: ['motor'] }
/** Recurring names: where the French says the word, the line should say the glossary's (a warning: grammar may bend it). */
const TERM_CHECKS: [RegExp, string][] = [
  [/feuillage/iu, 'Feuillage (Foliage'],
  [/tête de lecture|la tête(?! de)/iu, 'tête de lecture'],
  [/SequenceEditor/u, 'Sequence editor (the window'],
  [/(?<!\p{L})pistes?(?!\p{L})/iu, 'piste ('],
  [/plans? de caméra/iu, 'plan de caméra'],
  [/sous-séquence/iu, 'sous-séquence'],
]
/** Names copied verbatim wherever the French writes them. */
const VERBATIM =
  /[.\w-]+\.(?:json|glb|gltf|fbx|obj|usd|exr|wasm|r16)|\.trash\/|T3D_BRIDGE_TOKEN|TRILLION3D_COMPILER_BIN|MainPartition|hlod0|game\.find|game\.state|game\.on|onStart|onUpdate|spatialHash|hashSet|127\.0\.0\.1|trillion3d\.com|Atomics\.waitAsync|Cross-Origin-Opener-Policy|Cross-Origin-Embedder-Policy|COOP|COEP|World Machine|Gaea|Resize|OpenEXR|WebGPU|HLOD|MCP|PNG|RAW|sRGB|Cmd\+Z|⌘|\bslice\b|\bfull\b/g
const FOLDERS = /dossier (Models|Audio|Video)|dossier de (Terrain)/gu
/**
 * Code inside a line: a backticked span, or a call on the script API, written bare
 * (`game.sound(nom).play()`, `self.props`). Copied exactly as the French writes it, the names in
 * its parentheses included: a translated `nom` is code that no longer runs.
 */
const CODE = /`[^`]+`|(?<![\w.$])(?:game|self)(?:\.[A-Za-z_$][\w$]*(?:\([^()]*\))?)+/g
const codeOf = (text: string) => [...new Set(text.match(CODE) ?? [])]
/**
 * Names French spells its own way, as ADS does (sRVB, RVB): every other language writes the
 * international name, so it is no stray identifier. sRVB, a colour space, must be kept.
 */
const FRENCH_SPELLINGS: [RegExp, string][] = [
  [/(?<!\p{L})sRVB(?!\p{L})/gu, 'sRGB'],
  [/(?<!\p{L})RVBA(?!\p{L})/gu, 'RGBA'],
  [/(?<!\p{L})RVB(?!\p{L})/gu, 'RGB'],
]
const international = (fr: string) =>
  FRENCH_SPELLINGS.reduce((text, [pattern, name]) => text.replace(pattern, name), fr)

const anyQuotes = (text: string) =>
  text.replace(
    /«[^»]*»|„[^“”]*[“”]|“[^”]*”|「[^」]*」|『[^』]*』|‘[^’]*’|‹[^›]*›|»[^«]*«|”[^“]*“/g,
    ' ',
  )
const digits = (text: string) =>
  text
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x966))
    .replace(/[٫]/g, '.')
const numbers = (text: string) =>
  (digits(bareWords(text)).match(/\d+(?:[.,]\d+|[\s  ’']\d{3}(?!\d))*/g) ?? []).map(n =>
    n.replace(/\D/g, ''),
  )
const holes = (text: string) =>
  [...text.matchAll(/\{\{[^}]+\}\}/g)]
    .map(match => match[0])
    .sort()
    .join(' ')
const fold = (text: string) => text.trim().toLowerCase().replace(/[  ]/g, ' ')

/** A glossary word bent by grammar still counts: its stem is looked for. */
const stem = (lang: Target, word: string) => {
  let text = fold(word).split(' / ')[0] ?? ''
  if (lang === 'ar') text = text.replace(/^ال/u, '')
  if (!['ja', 'ko', 'zh'].includes(lang) && text.length > 6 && !text.includes(' '))
    text = text.slice(0, -2)
  return text
}

const borrowed = new Map<Target, Set<string>>()
/**
 * Words a language already borrows from the English, as ADS or the editor write them (a value
 * equal to the English where the French differs): a line that is one of them is a warning, and
 * `assemble.ts` names it in the cognates fixture once applied.
 */
function borrowedOf(lang: Target, dir: string): Set<string> {
  const known = borrowed.get(lang)
  if (known) return known
  const words = new Set(REVIEWED[lang] ?? [])
  const named = new Set(readCognates(dir).get(lang) ?? [])
  for (const root of [dir, ADS_I18N]) {
    const en = flatBundle(root, 'en')
    const fr = flatBundle(root, 'fr')
    const bundle = flatBundle(root, lang)
    for (const [key, english] of en) {
      if (root === dir && !named.has(key)) continue
      if (bundle.get(key) !== english || fr.get(key) === english) continue
      if (/\p{L}{3}/u.test(english) && english.length <= 40) words.add(fold(english))
    }
  }
  borrowed.set(lang, words)
  return words
}

type CheckResult = { line: string; problems: string[]; warnings: string[]; missing: boolean }

export function checkPart(lang: Target, name: string, round = ROUND, dir = I18N): CheckResult {
  const part: Part = readPart(round, lang, name)
  const problems: string[] = []
  const warnings: string[] = []
  const path = outPath(round, lang, name)
  if (!existsSync(path))
    return {
      line: `${lang} ${name}: waiting for out/${lang}/${name}.json`,
      problems,
      warnings,
      missing: true,
    }
  let got: unknown
  try {
    got = readJson(path)
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 100) : String(error)
    return {
      line: `${lang} ${name}: invalid JSON (${reason})`,
      problems: ['file'],
      warnings,
      missing: false,
    }
  }
  if (!got || typeof got !== 'object' || Array.isArray(got))
    return {
      line: `${lang} ${name}: not a JSON object`,
      problems: ['file'],
      warnings,
      missing: false,
    }
  const output = new Map<string, unknown>(Object.entries(got))
  const glossary = Object.values(part.glossary)
  const isGlossary = (text: string) => glossary.some(word => fold(word) === fold(text))
  const ids = new Set(part.items.map(item => item.id))
  for (const id of output.keys()) if (!ids.has(id)) problems.push(`${id}: not an id of this part`)

  const text = (
    item: LineItem | PluralItem,
    value: unknown,
    problem: (message: string) => void,
    warn: (message: string) => void,
    fr: string,
    en: string,
  ) => {
    if (typeof value !== 'string' || !value.trim()) return problem('missing or empty')
    if (/["']/.test(value))
      problem('has an ASCII \' or " — use typographic marks (’ and your language’s quotes)')
    if (holes(value) !== holes(fr))
      problem(`placeholders differ from the source: want [${holes(fr)}], got [${holes(value)}]`)
    if (/\{\{[^}]*$|^[^{]*\}\}/.test(value.replace(/\{\{[^}]+\}\}/g, '')))
      problem('broken {{placeholder}} braces')
    const lettered = /\p{L}{3}/u.test(anyQuotes(bareWords(fr)))
    if (lettered && fold(value) === fold(fr) && fold(fr) !== fold(en))
      (fr.trim().split(/\s+/).length > 2 ? problem : warn)(
        'identical to the French — fine only if your language writes the word the same way (e.g. Limites in pt/es); otherwise translate it',
      )
    if (lettered && fold(fr) !== fold(en) && fold(value) === fold(en) && !isGlossary(en)) {
      const borrowing = borrowedOf(lang, dir).has(fold(value))
      ;(borrowing ? warn : problem)(
        `identical to the English (“${en}”) — translate it${borrowing ? ', unless your language really borrows it (ADS or the editor already writes it so: allowed, name it in your report)' : ''}`,
      )
    }
    const prose = anyQuotes(bareWords(value))
    // A name the French itself keeps in English (« OpenEXR ») may stay in Latin letters in any script.
    const keptName = fold(value) === fold(fr) && fold(fr) === fold(en)
    const script = SCRIPT[lang]
    if (script && lettered && !script.test(prose) && !isGlossary(value) && !keptName)
      problem(`not written in ${lang}’s script`)
    if (LATIN.includes(lang)) {
      const word = prose.match(ENGLISH)?.[0]
      if (word && !new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'iu').test(anyQuotes(fr)))
        problem(`English word left: “${word}”`)
    }
    if (/scène/iu.test(fr) && !/niveau/iu.test(fr) && LEVEL[lang]?.test(value))
      problem('says “level”: the French says « scène » — use the glossary’s word for Scène')
    const camel = prose.match(CAMEL)?.[0]
    if (camel && !fr.includes(camel) && !international(fr).includes(camel))
      problem(`code identifier “${camel}” — not in the source`)
    if (/(?<!\p{L})sRVB(?!\p{L})/u.test(fr) && !/(?<!\p{L})sRGB(?!\p{L})/u.test(value))
      problem('the French’s « sRVB » is the colour space sRGB: write sRGB')
    const code = codeOf(fr)
    const lostCode = code.find(span => !value.includes(span))
    if (lostCode)
      problem(
        `the code ${lostCode} must stay exactly as the French writes it, names in it included`,
      )
    const strayCode = codeOf(value).find(span => !code.includes(span))
    if (strayCode) problem(`the code ${strayCode} is not the French’s: copy code verbatim`)
    const have = numbers(value)
    const lost = numbers(fr).find(n => !have.includes(n))
    if (lost) problem(`number ${lost} of the source is missing`)
    const name = (fr.match(VERBATIM) ?? []).find(tag => !value.includes(tag))
    if (name) problem(`“${name}” of the source must stay verbatim`)
    for (const match of fr.matchAll(FOLDERS)) {
      const folder = match[1] ?? match[2] ?? ''
      if (!value.includes(folder)) problem(`the folder name “${folder}” must stay verbatim`)
    }
    for (const [pattern, label] of TERM_CHECKS) {
      // « un vitrail, un feuillage, une grille » (a light pattern's picture) is leaves, not the Foliage mode.
      if (!pattern.test(fr) || /lightPattern/.test(item.key)) continue
      const entry = Object.entries(part.glossary).find(([k]) => k.startsWith(label))
      if (entry && !fold(value).includes(stem(lang, entry[1])))
        warn(`the French says “${fr.match(pattern)?.[0]}”: the glossary’s word is “${entry[1]}”`)
    }
    if (value.length > Math.max(48, fr.length * 2.2) && !script)
      warn(`long (${value.length} chars against ${fr.length})`)
  }

  for (const item of part.items) {
    const value = output.get(item.id)
    if (isPlural(item)) {
      const problem = (message: string) =>
        problems.push(`${item.id} (plural ${item.key}): ${message}`)
      const warn = (message: string) => warnings.push(`${item.id} (plural ${item.key}): ${message}`)
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        problem(`must be an object { ${item.forms.map(form => `"${form}": "…"`).join(', ')} }`)
        continue
      }
      const forms = new Map<string, unknown>(Object.entries(value))
      for (const form of forms.keys())
        if (!item.forms.includes(form))
          problem(`form “${form}” is not one of ${item.forms.join(', ')}`)
      for (const form of item.forms) {
        const source = item.source[form] ?? item.source.other ?? { fr: '', en: '' }
        text(
          item,
          forms.get(form),
          m => problem(`${form}: ${m}`),
          m => warn(`${form}: ${m}`),
          source.fr,
          source.en,
        )
      }
      continue
    }
    text(
      item,
      value,
      message => problems.push(`${item.id} (${item.key}): ${message}`),
      message => warnings.push(`${item.id} (${item.key}): ${message}`),
      item.fr,
      item.en,
    )
    if (item.redo && typeof value === 'string' && fold(value) === fold(item.redo.yours))
      warnings.push(`${item.id} (${item.key}): unchanged, though a review sent it back`)
  }
  const absent = part.items.filter(item => !output.has(item.id)).length
  return {
    line: `${lang} ${name}: ${output.size}/${part.items.length} ids, ${absent} missing, ${problems.length} problems, ${warnings.length} warnings`,
    problems,
    warnings,
    missing: false,
  }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  const { dir, round } = pathsOf(args)
  const [first = 'all', only] = positional(args)
  const languages = first === 'all' ? TARGETS : TARGETS.filter(lang => lang === first)
  if (first !== 'all' && !isTarget(first)) {
    console.error(`Not one of the 13 languages: ${first}`)
    process.exitCode = 1
  }
  if (!existsSync(round)) {
    console.error(`No round to check (${shown(round)}): pnpm i18n:round builds one.`)
    process.exitCode = 1
  }
  let bad = 0
  for (const lang of languages) {
    for (const name of only ? [only] : partsOf(round, lang)) {
      const { line, problems, warnings, missing } = checkPart(lang, name, round, dir)
      if (only) {
        for (const problem of problems.slice(0, 120)) console.log('  PROBLEM ' + problem)
        for (const warning of warnings.slice(0, 40)) console.log('  warning ' + warning)
      }
      console.log(line)
      if (problems.length || missing) bad += 1
    }
  }
  process.exitCode = bad ? 1 : (process.exitCode ?? 0)
}
