import { describe, expect, it } from 'vitest'
import { isRecord } from '@shared/guards'
import { TRANSLATIONS } from './i18n'

/**
 * Unreal is the editor's design reference, never something it cites: no « comme Unreal », no
 * « Unreal's X », no Unreal property name quoted as a reference — a line says what its control or
 * its code does. The one exception is the navigation / shortcut preset named after it, in its
 * code and its label: no document names it but `AGENTS.md`, which states this rule.
 */
const UNREAL = /unreal/i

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

const mentions = (path: string, text: string, word = UNREAL) =>
  text
    .split('\n')
    .flatMap((line, index) => (word.test(line) ? [`${path}:${index + 1}: ${line.trim()}`] : []))

function flatten(bundle: unknown, prefix = '', into = new Map<string, string>()) {
  if (!isRecord(bundle)) return into
  for (const [name, value] of Object.entries(bundle)) {
    const key = prefix ? `${prefix}.${name}` : name
    if (isRecord(value)) flatten(value, key, into)
    else into.set(key, String(value))
  }
  return into
}

describe('the word « Unreal »', () => {
  it('is written in no source of the editor but the navigation preset named after it', () => {
    const found = files
      .filter(([path]) => path.startsWith('src/') && !ALLOWED_FILES.has(path))
      .flatMap(([path, text]) => mentions(path, text))
    expect(found).toEqual([])
  })

  it('is written in no script, bridge file or document but the translators’ brief', () => {
    const found = files
      .filter(([path]) => !path.startsWith('src/') && !ALLOWED_FILES.has(path))
      .flatMap(([path, text]) => mentions(path, text))
    expect(found).toEqual([])
  })

  it('names no file', () => {
    expect(files.map(([path]) => path).filter(path => UNREAL.test(path))).toEqual([])
  })

  it('is shown by no translation but the preset’s label, in any language', () => {
    const found = Object.entries(TRANSLATIONS).flatMap(([language, bundle]) =>
      [...flatten(bundle)]
        .filter(([key, text]) => UNREAL.test(text) && !ALLOWED_KEYS.has(key))
        .map(([key, text]) => `${language} ${key}: ${text}`),
    )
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

/**
 * Its tools are cited no more than its name — the particle editor is not « Niagara’s », the
 * character tab not « Persona’s »: a line says what the editor’s own panel does.
 */
const TOOL_NAMES = /\b(niagara|persona)\b/i
/** Spanish and Italian say « persona » for a person: there, only the particle editor’s name. */
const TOOL_NAMES_ABROAD = /\bniagara\b/i

describe('the names of its tools', () => {
  it('are written in no source, script, bridge file or document', () => {
    const found = files.flatMap(([path, text]) => mentions(path, text, TOOL_NAMES))
    expect(found).toEqual([])
  })

  it('are shown by no translation, in any language', () => {
    const found = Object.entries(TRANSLATIONS).flatMap(([language, bundle]) =>
      [...flatten(bundle)]
        .filter(([, text]) =>
          (language === 'fr' || language === 'en' ? TOOL_NAMES : TOOL_NAMES_ABROAD).test(text),
        )
        .map(([key, text]) => `${language} ${key}: ${text}`),
    )
    expect(found).toEqual([])
  })
})
