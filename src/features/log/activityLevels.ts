import { mdiAlertCircleOutline, mdiAlertOutline, mdiCheckCircleOutline } from '@mdi/js'
import type { StatusTone } from '@/components/styles'
import type { LogLevel } from '@/stores/editor'

export const GLYPHS: Record<LogLevel, string> = {
  info: mdiCheckCircleOutline,
  warn: mdiAlertOutline,
  error: mdiAlertCircleOutline,
}

/**
 * Shared with the toasts, which stopped holding failures alone: a warning that paints itself red
 * says the studio broke where it meant to say the studio is about to do something surprising.
 *
 * The SENSE, never the ink — `TONE_TEXT` holds the colour, as it does for every status of the
 * studio. A second table of shades here is a second place for `danger` to drift.
 */
export const TONES: Record<LogLevel, StatusTone> = {
  info: 'muted',
  warn: 'warning',
  error: 'danger',
}
