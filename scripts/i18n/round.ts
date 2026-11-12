/**
 * Builds a translation round: every line `assemble.ts` leaves in English, per language, cut into
 * parts a translator takes whole — one Sonnet sub-agent per language and part, briefed by
 * `TRANSLATOR.md`. Assembles first, so the round starts from bundles up to date.
 *
 *   node scripts/i18n/round.ts [--force]
 *   node scripts/i18n/round.ts --keys <key,key…> [--langs <lang,lang…>] [--why <review note>]
 *   node scripts/i18n/round.ts --redo <file.json>
 *   node scripts/i18n/round.ts --except <prefix,prefix…>
 *
 * Each part carries what keeps a translator consistent: the glossary of UI names
 * (`glossary.json`, read in that language), the line's earlier translation when only its source
 * moved (`before`, from `sources.json`'s `stale`), ADS's wording of the same key when it has one,
 * and the neighbouring lines already translated. A round in progress is never overwritten but by
 * `--force`: `apply.ts` deletes the folder once every part is in.
 *
 * `--keys` sends lines already translated back to the translator, in the languages `--langs` names
 * (all thirteen when it is left out): a review found them wrong, though their French did not move.
 * Each comes with its current text and the review's note (`redo: { yours, why }`), and `apply.ts`
 * puts its checked output in place of that text, so the next assemble keeps the fix. `--redo`
 * reads several such groups from a file, `[{ "keys": […], "langs": […], "why": "…" }]`. A key
 * ADS has with the same English and French cannot be sent back: the editor takes ADS's words for
 * it, so the fix belongs in ADS. Such a review round holds only the lines it sends back: the lines
 * pending wait for an ordinary round, so neither holds the other up (`--round <folder>` keeps it
 * apart from one in progress).
 *
 * `--except` leaves out the pending lines whose key starts with a prefix: text still being written,
 * which another round takes once it has settled.
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { assemble, familyId } from './assemble.ts'
import {
  type Forms,
  FORMS,
  isMain,
  isTarget,
  norm,
  option,
  pathsOf,
  PLURAL,
  pluralForms,
  readJson,
  ROUND,
  shown,
  TARGETS,
  type Target,
  writeJson,
} from './bundle.ts'
import {
  jobPath,
  type Job,
  type LineItem,
  type Part,
  partPath,
  type PluralItem,
  termsPath,
} from './roundFiles.ts'

/** About this many characters of French per part, and never more than this many lines. */
const SIZE = 4200
const MOST = 75

/**
 * `glossary.json`: a UI name (French, with a note on what it is) → its word in each language, or
 * the editor key (`key`) or ADS key (`ads`) whose translation is that word, read live.
 */
const GLOSSARY = z
  .record(
    z.string(),
    z.union([
      z.object({ key: z.string() }),
      z.object({ ads: z.string() }),
      z.record(z.string(), z.string()),
    ]),
  )
  .parse(readJson(resolve(import.meta.dirname, 'glossary.json')))

const HINT = /Hint$|Note$|\.help$|\.description$/

/** Lines a review sends back: `--keys`/`--langs`/`--why`, or the groups of a `--redo` file. */
const REDO = z.array(
  z.object({
    keys: z.array(z.string()).min(1),
    langs: z.array(z.string()).optional(),
    why: z.string().optional(),
  }),
)
type RedoGroup = z.infer<typeof REDO>[number]

const list = (text: string | undefined) =>
  (text ?? '')
    .split(',')
    .map(word => word.trim())
    .filter(Boolean)

function redoGroups(args: readonly string[]): RedoGroup[] {
  const groups: RedoGroup[] = []
  const file = option(args, 'redo')
  if (file) groups.push(...REDO.parse(readJson(resolve(file))))
  const keys = list(option(args, 'keys'))
  if (keys.length) {
    const langs = list(option(args, 'langs'))
    groups.push({ keys, langs: langs.length ? langs : undefined, why: option(args, 'why') })
  } else if (option(args, 'langs') || option(args, 'why'))
    throw new Error('--langs and --why go with --keys <key,key…>.')
  return groups
}

/** Per language, the lines sent back and the review's note for each; refuses what cannot be redone. */
function sentBack(
  groups: readonly RedoGroup[],
  state: ReturnType<typeof assemble>,
): Map<Target, Map<string, string | undefined>> {
  const { fr, en, ads } = state
  const adsEn = ads.get('en') ?? new Map<string, string>()
  const adsFr = ads.get('fr') ?? new Map<string, string>()
  const wrong: string[] = []
  const sent = new Map<Target, Map<string, string | undefined>>()
  for (const group of groups) {
    const langs = group.langs ?? TARGETS
    for (const lang of langs)
      if (!isTarget(lang)) wrong.push(`${lang}: not one of the 13 languages`)
    for (const key of group.keys) {
      const french = fr.get(key)
      if (french === undefined) wrong.push(`${key}: no such key in French`)
      else if (PLURAL.test(key))
        wrong.push(`${key}: a plural form — only single lines are sent back`)
      else if (
        adsFr.get(key) !== undefined &&
        norm(adsFr.get(key) ?? '') === norm(french) &&
        norm(adsEn.get(key) ?? '') === norm(en.get(key) ?? french)
      )
        wrong.push(`${key}: ADS has this very line (same key, English and French) — fix it in ADS`)
      else
        for (const lang of langs.filter(isTarget)) {
          const byKey = sent.get(lang) ?? new Map<string, string | undefined>()
          byKey.set(key, group.why ?? byKey.get(key))
          sent.set(lang, byKey)
        }
    }
  }
  if (wrong.length) throw new Error(`Cannot send these back:\n  ${wrong.join('\n  ')}`)
  return sent
}

