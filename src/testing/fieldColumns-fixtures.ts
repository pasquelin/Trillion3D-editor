/**
 * The columns a control stands in on its own line (`FieldColumns`), never those of a box laid out
 * around the line itself: going up, the line — the nearest box holding the control's name, its
 * `<label>` — must not come first. A control with no name has no line to read.
 */
function ownColumnsOf(control: Element | null): Element | null {
  const named =
    control instanceof HTMLButtonElement ||
    control instanceof HTMLSelectElement ||
    control instanceof HTMLInputElement
  const name = named ? control.labels?.[0] : undefined
  const columns = control?.closest('[data-field-columns]')
  if (!name || !columns) return null
  let line = control?.parentElement ?? null
  while (line && !line.contains(name)) line = line.parentElement
  return line?.contains(columns) ? columns : null
}

/**
 * What a chooser field lays out around its control (`FieldColumns`), read from the parts it marks
 * (`data-field-…`), never from their classes:
 * - `glyph`: the path of the glyph drawn in its glyph's box — `null` for an empty box, or a
 *   picture in its place;
 * - `quiet`: whether that glyph is drawn in the quiet ink, saying what the field would hold;
 * - `tools`: whether it keeps its tools' room.
 * `null` where its line lays out no such columns.
 */
export function fieldColumnsOf(control: Element | null) {
  const columns = ownColumnsOf(control)
  if (!columns) return null
  const box = columns.querySelector('[data-field-glyph]')
  return {
    glyph: box?.querySelector('path')?.getAttribute('d') ?? null,
    quiet: box?.getAttribute('data-field-glyph') === 'quiet',
    tools: columns.lastElementChild?.hasAttribute('data-field-tools') === true,
  }
}

/** The buttons drawn in a chooser field's tools' room, in their order. */
export function fieldToolsOf(control: Element | null): HTMLButtonElement[] {
  const room = ownColumnsOf(control)?.querySelector('[data-field-tools]')
  return room ? [...room.querySelectorAll('button')] : []
}
