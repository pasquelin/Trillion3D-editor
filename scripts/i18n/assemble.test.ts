import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

let work = ''

beforeAll(() => {
  work = mkdtempSync(resolve(tmpdir(), 'i18n-assemble-'))
  // AI Desktop Studio's words would fill some lines the record forgot, and only on a machine
  // that has them: without them the guard sees every loss, the same everywhere.
  vi.stubEnv('ADS_I18N', resolve(work, 'no-ads'))
})

afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(work, { recursive: true, force: true })
})

/** A whole assemble over the fifteen languages: alone it takes about the default five seconds. */
const ASSEMBLES = 30_000

describe('assemble', () => {
  it(
    'takes no translation out of a built language without setting it aside',
    async () => {
      // Imported here, after the stub: the pipeline reads where ADS lives when it loads.
      const { flatBundle, I18N, MEMORY, PLURAL, TARGETS } = await import('./bundle.ts')
      const { assemble, familyId } = await import('./assemble.ts')
      const dir = resolve(work, 'i18n')
      const memory = resolve(work, 'sources.json')
      cpSync(I18N, dir, { recursive: true })
      cpSync(MEMORY, memory)

      const before = new Map(TARGETS.map(lang => [lang, flatBundle(dir, lang)]))
      const result = assemble({ dir, memory })

      // A line back in English whose translation is not in `stale` is gone for good; one whose
      // source changed is set aside there and waits for its round, which is the normal state.
      // A plural family counts once per language, however many of its forms went.
      const lost = new Set<string>()
      const lines = new Set<string>()
      const langs = new Set<string>()
      for (const lang of TARGETS) {
        const after = result.bundles.get(lang)
        for (const [key, was] of before.get(lang) ?? []) {
          const now = after?.get(key)
          if (now === undefined || now === was || !result.isPending(lang, key)) continue
          const plural = PLURAL.exec(key)
          const id = plural ? familyId(key.replace(PLURAL, '')) : key
          const kept = Object.values(result.stale[id] ?? {}).some(byLang => {
            const value = byLang[lang]
            return typeof value === 'string' ? value === was : value?.[plural?.[1] ?? ''] === was
          })
          if (kept) continue
          lost.add(`${lang} ${id}`)
          lines.add(id)
          langs.add(lang)
        }
      }

      expect(
        lost.size,
        `An assemble would put ${lines.size} line(s) back in English in ${langs.size} language(s) ` +
          `and lose their translation (${lost.size} in all), first: ${[...lines].slice(0, 5).join(', ')}. ` +
          'scripts/i18n/sources.json must be committed with the languages a round was applied to; ' +
          'docs/fr/architecture.md « Les langues » gives the recovery.',
      ).toBe(0)
    },
    ASSEMBLES,
  )
})
