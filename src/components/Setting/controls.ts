import type { SettingValue } from '@shared/domain/settingsPath'

/**
 * What ties any control to the label above it and the help text under it — AI Desktop Studio's
 * `Setting/Row/controls.ts`. Never optional: a field whose label points nowhere is a field a
 * screen reader announces bare.
 */
export type Labelled = {
  id: string
  describedBy: string
  /** What a script names this control by — the setting's own path, never `id`. */
  scId: string
}

/**
 * A control that hands its word over when the field is LEFT rather than on every keystroke —
 * hence `stored` and `onCommit` where the others take `value` and `onChange`.
 *
 * `descriptor` is read for its placeholder only, and typed by that: the editor's descriptors
 * live with the settings window, which these shared controls do not import.
 */
export type CommittedProps = Labelled & {
  descriptor: { placeholderKey?: string }
  stored: SettingValue | undefined
  onCommit: (value: string) => void
}
