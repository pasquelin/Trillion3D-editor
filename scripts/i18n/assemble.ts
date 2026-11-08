/**
 * Builds the thirteen translated languages (`src/i18n/<lang>/`) from the French and English the
 * author writes, and keeps `sources.json`, the record that makes the built files the translation
 * memory. Each line takes, in this order:
 *
 * 1. its current translation when the English + French it was made from (its hash in
 *    `sources.json`) are today's: a line corrected by hand keeps its correction;
 * 2. AI Desktop Studio's translation when ADS has the same key with the same English and French —
 *    a starting point for a new line, no longer a rule over the editor's own (AGENTS.md);
 * 3. one set aside when its English or French changed (`stale`), now they are back;
 * 4. ADS's translation of the same English + French under another key;
 * 5. a translator's checked output, when a round is applied (`apply.ts`);
 * 6. otherwise the English, listed as pending: `allLanguages.test.ts` flags it, a round takes it.
 *
 * A line a review sent back (`round.ts --keys`) is the exception: its checked output replaces its
 * current translation, and is recorded like any other.
 *
 * A translation whose English or French changed is set aside (`stale`): the next round shows it to
 * the translator, and the line gets it back if its source returns.
 *
 *   node scripts/i18n/assemble.ts [--dir <i18n folder>] [--memory <sources.json>] [--seed]
 *
 * `--seed` starts the record from bundles another tool built: every current line counts as made
 * from today's English + French, but one still reading the English that the cognates fixture does
 * not name.
 */
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  ADS_I18N,
  familyHash,
  flatBundle,
  flatten,
  FORMS,
  type Forms,
  I18N,
  isMain,
  type Lang,
  LANGS,
  MEMORY,
  type Memory,
  norm,
  pairHash,
  pathsOf,
  PLURAL,
  pluralForms,
  readMemory,
  readSections,
  sectionNames,
  type Target,
  TARGETS,
  type Tree,
  writeIfChanged,
  writeJson,
} from './bundle.ts'
import { readCognates, syncCognates, translatable } from './cognates.ts'
import { writeIndexes } from './indexes.ts'

/**
 * A round's checked outputs, per language: a line's text by its hash, a family's by its base, and
 * by key the lines a review sent back, with the hash of the source they were redone from.
 */
type RoundInput = ReadonlyMap<
  Target,
  {
    strings: ReadonlyMap<string, string>
    plurals: ReadonlyMap<string, { hash: string; forms: Forms }>
    redo?: ReadonlyMap<string, { hash: string; text: string }>
  }
>

type AssembleOptions = {
  dir?: string
  memory?: string
  seed?: boolean
  round?: RoundInput
}

type Entry =
  | { kind: 'group'; name: string; key: string; node: Tree }
  | { kind: 'line'; name: string; key: string }
  | { kind: 'family'; name: string; key: string; forms: string[] }

