/**
 * What the editor ships, and under which terms — AI Desktop Studio's `Licence`. Written by
 * `scripts/collect-licences.ts` into `shared/licences.json`, read by the window the Help menu opens.
 */
export type Licence = {
  name: string
  /** Absent where a component carries no number: the window then says so from a bundle. */
  version?: string
  /** SPDX identifier as the package declares it, or `UNKNOWN` when it declares none. */
  spdx: string
  /** Full licence text, so the window is the notice rather than a link to it. */
  text: string
  /** Required publisher wording, always visible even when the full text is folded. */
  attribution?: string
  /** Where the corresponding sources are — a URL, never a sentence about one. */
  sources?: string
  /** Marks a source offered as the very version shipped, untouched. */
  unmodified?: boolean
}
