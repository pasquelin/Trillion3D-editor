import { useSyncExternalStore } from 'react'
import { languagePreference, onLanguagePreference } from '@/i18n/i18n'
import type { LanguagePreference } from '@shared/i18n/languages'

/** The language the reader chose — `system` or a code — re-read whenever it changes. */
export function useLanguagePreference(): LanguagePreference {
  return useSyncExternalStore(onLanguagePreference, languagePreference)
}
