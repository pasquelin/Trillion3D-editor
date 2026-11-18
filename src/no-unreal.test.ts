import { describe, expect, it } from 'vitest'
import { isRecord } from '@shared/guards'
import { TRANSLATIONS } from './i18n'

/**
 * Unreal is the editor's design reference, never something it cites: no « comme Unreal », no
 * « Unreal's X », no Unreal property name quoted as a reference — a line says what its control or
 * its code does. The one exception is the navigation / shortcut preset named after it, in its
 * code and its label: no document names it but `AGENTS.md`, which states this rule.
 *
 * Nor is it cited under a veil (« the reference editor », « the reference engine », « another
 * engine », « l’éditeur de référence », « le moteur de référence »), nor by the name of its
 * animation system: the clause is deleted, never reworded (`VEILED`, `ENGINE_VEILED`,
 * `ANIMATION_SYSTEM`), with no allowance. Nor is it cited as « the reference » (« as the reference
 * does », « the reference’s default », « the reference Sequence editor », « a declared
 * deviation »): refused in every source, script, bridge file and document, in English and in
 * French for the documents, and in the English and French translations (`CITED_EN`,
 * `CITED_EN_NAMED`, `CITED_FR`). A line is read with the lines that go on with it (a comment's, a
 * block's with or without its stars, a string cut by `+`, a template literal's, a document's
 * prose), so a citation a line break cuts is refused too.
 */
const UNREAL = /unreal/i

/** The veiled citations, in English and French, singular or plural. */
const VEILED = /reference editor|reference engine|éditeurs? de référence|moteurs? de référence/i
/** The engine-side veils: another engine named only to be compared with. */
const ENGINE_VEILED = /\b(?:another|foreign) engine\b|\bother engines\b/i
/** The name of its animation system: written nowhere this guard reads (the rule in `AGENTS.md`). */
const ANIMATION_SYSTEM = /euphoria/i

/** The words no file this guard reads and no translation may write, without allowance. */
const FORBIDDEN: [string, RegExp][] = [
  ['the veiled citations', VEILED],
  ['the engine-side veils', ENGINE_VEILED],
  ['the name of its animation system', ANIMATION_SYSTEM],
]

/**
 * « The reference » as a citation: its possessive (« the reference’s default »), a comparison or a
 * source that ends there, before a mark, a closing quote or the end of the text (« as (in) the
 * reference. », « like / unlike / than / in the reference, », « set by / consistent with / taken
 * from the reference. », « compared with / to », « deviation from »), its subject of a verb of
 * doing, present or past (« the reference does / did / keeps / kept / greys / greyed … »), « a
 * declared deviation ». Ordinary senses pass: a noun or « of » follows (« in the reference pose »,
 * « to the reference of every class »), a pointer (« kept as the reference it was », « hold on to
 * the reference. », « relative to the reference bone », « dropping the reference »), its verb
 * before « by / in / on / at / for », a past participle there (« the reference held by the cache »).
 */