/** A node's children, a plural family (`x_one`, `x_other`…) as one entry at its first form. */
function entriesOf(node: Tree, prefix: string): Entry[] {
  const entries: Entry[] = []
  const families = new Set<string>()
  for (const [name, value] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${name}` : name
    if (typeof value !== 'string') {
      entries.push({ kind: 'group', name, key, node: value })
      continue
    }
    const plural = PLURAL.exec(name)
    if (!plural) {
      entries.push({ kind: 'line', name, key })
      continue
    }
    const base = name.slice(0, -plural[0].length)
    if (families.has(base)) continue
    families.add(base)
    const forms = FORMS.filter(form => `${base}_${form}` in node)
    entries.push({ kind: 'family', name: base, key: prefix ? `${prefix}.${base}` : base, forms })
  }
  return entries
}

/** The id a plural family goes by in `pending` and `stale`. */
export const familyId = (base: string) => `${base}_*`

const same = (a: string | undefined, b: string | undefined) =>
  a !== undefined && b !== undefined && norm(a) === norm(b)

export function assemble(options: AssembleOptions = {}) {
  const dir = options.dir ?? I18N
  const memoryPath = options.memory ?? MEMORY
  const names = sectionNames(dir)
  const frSections = readSections(dir, 'fr', names)
  const enSections = readSections(dir, 'en', names)
  const fr = new Map<string, string>()
  const en = new Map<string, string>()
  for (const name of names) {
    flatten(frSections.get(name) ?? {}, '', fr)
    flatten(enSections.get(name) ?? {}, '', en)
  }
  const memory = readMemory(memoryPath)
  const recorded = flatten(memory.sources)

  /** A family's French forms with their English: what its hash covers. */
  const sourceOf = (base: string, forms: readonly string[]) =>
    forms.map((form): [string, string, string] => [
      form,
      en.get(`${base}_${form}`) ?? '',
      fr.get(`${base}_${form}`) ?? '',
    ])

  // Today's hash of every line (a family's under its id), and the tree `sources.json` keeps.
  const today = new Map<string, string>()
  const hashes = (node: Tree, prefix: string): Tree => {
    const tree: Tree = {}
    for (const entry of entriesOf(node, prefix)) {
      if (entry.kind === 'group') tree[entry.name] = hashes(entry.node, entry.key)
      else if (entry.kind === 'line') {
        const french = fr.get(entry.key) ?? ''
        const hash = pairHash(en.get(entry.key) ?? french, french)
        today.set(entry.key, hash)
        tree[entry.name] = hash
      } else {
        const hash = familyHash(sourceOf(entry.key, entry.forms))
        today.set(familyId(entry.key), hash)
        for (const form of entry.forms) tree[`${entry.name}_${form}`] = hash
      }
    }
    return tree
  }
  const sources: Tree = {}
  for (const name of names) Object.assign(sources, hashes(frSections.get(name) ?? {}, ''))

  const adsFound = existsSync(resolve(ADS_I18N, 'fr'))
  const ads = new Map<Lang, Map<string, string>>(
    LANGS.map(lang => [lang, adsFound ? flatBundle(ADS_I18N, lang) : new Map<string, string>()]),
  )
  const adsEn = ads.get('en') ?? new Map<string, string>()
  const adsFr = ads.get('fr') ?? new Map<string, string>()
  const adsByPair = new Map<string, string[]>()
  for (const [key, text] of adsEn) {
    const french = adsFr.get(key)
    if (PLURAL.test(key) || french === undefined) continue
    const pair = `${norm(text)}\u0000${norm(french)}`
    adsByPair.set(pair, [...(adsByPair.get(pair) ?? []), key])
  }
  const cognates = options.seed ? readCognates(dir) : new Map<Lang, string[]>()

  const bundles = new Map<Lang, Map<string, string>>([
    ['fr', fr],
    ['en', en],
  ])
  const pending = new Map<Target, Set<string>>()
  const stale: Memory['stale'] = {}
  const fromRound = new Map<Target, number>()
  const changed: string[] = []

  for (const lang of TARGETS) {
    const current = flatBundle(dir, lang)
    const wasPending = new Set([...(memory.pending.all ?? []), ...(memory.pending[lang] ?? [])])
    const adsLang = ads.get(lang) ?? new Map<string, string>()
    const round = options.round?.get(lang)
    const need = pluralForms(lang)
    const waiting = new Set<string>()
    const out = new Map<string, string>()
    let taken = 0

    /** A line the guard would call untranslated: what `--seed` must not take for a translation. */
    const readsEnglish = (key: string) =>
      current.get(key) === en.get(key) &&
      translatable(fr.get(key), en.get(key)) &&
      !(cognates.get(lang) ?? []).includes(key)

    /** The hash the current text of a line was made from, when it is a translation. */
    const madeFrom = (id: string, recordedHash: string | undefined, english: boolean) => {
      if (options.seed) return english ? undefined : today.get(id)
      return wasPending.has(id) ? undefined : recordedHash
    }

    /** A line left in English keeps what was set aside for it, and the translation it just lost. */
    const setAside = (id: string, lost: string | undefined, text: string | Forms | undefined) => {
      const kept: [string, string | Forms][] = []
      for (const [old, byLang] of Object.entries(memory.stale[id] ?? {})) {
        const value = byLang[lang]
        if (value !== undefined) kept.push([old, value])
      }
      if (lost !== undefined && lost !== today.get(id) && text !== undefined)
        kept.push([lost, text])
      for (const [old, value] of kept) ((stale[id] ??= {})[old] ??= {})[lang] = value
    }

    const line = (key: string): string => {
      const french = fr.get(key) ?? ''
      const english = en.get(key) ?? french
      const hash = today.get(key)
      const text = current.get(key)
      const from =
        text === undefined ? undefined : madeFrom(key, recorded.get(key), readsEnglish(key))
      const redone = round?.redo?.get(key)
      if (redone !== undefined && redone.hash === hash) {
        taken += 1
        return redone.text
      }
      if (from === hash && text !== undefined) return text
      // A starting point, no longer a rule: the editor goes its own way (AGENTS.md), and a line
      // corrected by hand keeps its correction over ADS's.
      const fromAds = adsLang.get(key)
      if (same(adsEn.get(key), english) && same(adsFr.get(key), french) && fromAds !== undefined)
        return fromAds
      const back = hash === undefined ? undefined : memory.stale[key]?.[hash]?.[lang]
      if (typeof back === 'string') return back
      const counts = new Map<string, number>()
      for (const other of adsByPair.get(`${norm(english)}\u0000${norm(french)}`) ?? []) {
        const word = adsLang.get(other)
        if (word !== undefined) counts.set(word, (counts.get(word) ?? 0) + 1)
      }
      const best = [...counts].sort((a, b) => b[1] - a[1])[0]
      if (best) return best[0]
      const translated = hash === undefined ? undefined : round?.strings.get(hash)
      if (translated !== undefined) {
        taken += 1
        return translated
      }
      waiting.add(key)
      setAside(key, from, text)
      return english
    }

    const family = (base: string, sourceForms: readonly string[]): Forms => {
      const id = familyId(base)
      const keyOf = (form: string) => `${base}_${form}`
      const hash = today.get(id)
      const forms = FORMS.filter(form => sourceForms.includes(form) || need.has(form))
      const adsForms = FORMS.filter(form => adsLang.has(keyOf(form)))
      const sameAsAds = sourceForms.every(
        form =>
          same(adsEn.get(keyOf(form)), en.get(keyOf(form))) &&
          same(adsFr.get(keyOf(form)), fr.get(keyOf(form))),
      )
      if (sameAsAds && forms.every(form => adsForms.includes(form)))
        return Object.fromEntries(adsForms.map(form => [form, adsLang.get(keyOf(form)) ?? '']))
      const text = forms.every(form => current.has(keyOf(form)))
        ? Object.fromEntries(forms.map(form => [form, current.get(keyOf(form)) ?? '']))
        : undefined
      const recordedHash = sourceForms.map(form => recorded.get(keyOf(form))).find(Boolean)
      const from =
        text === undefined
          ? undefined
          : madeFrom(
              id,
              recordedHash,
              sourceForms.some(form => readsEnglish(keyOf(form))),
            )
      if (from === hash && text) return text
      const fill = (given: Forms | undefined) =>
        given && forms.every(form => given[form] !== undefined || given.other !== undefined)
          ? Object.fromEntries(forms.map(form => [form, given[form] ?? given.other ?? '']))
          : undefined
      const back = hash === undefined ? undefined : memory.stale[id]?.[hash]?.[lang]
      const restored = typeof back === 'object' ? fill(back) : undefined
      if (restored) return restored
      const offered = round?.plurals.get(base)
      const translated = offered && offered.hash === hash ? fill(offered.forms) : undefined
      if (translated) {
        taken += 1
        return translated
      }
      waiting.add(id)
      setAside(id, from, text)
      const source = sourceOf(base, sourceForms)
      const other = source.find(([form]) => form === 'other')
      return Object.fromEntries(
        forms.map(form => [form, (source.find(([f]) => f === form) ?? other)?.[1] ?? '']),
      )
    }

    const build = (node: Tree, prefix: string): Tree => {
      const tree: Tree = {}
      for (const entry of entriesOf(node, prefix)) {
        if (entry.kind === 'group') tree[entry.name] = build(entry.node, entry.key)
        else if (entry.kind === 'line') {
          const text = line(entry.key)
          tree[entry.name] = text
          out.set(entry.key, text)
        } else {
          for (const [form, text] of Object.entries(family(entry.key, entry.forms))) {
            tree[`${entry.name}_${form}`] = text
            out.set(`${entry.key}_${form}`, text)
          }
        }
      }
      return tree
    }

    const folder = resolve(dir, lang)
    const texts = names.map((name): [string, string] => [
      name,
      JSON.stringify(build(frSections.get(name) ?? {}, ''), null, 2) + '\n',
    ])
    for (const file of existsSync(folder) ? readdirSync(folder) : [])
      if (file.endsWith('.json') && !names.includes(file)) {
        rmSync(resolve(folder, file))
        changed.push(resolve(folder, file))
      }
    for (const [name, text] of texts)
      if (writeIfChanged(resolve(folder, name), text)) changed.push(resolve(folder, name))
    bundles.set(lang, out)
    pending.set(lang, waiting)
    fromRound.set(lang, taken)
  }

  const isPending = (lang: Target, key: string) => {
    const ids = pending.get(lang)
    return ids !== undefined && (ids.has(key) || ids.has(familyId(key.replace(PLURAL, ''))))
  }
  // A new line is pending in all thirteen languages: listed once.
  const first = pending.get(TARGETS[0] ?? 'de') ?? new Set<string>()
  const everywhere = new Set(
    [...first].filter(id => TARGETS.every(lang => pending.get(lang)?.has(id))),
  )
  const lists: [string, string[]][] = [
    ['all', [...everywhere]],
    ...TARGETS.map((lang): [string, string[]] => [
      lang,
      [...(pending.get(lang) ?? [])].filter(id => !everywhere.has(id)),
    ]),
  ]
  const next: Memory = {
    pending: Object.fromEntries(lists.filter(([, ids]) => ids.length > 0)),
    stale,
    sources,
  }
  if (writeJson(memoryPath, next)) changed.push(memoryPath)
  changed.push(...writeIndexes(dir, names))
  const { moves, written } = syncCognates(dir, bundles, isPending)
  changed.push(...written)
  return {
    fr,
    en,
    ads,
    adsFound,
    today,
    bundles,
    pending,
    stale,
    fromRound,
    changed,
    moves,
    isPending,
  }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  const { dir, memory } = pathsOf(args)
  const result = assemble({ dir, memory, seed: args.includes('--seed') })
  if (!result.adsFound)
    console.warn(`AI Desktop Studio's bundles not found (${ADS_I18N}): its words were not reused.`)
  const counts = Object.fromEntries([...result.pending].map(([lang, ids]) => [lang, ids.size]))
  console.log('pending (still English):', JSON.stringify(counts))
  for (const move of result.moves) console.log('cognates fixture:', move)
  console.log(`${result.changed.length} file(s) written`)
}
