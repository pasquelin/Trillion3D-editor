import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import {
  DEFAULT_LANGUAGE,
  effectiveLanguage,
  LANGUAGE_PREFERENCES,
  LANGUAGES,
  pageLanguage,
  type Language,
  type LanguagePreference,
} from '@shared/i18n/languages'
import { PSEUDO_LANGUAGE, pseudoLocalize, type Bundle } from '@shared/i18n/pseudo'
import { whenIdle } from '@/helpers/idle'
import { readStored, writeStored } from '@/helpers/storage'

/**
 * Screen text lives in `i18n/<language>/<section>.json`, one section per surface — the same
 * fifteen languages as AI Desktop Studio. English keys, one namespace. Agents read English
 * (`lng: 'en'`), fetched when one first asks (`englishReady`).
 *
 * The page reads the section files themselves, every one of a directory, so a section added there
 * reaches the screen without a list to keep; each language's `index.ts` merges the same files for
 * the typecheck and the guards. French ships in the bundle, as the fallback every other language
 * leans on; the fourteen others are fetched when spoken, one chunk each (`vite.config.ts`).
 *
 * The engine's field words (`engineFields.json`, 0.7 to 1.4 MB a language, four fifths of each)
 * stay out of all of it: only the forms that draw engine fields read them (`wantFieldWords`).
 */
const FRENCH = import.meta.glob<Bundle>(['./fr/*.json', '!./fr/engineFields.json'], {
  eager: true,
  import: 'default',
})
const LATER = import.meta.glob<Bundle>(['./*/*.json', '!./fr/*.json', '!./*/engineFields.json'], {
  import: 'default',
})
const FIELD_WORDS = import.meta.glob<Bundle>('./*/engineFields.json', { import: 'default' })

/** Sections hold distinct roots (`sections.test.ts`), so a plain spread merges them. */
const merged = (sections: readonly Bundle[]): Bundle =>
  sections.reduce<Bundle>((bundle, section) => ({ ...bundle, ...section }), {})

const fr = merged(Object.values(FRENCH))

/** What the setting holds: a language, or `system` — the browser's own, which is the default. */
const PREFERENCE_KEY = 't3d-editor.language'

/**
 * The switch that swaps the interface for the pseudo-locale, read from storage so it survives a
 * reload and can be flipped from the devtools. Development builds only: the pseudo-locale is a
 * detector, not a language, and a reader who found it would face an editor nobody can read.
 */
export const PSEUDO_LOCALE_FLAG = 't3d-editor.pseudo-locale'

function storedPreference(): LanguagePreference {
  const kept = readStored(PREFERENCE_KEY)
  return LANGUAGE_PREFERENCES.find(preference => preference === kept) ?? 'system'
}

/**
 * The browser's languages in its own order, as the desktop studio reads the machine's — after the
 * page's own, when the reader came by a language's page (`/fr/`): the editor opens in the language
 * the reader chose to read it in. A language picked in the settings still wins.
 */
function browserLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return []
  const browser = navigator.languages.length > 0 ? navigator.languages : [navigator.language]
  const page = typeof location === 'undefined' ? null : pageLanguage(location.pathname)
  return page ? [page, ...browser] : browser
}

/** No page in a node test: the bundles still load, the document is left alone. */
const onPage = typeof document !== 'undefined'

/**
 * What the document says it is written in, and which way it runs: a screen reader picks its
 * voice from `lang`, and Arabic lays the whole page out right to left from `dir`.
 */
function declareLanguage(language: Language): void {
  if (!onPage) return
  document.documentElement.lang = language
  document.documentElement.dir = LANGUAGES.find(one => one.code === language)?.direction ?? 'ltr'
}

const pseudo = import.meta.env.DEV && readStored(PSEUDO_LOCALE_FLAG) === 'on'
let preference = storedPreference()
const listeners = new Set<() => void>()

export const i18n = i18next.createInstance()

const initial = effectiveLanguage(preference, browserLanguages())
// The pseudo text is French wearing accents, so that is what the document says it is written in.
declareLanguage(pseudo ? DEFAULT_LANGUAGE : initial)

const pseudoBundle = (): Bundle => pseudoLocalize(fr)