const CITED_EN =
  /\bthe reference[’']s\b|\b(?:as|like|unlike|than|in|by|with|from|compared (?:with|to)|deviations? from) the reference(?=\s*(?:[.,;:)!?—–'"`»’”]|$))|\bthe reference\s+(?:has|had|does|did|stores|stored|keeps|kept|uses|used|runs|ran|shows|showed|greys|greyed|lists|listed|lays|laid|moves|moved|draws|drew|puts|put|gives|gave|turns|turned|lets|let|tracks|tracked|sums|summed|eases|eased|holds|held|measures|measured)\b(?!\s+(?:by|in|on|at|for)\b)|\bdeclared deviation/i
/**
 * « The reference » before a panel's or a tool's capitalised name, case-sensitive (« the reference
 * Sequence editor », « the reference Details panel »), and its « Reference Viewer »; « the
 * reference API » (capitals) passes.
 */
const CITED_EN_NAMED = /\b[Tt]he reference [A-Z][a-z]|\bReference Viewer\b/
/** The two that read every English text. */
const CITED_IN_ENGLISH = [CITED_EN, CITED_EN_NAMED]
/**
 * The same in French, for the documents: « comme / de / dans / que … la référence », « la
 * référence stocke / fait / garde / utilise », « la référence a / avait » (« … a un bouton
 * Lecture »). Ordinary senses pass: a word that only ends in « de » (« il garde la référence du
 * fichier »), a noun before « de référence » (« pose de référence », « les pixels de référence »),
 * « la référence de chaque … », « de l’API » and « du moteur » (the API reference), « la référence
 * a / avait été copiée » with one word at most before « été » (« a bien été »), a file's.
 */
const CITED_FR_DOCS =
  /(?<![\wÀ-ÿ])(?:comme|que|dans|selon|avec|à|de|sur) la référence(?! de (?:chaque|l[’']API)| du moteur)|\bla référence (?:stocke|fait|garde|utilise)\b|\bla référence a(?:vait)?(?![\wÀ-ÿ]|\s+(?:[\wÀ-ÿ]+\s+)?été)/i
/** The translations also refuse « écart déclaré / assumé », which no document does. */
const CITED_FR = new RegExp(`${CITED_FR_DOCS.source}|écarts? (?:déclaré|assumé)s?`, 'i')

/**
 * Every source of the editor, as text, this guard aside (a glob never returns the module that
 * runs it). Read through Vite rather than through `fs`: `src` has no filesystem.
 */
const SOURCES: Record<string, string> = import.meta.glob('./**/*.{ts,tsx,css}', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/**
 * The node side: the manifest, build scripts, the translation pipeline with its brief and glossary,
 * the bridge. And the documents.
 */
const TOOLS: Record<string, string> = import.meta.glob(
  [
    '/package.json',
    '/scripts/**/*.{ts,json,md}',
    '/bridge/**/*.ts',
    '/docs/**/*.md',
    '/README.md',
    '/CONTRIBUTING.md',
    '/.github/**/*.md',
    '/packages/**/*.md',
    // The translation memory: written by `assemble.ts`, never by hand, from the bundles checked here.
    '!/scripts/i18n/sources.json',
  ],
  { query: '?raw', import: 'default', eager: true },
)

/** The files allowed to name it. Each one is about the preset, or is this rule. */
const ALLOWED_FILES = new Set([
  // The preset itself: its id `'unreal'` and the gestures and keys its scheme sets.
  'src/shared/domain/navigationPreset.ts',
  // The default key map: its comments name the Unreal keys it shares (the author's exception).
  'src/shared/domain/commandRegistry.ts',
  // The tests of that preset's keys and gestures (`SCHEME_OF.unreal`, `setNavigationPreset`).
  'src/shared/domain/navigationPreset.test.ts',
  'src/shared/domain/commandPlatform.test.ts',
  'src/engine/navigationMath.test.ts',
  'src/stores/bindings.test.ts',
  // The agent-facing descriptions of `editor.bindings` and `editor.setNavigationPreset` list the
  // preset ids an agent may pass.
  'src/features/editor/bindingActions.ts',
  // The translators' brief: it states the rule and its one exception.
  'scripts/i18n/TRANSLATOR.md',
])

/** The translation keys allowed to name it, in every language. */
const ALLOWED_KEYS = new Set([
  // The preset's label in the navigation list (Studio, Unreal Engine, Unity, Blender, Roblox).
  'settings.navigationPreset.unreal',
  // Two navigation settings beside the presets, AI Desktop Studio's own lines word for word (ISO):
  // they lose the name in ADS first, then here.
  'settings.navigationCustomFly.help',
  'settings.orbitUnderCursor.help',
])

/** `./features/x.ts` and `/scripts/x.ts`, as the repository names them. */
const repoPath = (path: string) => path.replace(/^\.\//, 'src/').replace(/^\//, '')

const files = Object.entries({ ...SOURCES, ...TOOLS }).map(([path, text]): [string, string] => [
  repoPath(path),
  text,
])

/**
 * A comment's leader (a block's `*` or its closing mark, `//`, or a document's quotation mark
 * `>`) and indentation, off a line joined to the one above. A block's opening `/*` never is: it
 * starts a passage.
 */
const LEADER = /^\s*(?:\*\/?|\/\/|>)?\s*/
/** A Markdown fence, opening or closing a block of code. */
const FENCE = /^\s*(?:```|~~~)/
/** A Markdown line that is no prose: a blank, a heading, a table row. */
const NOT_PROSE = /^\s*(?:$|#|\|)/
/** A Markdown list item: it starts a sentence of its own. */
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/
/** A Markdown quotation line: the one comment a document has. */
const QUOTE = /^\s*>/

/**
 * Whether the document line `next` goes on with the sentence of `line`: two quotation lines, or
 * two prose lines, the second no list item. A quotation is joined to no prose, nor prose to it.
 */
const continuesProse = (line: string, next: string) =>
  QUOTE.test(line)
    ? QUOTE.test(next)
    : !QUOTE.test(next) && !NOT_PROSE.test(line) && !NOT_PROSE.test(next) && !LIST_ITEM.test(next)

/** How a source line ends: a block or a template literal open, a `//` comment, a string and `+`. */
type Ending = { open: 'block' | 'template' | undefined; comment: boolean; plus: boolean }
/** A source's first line follows nothing. */
const START: Ending = { open: undefined, comment: false, plus: false }
/** A block's first line: `/*` or `/**`, `{/*` in JSX. */
const BLOCK = /^\s*\{?\/\*/
/** A line that is a `//` comment from its start. */
const COMMENT_LINE = /^\s*\/\//
/** A string closed before the `+` that ends its line; a string that begins its line. */
const STRING_CUT = /\s*['"`]\s*\+$/
const STRING_START = /^\s*['"`]/
/**
 * A string or a regular expression, tried where it starts: a backtick or a `//` in it is text. A
 * slash starts an expression after an operator, a bracket, `return` or `=>`; else it divides.
 */
const QUOTED =
  /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|(?<=(?:^|[=(,:[!&|?{;]|return|=>)\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\])+\//y

/**
 * How a source line ends, from what was open at its start. A block runs from the line that begins
 * with its opening mark to the one that holds its closing mark, a template literal from a backtick
 * to the next: backticks counted outside strings, regular expressions and comments.
 */
function endOf(line: string, open: Ending['open']): Ending {
  if (open === 'block' || (!open && BLOCK.test(line)))
    return { ...START, open: line.includes('*/') ? undefined : 'block' }
  if (!open && COMMENT_LINE.test(line)) return { ...START, comment: true }
  let template = open === 'template'
  for (let at = 0; at < line.length; at++) {
    const char = line.charAt(at)
    if (char === '\\') at++
    else if (char === '`') template = !template
    else if (!template && line.startsWith('//', at)) return { ...START, comment: true }
    else if (!template && /['"/]/.test(char)) {
      QUOTED.lastIndex = at
      if (QUOTED.test(line)) at = QUOTED.lastIndex - 1
    }
  }
  return template
    ? { ...START, open: 'template' }
    : { ...START, plus: STRING_CUT.test(line.trimEnd()) }
}

/**
 * Whether the source line `next` goes on with the line that ended as `end`: the next line of a
 * block or of a template literal; a `//` line after a comment, on a line of its own or after code;
 * a string after a string and `+`. A comment is joined to no code below it.
 */
const continuesSource = (end: Ending, next: string) =>
  end.open !== undefined ||
  (end.comment ? COMMENT_LINE.test(next) : end.plus && STRING_START.test(next))

/** Lines read as one: the first one's index, the lines, their text, where each starts in it. */
type Passage = { first: number; lines: string[]; text: string; starts: number[] }

/**
 * A file's passages: each line with those that go on with it (`continuesProse`,
 * `continuesSource`), their leaders off; a string cut by `+` is read as one, its two quotes and
 * the `+` off. In a document, a fenced block's lines, its fences included, are code: joined to
 * nothing.
 */
function passagesOf(path: string, text: string) {
  const document = path.endsWith('.md')
  const passages: Passage[] = []
  let fenced = false
  // A document's line above, none after code; how a source's line above ended.
  let previous: string | undefined
  let end = START
  text.split('\n').forEach((line, index) => {
    const fence = document && FENCE.test(line)
    const code = fenced || fence
    if (fence) fenced = !fenced
    const last = passages[passages.length - 1]
    const joined = document
      ? previous !== undefined && !code && continuesProse(previous, line)
      : continuesSource(end, line)
    if (last && joined) {
      if (end.plus) last.text = last.text.replace(STRING_CUT, '')
      last.starts.push(last.text.length + 1)
      last.text += ` ${line.replace(end.plus ? STRING_START : LEADER, '').trimEnd()}`
      last.lines.push(line)
    } else passages.push({ first: index, lines: [line], text: line.trimEnd(), starts: [0] })
    previous = code ? undefined : line
    if (!document) end = endOf(line, end.open)
  })
  return passages
}

/** Each file's passages, made once for every word scanned below. */
const PASSAGES = new Map(
  files.map(([path, text]): [string, Passage[]] => [path, passagesOf(path, text)]),
)

/**
 * The lines of `path` that write `word`, read in passages, so a clause a comment wraps (« … as
 * the » / « * reference does ») is caught. Each match is reported once, on the line where it
 * starts: the matches of a passage do not overlap (« … dans » / « * la référence stocke » is one).
 */
const mentions = (path: string, word = UNREAL) => {
  const passages = PASSAGES.get(path)
  if (!passages) throw new Error(`${path} is no file this guard reads`)
  return passages.flatMap(({ first, lines, text, starts }) => {
    // Most passages write no word: a search, which keeps no state whatever the flags, skips them
    // before any global scan; `matchAll` needs the `g` flag, which a word may carry already.
    if (text.search(word) < 0) return []
    const scan = new RegExp(word.source, word.flags.includes('g') ? word.flags : `${word.flags}g`)
    const at = [...text.matchAll(scan)].map(({ index }) =>
      starts.findLastIndex(start => start <= index),
    )
    return [...new Set(at)].map(line => `${path}:${first + line + 1}: ${lines[line].trim()}`)
  })
}

/** That no file this guard reads, of those `read` keeps, writes `word`: its lines if one does. */
const expectWrittenNowhere = (word: RegExp, read: (path: string) => boolean = () => true) => {
  const found = files.filter(([path]) => read(path)).flatMap(([path]) => mentions(path, word))
  expect(found).toEqual([])
}

function flatten(bundle: unknown, prefix = '', into = new Map<string, string>()) {
  if (!isRecord(bundle)) return into
  for (const [name, value] of Object.entries(bundle)) {
    const key = prefix ? `${prefix}.${name}` : name
    if (isRecord(value)) flatten(value, key, into)
    else into.set(key, String(value))
  }
  return into
}

/** Every language's lines, flattened once for all the scans below. */
const LINES = Object.entries(TRANSLATIONS).map(
  ([language, bundle]): [string, [string, string][]] => [language, [...flatten(bundle)]],
)

/** The translated lines `hit` refuses, as `language key: text`. */
const shownBy = (hit: (text: string, language: string, key: string) => boolean) =>
  LINES.flatMap(([language, lines]) =>
    lines
      .filter(([key, text]) => hit(text, language, key))
      .map(([key, text]) => `${language} ${key}: ${text}`),
  )

describe('the word « Unreal »', () => {
  it('is written in no source of the editor but the navigation preset named after it', () => {
    expectWrittenNowhere(UNREAL, path => path.startsWith('src/') && !ALLOWED_FILES.has(path))
  })

  it('is written in no script, bridge file or document but the translators’ brief', () => {
    expectWrittenNowhere(UNREAL, path => !path.startsWith('src/') && !ALLOWED_FILES.has(path))
  })

  it('names no file', () => {
    expect(files.map(([path]) => path).filter(path => UNREAL.test(path))).toEqual([])
  })

  it('is shown by no translation but the preset’s label, in any language', () => {
    const found = shownBy((text, _language, key) => UNREAL.test(text) && !ALLOWED_KEYS.has(key))
    expect(found).toEqual([])
  })

  it('keeps no allowance that no longer names it', () => {
    const texts = new Map(files)
    const stale = [...ALLOWED_FILES].filter(path => !UNREAL.test(texts.get(path) ?? ''))
    const keys = flatten(TRANSLATIONS.fr)
    const staleKeys = [...ALLOWED_KEYS].filter(key => !UNREAL.test(keys.get(key) ?? ''))
    expect([...stale, ...staleKeys]).toEqual([])
  })
})

describe('the veiled citations, the engine-side veils and the name of its animation system', () => {
  it.each(FORBIDDEN)('%s are written in no source, script, bridge file or document', (_, word) => {
    expectWrittenNowhere(word)
  })

  // The words are English and French: the 13 other languages are translated from the French
  // (`scripts/i18n/TRANSLATOR.md`), so no citation reaches them that the French does not hold.
  // All fifteen are read all the same: a word copied untranslated is caught there too.
  it.each(FORBIDDEN)(
    '%s, in English and French, are shown by no translation, in any language',
    (_, word) => {
      expect(shownBy(text => word.test(text))).toEqual([])
    },
  )
})

/** The languages whose help texts are read for « the reference »: the others are built from fr. */
const CITED: Record<string, RegExp[]> = { en: CITED_IN_ENGLISH, fr: [CITED_FR] }

describe('« the reference » cited as another product', () => {
  it('is cited by no source, script, bridge file or document, in English', () => {
    const found = files.flatMap(([path]) => CITED_IN_ENGLISH.flatMap(word => mentions(path, word)))
    expect(found).toEqual([])
  })

  it('is cited by no document, in French', () => {
    expectWrittenNowhere(CITED_FR_DOCS, path => path.endsWith('.md'))
  })

  it('is cited by no English or French translation', () => {
    const found = shownBy((text, language) => (CITED[language] ?? []).some(word => word.test(text)))
    expect(found).toEqual([])
  })
})

/**
 * Its tools are cited no more than its name — the particle editor is not « Niagara’s », the
 * character tab not « Persona’s »: a line says what the editor’s own panel does.
 */
const TOOL_NAMES = /\b(niagara|persona)\b/i
/** Spanish and Italian say « persona » for a person: there, only the particle editor’s name. */
const TOOL_NAMES_ABROAD = /\bniagara\b/i

describe('the names of its tools', () => {
  it('are written in no source, script, bridge file or document', () => {
    expectWrittenNowhere(TOOL_NAMES)
  })

  it('are shown by no translation, in any language', () => {
    const found = shownBy((text, language) =>
      (language === 'fr' || language === 'en' ? TOOL_NAMES : TOOL_NAMES_ABROAD).test(text),
    )
    expect(found).toEqual([])
  })
})

/**
 * Its source code is cited no more than its tools: a comment says what the editor's code does,
 * never which of its functions, types or fields it stands for. Three marks tell its names from
 * ours and our libraries': a function's underscore suffix (`ApplyPaintBucket_Add`), a type's
 * one-letter prefix before two capitalised words, the last may be digits then capitals
 * (`FGrassVariety`, `UTexture2D`), a flag's `b` before a capitalised word then a capital, or one
 * word of four letters (`bIsSelected`, `bHidden`). A word is a capital then a lower-case letter,
 * so an acronym, a one-word type and a short field (`bInv`) pass. An extension lets only a
 * suffixed name by (`Peak_Up.png`, not `FGrassVariety.png`); a full stop lets none by.
 *
 * A name is refused after `::`, or inside a backticked span where it follows the opening backtick
 * or any character but an identifier's, `/`, a quote, `{` or `-`, which make it a path or a
 * string. A span is told by backtick parity from the passage's start, so prose between two spans
 * is not read; a lone backtick in a string flips it for the rest of its passage.
 *
 * The limits: an asset of ours bare in backticks (`Dusk_Rt`) is refused, so it is written with its
 * extension, quoted or in a path; a library's type parameter of a `T` before two capitalised words
 * would be refused, and none is cited. A plain capitalised name carries no mark and is let by.
 */
const CITED_AT = /(?<=^[^`]*(?:`[^`]*`[^`]*)*`(?:[^`]*[^\w$/'"{\-`])?|::)/.source
/** A word of its names: a capital then a lower-case letter. */
const WORD = /[A-Z][a-z][a-z0-9]*/.source
/**
 * `name` where it is cited, ending where its identifier does. The name is tried first, as a
 * lookahead: the span's lookbehind reads back to the passage's start, so it runs only where a
 * name stands.
 */
const cited = (name: string) => {
  const whole = `${name}(?![\\w$])`
  return new RegExp(`(?=${whole})${CITED_AT}${whole}`)
}

const SUFFIXED_FUNCTION = cited(`(?:${WORD})+(?:_(?:${WORD})+)+(?!\\.[A-Za-z0-9])`)
const PREFIXED_TYPE = cited(`[UFAETS](?:${WORD})+(?:${WORD}|\\d+[A-Z]+)`)
const FLAG = cited(`b[A-Z][a-z](?:[a-z0-9]*(?:[A-Z][a-z0-9]*)+|[a-z]{2}[a-z0-9]*)`)

/** Each mark: its pattern, names it refuses, and names of ours, or of our libraries, it lets by. */
const SOURCE_NAMES: [string, RegExp, string[], string[]][] = [
  [
    'a function’s underscore suffix',
    SUFFIXED_FUNCTION,
    [
      '`ApplyPaintBucket_Add`',
      '`Foo_Bar`',
      '`Server_Fire`',
      '`ApplyPaintBucket_Remove()`',
      '`FEdMode::Apply_Add`',
      'it calls FEdMode::Apply_Add.',
      'it calls FEdMode::Apply_Add. Then',
      '`x = Server_Fire`',
      // The limit above: an asset of ours named bare.
      '`Dusk_Rt`',
    ],
    [
      '`Main_HLOD`',
      '`T3D_BRIDGE_PORT`',
      '`Peak_Up.png`',
      '`Landscape_5207rq`',
      '`Dusk/Dusk_Rt.png`',
      '`${folder}/Dusk_Rt.png`',
      '`"Tiled_Brass"`',
      "`'Rock_Inst'`",
      // Prose between two spans is no span.
      '`one` then Player_Module and `two`',
    ],
  ],
  [
    'a type’s one-letter prefix',
    PREFIXED_TYPE,
    [
      '`FGrassVariety`',
      '`ULandscapeGrassType`',
      '`EBlendMode`',
      '`TSharedPtr<FFoo>`',
      '`TArray<FFoliageInstance>`',
      '`TMap<FName, FFoliageInfo>`',
      '`const FGrassVariety&`',
      '`UTexture2D`',
      '`FVector2D`',
      '`FBox2D`',
      '`~FGrassVariety()`',
      '`[FGrassVariety]`',
      // Only a suffixed name lets an extension by.
      '`FGrassVariety.png`',
    ],
    [
      '`EXRLoader`',
      '`AIChoice`',
      '`SRGBColorSpace`',
      '`TResult`',
      '`UInt8`',
      '`FBXLoader`',
      '`TFunction`',
      '`FoliageType`',
      '`TextureView`',
      '`Float32Array`',
      '`Uint8Array`',
      '`${base}/FGrassVariety.png`',
    ],
  ],
  [
    'a flag’s `b` prefix',
    FLAG,
    [
      '`bCastDynamicShadow`',
      '`bUseGrid`',
      '`bIsSelected`',
      '`bHidden`',
      '`bEnabled`',
      '`AFoliage::bAlignToNormal`',
      '`Component->bCastDynamicShadow`',
      '`FoliageType.bAlignToNormal`',
      '`!bCastDynamicShadow`',
    ],
    [
      '`bRe`',
      '`bIm`',
      '`bInv`',
      '`bMin`',
      '`bMax`',
      '`bLen`',
      '`aInv * bInv`',
      '`blendMode`',
      '`bytes`',
      '`b`',
    ],
  ],
]

describe('the names of its source code', () => {
  it.each(SOURCE_NAMES)('%s: its names are refused, ours let by', (_, word, refused, ours) => {
    expect(refused.filter(text => !word.test(text))).toEqual([])
    expect(ours.filter(text => word.test(text))).toEqual([])
  })

  it.each(SOURCE_NAMES)(
    '%s is written in no source, script, bridge file or document',
    (_, word) => {
      expectWrittenNowhere(word)
    },
  )
})
