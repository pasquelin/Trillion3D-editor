import { isRecord } from '../guards'

/**
 * What a document names a typeface by — AI Desktop Studio's `shared/domain/font.ts`, the part an
 * interface reads. An embedded face ships with the editor and with every exported game, so a text
 * set in one reads the same everywhere; a system face is whatever the player has installed.
 */
export type FontSource = 'embedded' | 'system'

export const FONT_SOURCES: readonly FontSource[] = ['embedded', 'system']

export type FontRef = {
  source: FontSource
  family: string
}

/** A typeface the editor ships, and the file its outlines are in (`public/fonts/`). */
export type EmbeddedFont = {
  family: string
  file: string
}

/** The three faces ADS ships, one per shape of letter, all under the SIL Open Font License. */
export const EMBEDDED_FONTS: readonly EmbeddedFont[] = [
  { family: 'Lato', file: 'Lato-Regular.ttf' },
  { family: 'IBM Plex Serif', file: 'IBMPlexSerif-Regular.ttf' },
  { family: 'IBM Plex Mono', file: 'IBMPlexMono-Regular.ttf' },
]

/** What a text is set in until someone says otherwise. Embedded, so a default never goes missing. */
export const DEFAULT_FONT: FontRef = Object.freeze({ source: 'embedded', family: 'Lato' })

export function embeddedFontOf(family: string): EmbeddedFont | null {
  return EMBEDDED_FONTS.find(font => font.family === family) ?? null
}

/**
 * What a stored value says about a typeface, or the default when it says nothing usable — a
 * document written before texts had a font, a family named as a number, a hand-edited file.
 */
export function readFontRef(value: unknown): FontRef {
  if (!isRecord(value)) return DEFAULT_FONT

  const { source, family } = value
  if (typeof family !== 'string' || family === '') return DEFAULT_FONT
  if (source === 'system') return { source: 'system', family }

  return source === 'embedded' && embeddedFontOf(family)
    ? { source: 'embedded', family }
    : DEFAULT_FONT
}
