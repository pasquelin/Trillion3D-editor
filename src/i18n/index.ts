import type { Language } from '@shared/i18n/languages'
import { ar } from './ar'
import { de } from './de'
import { en } from './en'
import { es } from './es'
import { fr } from './fr'
import { hi } from './hi'
import { id } from './id'
import { it } from './it'
import { ja } from './ja'
import { ko } from './ko'
import { pt } from './pt'
import { ru } from './ru'
import { tr } from './tr'
import { vi } from './vi'
import { zh } from './zh'

/**
 * Every language the editor speaks, the same fifteen as AI Desktop Studio. One directory of
 * sections per language, merged by that directory's index — see `fr/index.ts`.
 *
 * `typeof fr`, never an index signature: a key missing from a language is then a type error, and
 * `allLanguages.test.ts` covers what a type cannot see (a key too many, a placeholder dropped).
 *
 * All fifteen at once, for the guards that compare them: the editor itself fetches a language
 * when it is spoken (`i18n.ts`), so nothing on the page imports this.
 */
export const TRANSLATIONS: Record<Language, typeof fr> = {
  fr,
  en,
  ar,
  de,
  es,
  hi,
  id,
  it,
  ja,
  ko,
  pt,
  ru,
  tr,
  vi,
  zh,
}

export type { Translations } from './fr'