void i18n.use(initReactI18next).init({
  resources: {
    [DEFAULT_LANGUAGE]: { translation: fr },
    ...(pseudo ? { [PSEUDO_LANGUAGE]: { translation: pseudoBundle() } } : {}),
  },
  lng: pseudo ? PSEUDO_LANGUAGE : initial,
  // French is the reference and the fullest bundle: a key missing elsewhere reads in French.
  fallbackLng: DEFAULT_LANGUAGE,
  interpolation: { escapeValue: false },
  returnNull: false,
  // A bundle that lands after a render (this module hot-reloaded under a drawn window) redraws it.
  react: { bindI18nStore: 'added' },
})

const loading = new Map<string, Promise<void>>()

/** Fetched once per language and part; a part that failed is asked again next time. */
function once(key: string, fetch: () => Promise<void>): Promise<void> {
  const known = loading.get(key)
  if (known) return known
  const started = fetch().catch((error: unknown) => {
    loading.delete(key)
    throw error
  })
  loading.set(key, started)
  return started
}

function load(language: Language): Promise<void> {
  if (language === DEFAULT_LANGUAGE) return Promise.resolve()
  return once(language, async () => {
    const parts = Object.entries(LATER).filter(([path]) => path.startsWith(`./${language}/`))
    const bundle = merged(await Promise.all(parts.map(([, part]) => part())))
    i18n.addResourceBundle(language, 'translation', bundle, true, true)
  })
}

/** Laid over the language's bundle, which a form can ask for before it has arrived. */
function loadFieldWords(language: Language): Promise<void> {
  return once(`${language}:fields`, async () => {
    const words = await FIELD_WORDS[`./${language}/engineFields.json`]?.()
    if (!words) return
    i18n.addResourceBundle(language, 'translation', words, true, true)
    if (pseudo && language === DEFAULT_LANGUAGE)
      i18n.addResourceBundle(PSEUDO_LANGUAGE, 'translation', pseudoLocalize(words), true, true)
  })
}

/** The language on screen, the one a form's field words are fetched in. */
let shown: Language = pseudo ? DEFAULT_LANGUAGE : initial
let fieldWordsWanted = false

/**
 * Called by what draws an engine field (`fieldWords.ts`), and once the editor is idle: the words
 * are then on hand before a reader opens a form, and an agent that opens one first still gets
 * them. A form drawn before they land shows the engine's names, then redraws (`bindI18nStore`).
 */
export function wantFieldWords(): void {
  if (fieldWordsWanted) return
  fieldWordsWanted = true
  loadFieldWords(shown).catch((error: unknown) => {
    // The next form drawn asks again.
    fieldWordsWanted = false
    console.warn('[i18n] the engine field words did not load', error)
  })
}

/**
 * Settled once the first screen can be drawn in the reader's language. A language that fails to
 * arrive reads in French rather than holding the window back.
 */
export const i18nReady: Promise<void> = load(initial).catch((error: unknown) =>
  console.warn('[i18n] a language did not load', error),
)

/**
 * English, which agents read (`lng: 'en'`): what answers an agent in words awaits it first. One
 * that fails to arrive reads in French, as any other language does.
 */
export const englishReady = (): Promise<void> =>
  load('en').catch((error: unknown) => console.warn('[i18n] English did not load', error))

// Once the page is idle — ten seconds at most —, or three seconds in where it has no idle callback.
if (onPage) void i18nReady.then(() => whenIdle(wantFieldWords, 10000, 3000))

function apply(): void {
  if (pseudo) return
  const language = effectiveLanguage(preference, browserLanguages())
  void Promise.all([load(language), fieldWordsWanted ? loadFieldWords(language) : null])
    .then(() => {
      // A second choice made while the first was loading wins.
      if (effectiveLanguage(preference, browserLanguages()) !== language) return
      shown = language
      declareLanguage(language)
      return i18n.changeLanguage(language)
    })
    .catch((error: unknown) => console.warn('[i18n] a language did not load', error))
}

// `system` follows the browser when its language changes, without a reload.
if (onPage)
  window.addEventListener('languagechange', () => {
    if (preference === 'system') apply()
  })

export function languagePreference(): LanguagePreference {
  return preference
}

/** Chosen in Settings › Editor › Language; kept in this browser, for every project. */
export function setLanguagePreference(next: LanguagePreference): void {
  preference = next
  writeStored(PREFERENCE_KEY, next)
  apply()
  for (const listener of listeners) listener()
}

export function onLanguagePreference(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
