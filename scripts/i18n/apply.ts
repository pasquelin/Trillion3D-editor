/**
 * Applies a translation round: every part whose output passes `check.ts` goes into the bundles,
 * through `assemble.ts`, which records each line's source hash in `sources.json` — from then on
 * the bundles hold the translation and the round is no longer needed. A line a review sent back
 * (`round.ts --keys`) has its translation replaced by the new one. A part with a problem, or
 * not written yet, is left for its translator; once every part is in, `.i18n-round/` is deleted.
 *
 *   node scripts/i18n/apply.ts
 *
 * Quotation marks are made the language's own on the way in (« » for Spanish, „ “ for German…),
 * as ADS and the editor write them.
 */
import { existsSync, rmSync } from 'node:fs'
import { assemble } from './assemble.ts'
import { type Forms, isMain, pathsOf, readJson, shown, type Target, TARGETS } from './bundle.ts'
import { checkPart } from './check.ts'
import { isPlural, jobPath, outPath, partsOf, readJob, readPart } from './roundFiles.ts'

const STYLE: Record<Target, [string, string]> = {
  es: ['«', '»'],
  it: ['«', '»'],
  ru: ['«', '»'],
  ar: ['«', '»'],
  de: ['„', '“'],
  ja: ['「', '」'],
  hi: ['“', '”'],
  id: ['“', '”'],
  ko: ['“', '”'],
  pt: ['“', '”'],
  tr: ['“', '”'],
  vi: ['“', '”'],
  zh: ['“', '”'],
}
const QUOTED = [/«\s?([^«»]*?)\s?»/g, /“([^“”]*)”/g, /„([^„“”]*)[“”]/g, /「([^「」]*)」/g]

function requote(lang: Target, text: string): string {
  const [open, close] = STYLE[lang]
  return QUOTED.reduce(
    (out, pattern) => out.replace(pattern, (_, inner: string) => `${open}${inner}${close}`),
    text,
  )
}

function applyRound(args: readonly string[]) {
  const { dir, memory, round } = pathsOf(args)
  if (!existsSync(round))
    throw new Error(`No round to apply (${shown(round)}): pnpm i18n:round builds one.`)
  const input = new Map<
    Target,
    {
      strings: Map<string, string>
      plurals: Map<string, { hash: string; forms: Forms }>
      redo: Map<string, { hash: string; text: string }>
    }
  >()
  const left: string[] = []
  for (const lang of TARGETS) {
    if (!existsSync(jobPath(round, lang))) continue
    const job = readJob(round, lang)
    const hashOf = new Map([...job.strings, ...job.plurals].map(entry => [entry.id, entry.hash]))
    const entryOf = new Map(job.strings.map(entry => [entry.id, entry]))
    const strings = new Map<string, string>()
    const plurals = new Map<string, { hash: string; forms: Forms }>()
    const redo = new Map<string, { hash: string; text: string }>()
    for (const name of partsOf(round, lang)) {
      const result = checkPart(lang, name, round, dir)
      if (result.missing || result.problems.length) {
        left.push(result.line)
        continue
      }
      const output = new Map<string, unknown>(
        Object.entries(readJson(outPath(round, lang, name)) ?? {}),
      )
      for (const item of readPart(round, lang, name).items) {
        const value = output.get(item.id)
        const hash = hashOf.get(item.id)
        if (hash === undefined) continue
        if (!isPlural(item) && typeof value === 'string') {
          const text = requote(lang, value)
          // A key sent back by a review replaces its translation; the others were pending.
          const entry = entryOf.get(item.id)
          const sentBack = new Set(entry?.redo ?? [])
          for (const key of sentBack) redo.set(key, { hash, text })
          if ((entry?.keys ?? []).some(key => !sentBack.has(key))) strings.set(hash, text)
        }
        if (isPlural(item) && value && typeof value === 'object') {
          const forms: Forms = {}
          for (const [form, text] of Object.entries(value))
            if (typeof text === 'string') forms[form] = requote(lang, text)
          plurals.set(item.key, { hash, forms })
        }
      }
    }
    input.set(lang, { strings, plurals, redo })
  }
  const result = assemble({ dir, memory, round: input })
  return { result, left, round }
}

if (isMain(import.meta.url)) {
  try {
    const { result, left, round } = applyRound(process.argv.slice(2))
    for (const lang of TARGETS)
      console.log(
        `${lang}: ${result.fromRound.get(lang) ?? 0} line(s) applied, ${result.pending.get(lang)?.size ?? 0} still in English`,
      )
    for (const move of result.moves) console.log('cognates fixture:', move)
    if (left.length) {
      console.log(`Left in ${shown(round)}/ until fixed or written, then apply again:`)
      for (const line of left) console.log('  ' + line)
    } else {
      rmSync(round, { recursive: true, force: true })
      console.log(`Every part applied: ${shown(round)}/ deleted.`)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