function buildRound(args: readonly string[]) {
  const { dir, memory, round } = pathsOf(args)
  if (existsSync(round) && !args.includes('--force'))
    throw new Error(
      `${shown(round)} holds a round in progress: finish it (pnpm i18n:apply) or pass --force.`,
    )
  const groups = redoGroups(args)
  const state = assemble({ dir, memory })
  const { fr, en, ads } = state
  const sent = sentBack(groups, state)
  const adsEn = ads.get('en') ?? new Map<string, string>()
  const adsFr = ads.get('fr') ?? new Map<string, string>()
  const order = new Map([...fr.keys()].map((key, rank) => [key, rank]))
  rmSync(round, { recursive: true, force: true })

  const summary: Record<string, string> = {}
  for (const lang of TARGETS) {
    // A line sent back while it is pending is left to the ordinary round, as every pending line.
    const redo = new Map(
      [...(sent.get(lang) ?? new Map<string, string | undefined>())].filter(
        ([key]) => !state.isPending(lang, key),
      ),
    )
    const except = list(option(args, 'except'))
    const waiting = groups.length
      ? new Set(redo.keys())
      : new Set(
          [...(state.pending.get(lang) ?? new Set<string>())].filter(
            id => !except.some(prefix => id.startsWith(prefix)),
          ),
        )
    if (waiting.size === 0) continue
    const bundle = state.bundles.get(lang) ?? new Map<string, string>()
    const adsLang = ads.get(lang) ?? new Map<string, string>()
    // A line sent back is no reference: kept out of the context, the terms and the glossary.
    const translated = (key: string) =>
      bundle.has(key) && !state.isPending(lang, key) && !redo.has(key)
    const before = (id: string): { yours: string | Forms } | undefined => {
      const old = Object.values(state.stale[id] ?? {})
        .map(byLang => byLang[lang])
        .find(value => value !== undefined)
      return old === undefined ? undefined : { yours: old }
    }

    // One item per English + French: the same sentence under two keys is translated once.
    const strings = new Map<string, { hash: string; keys: string[] }>()
    const families: { base: string; hash: string }[] = []
    for (const id of waiting) {
      const hash = state.today.get(id) ?? ''
      if (id.endsWith('_*')) families.push({ base: id.slice(0, -2), hash })
      else strings.set(hash, { hash, keys: [...(strings.get(hash)?.keys ?? []), id] })
    }
    const need = pluralForms(lang)
    const job: Job = { language: lang, strings: [], plurals: [] }
    const items: { item: LineItem | PluralItem; at: number; size: number }[] = []
    for (const { hash, keys } of strings.values()) {
      const id = `s${job.strings.length + 1}`
      const again = keys.filter(k => redo.has(k))
      job.strings.push(again.length ? { id, hash, keys, redo: again } : { id, hash, keys })
      const [key = '', ...more] = keys
      const item: LineItem = { id, key, fr: fr.get(key) ?? '', en: en.get(key) ?? '' }
      if (more.length) item.alsoShownAt = more
      const [first] = again
      if (first !== undefined) {
        const why = again.map(k => redo.get(k)).find(Boolean)
        item.redo = why
          ? { yours: bundle.get(first) ?? '', why }
          : { yours: bundle.get(first) ?? '' }
      }
      const adsKey = keys.find(k => adsLang.has(k))
      if (adsKey)
        item.ads = {
          fr: adsFr.get(adsKey) ?? '',
          en: adsEn.get(adsKey) ?? '',
          yours: adsLang.get(adsKey) ?? '',
        }
      const old = before(key)
      if (old) item.before = old
      const at = Math.min(...keys.map(k => order.get(k) ?? Infinity))
      items.push({ item, at, size: item.fr.length })
    }
    for (const { base, hash } of families) {
      const id = `p${job.plurals.length + 1}`
      job.plurals.push({ id, hash, base })
      const sourceForms = FORMS.filter(form => fr.has(`${base}_${form}`))
      // `many` is French's form for millions: the translator is shown `one` and `other`.
      const source = Object.fromEntries(
        sourceForms
          .filter(form => form !== 'many')
          .map(form => [
            form,
            { fr: fr.get(`${base}_${form}`) ?? '', en: en.get(`${base}_${form}`) ?? '' },
          ]),
      )
      const forms = FORMS.filter(form => sourceForms.includes(form) || need.has(form))
      const item: PluralItem = { id, key: base, kind: 'plural', forms, source }
      const old = before(familyId(base))
      if (old) item.before = old
      items.push({
        item,
        at: order.get(`${base}_other`) ?? Infinity,
        size: JSON.stringify(source).length / 2,
      })
    }
    items.sort((a, b) => a.at - b.at)

    const parts: (LineItem | PluralItem)[][] = []
    let open: (LineItem | PluralItem)[] = []
    let chars = 0
    for (const { item, size } of items) {
      open.push(item)
      chars += size
      if (chars >= SIZE || open.length >= MOST) {
        parts.push(open)
        open = []
        chars = 0
      }
    }
    const last = parts.at(-1)
    if (open.length && last && chars < SIZE / 3) last.push(...open)
    else if (open.length) parts.push(open)

    const glossary = glossaryOf(lang, bundle, translated, adsLang, adsEn, adsFr)
    const contextOf = (keys: readonly string[]) => {
      const picked = new Set<string>()
      for (const key of keys) {
        const label = key
          .replace(/Hint$/, '')
          .replace(/\.help$/, '.title')
          .replace(/Note$/, '')
        if (label !== key && translated(label)) picked.add(label)
      }
      const parents = new Set(
        keys.map(key => key.replace(PLURAL, '').split('.').slice(0, -1).join('.')),
      )
      for (const parent of parents) {
        const depth = parent.split('.').length + 1
        const siblings = [...fr.keys()].filter(
          key =>
            key.startsWith(parent + '.') &&
            key.split('.').length === depth &&
            translated(key) &&
            !PLURAL.test(key),
        )
        siblings.sort((a, b) => (fr.get(a) ?? '').length - (fr.get(b) ?? '').length)
        for (const sibling of siblings.slice(0, 6)) picked.add(sibling)
      }
      return [...picked]
        .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
        .map(key => ({
          key,
          fr: fr.get(key) ?? '',
          en: en.get(key) ?? '',
          yours: bundle.get(key) ?? '',
        }))
    }
    parts.forEach((partItems, rank) => {
      const keys = partItems.flatMap(item => [
        item.key,
        ...('alsoShownAt' in item ? (item.alsoShownAt ?? []) : []),
      ])
      const part: Part = {
        language: lang,
        pluralFormsOfLanguage: [...need],
        glossary,
        context: contextOf(keys),
        items: partItems,
      }
      writeJson(partPath(round, lang, `part-${String(rank + 1).padStart(2, '0')}`), part)
    })
    writeJson(jobPath(round, lang), job)
    mkdirSync(resolve(round, 'out', lang), { recursive: true })

    // The editor's short lines already translated, French + key → yours: grepped, never read whole.
    const terms: Record<string, string> = {}
    for (const [key, french] of fr) {
      const text = bundle.get(key)
      if (text === undefined || !translated(key) || HINT.test(key) || PLURAL.test(key)) continue
      if (french.length > 48 || (text === en.get(key) && french !== en.get(key))) continue
      terms[`${french}  (${key})`] = text
    }
    writeJson(termsPath(round, lang), terms)
    summary[lang] =
      `${parts.length} part(s): ${parts.map(p => p.length).join(' ')} lines` +
      (redo.size ? `, ${redo.size} sent back` : '')
  }
  return { round, summary }
}

