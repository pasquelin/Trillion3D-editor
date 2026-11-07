/** What a model wrote, as it wrote it — the editor carries no dictionary to say it otherwise. */
const asWritten = (text: string): string => text

/**
 * Says a text the model itself wrote — a label, a description, a group heading — in the
 * editor's language.
 *
 * AI Desktop Studio looks the English text up in a dictionary of its own (`model-text.fr.json`,
 * French only), since the cloud answers in English alone. The editor has no such dictionary yet,
 * so the text is said as the model wrote it — the very fallback ADS uses for any text nobody
 * translated. Applied when rendering, as there, so a dictionary added later lands here alone.
 */
export function useModelText(): (text: string) => string {
  return asWritten
}