/** The glossary in one language: its fixed words, and the UI names read off the live bundles. */
function glossaryOf(
  lang: Target,
  bundle: ReadonlyMap<string, string>,
  translated: (key: string) => boolean,
  adsLang: ReadonlyMap<string, string>,
  adsEn: ReadonlyMap<string, string>,
  adsFr: ReadonlyMap<string, string>,
): Record<string, string> {
  const words: Record<string, string> = {}
  for (const [label, entry] of Object.entries(GLOSSARY)) {
    if ('key' in entry) {
      const text = bundle.get(entry.key)
      if (text !== undefined && translated(entry.key)) words[label] = text
    } else if ('ads' in entry) {
      const text = adsLang.get(entry.ads)
      const kept = text !== adsEn.get(entry.ads) || adsFr.get(entry.ads) === adsEn.get(entry.ads)
      if (text !== undefined && kept) words[label] = text
    } else {
      const text = entry[lang]
      if (text !== undefined) words[label] = text
    }
  }
  return words
}

if (isMain(import.meta.url)) {
  try {
    const { round, summary } = buildRound(process.argv.slice(2))
    const languages = Object.keys(summary)
    if (languages.length === 0) {
      console.log('Nothing to translate: every line of the 13 languages is translated.')
    } else {
      // A round kept elsewhere (`--round`) is named again to the scripts that read it.
      const at = round === ROUND ? '' : ` --round ${shown(round)}`
      console.table(summary)
      console.log(
        [
          `Round written to ${shown(round)}/. One Sonnet sub-agent per language and part, told:`,
          `  Read scripts/i18n/TRANSLATOR.md, then translate ${shown(round)}/parts/<lang>/<part>.json`,
          `  into ${shown(round)}/out/<lang>/<part>.json, until \`node scripts/i18n/check.ts <lang> <part>${at}\` says 0 problems.`,
          `Then: pnpm i18n:check all${at}, and pnpm i18n:apply${at}.`,
        ].join('\n'),
      )
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
