/**
 * The line a control stands on: going up, the nearest box holding the control's name, its
 * `<label>`. `null` for a control with no name.
 */
function lineOf(control: Element | null): Element | null {
  const named =
    control instanceof HTMLButtonElement ||
    control instanceof HTMLSelectElement ||
    control instanceof HTMLInputElement
  const name = named ? control.labels?.[0] : undefined
  if (!name) return null
  let line = control?.parentElement ?? null
  while (line && !line.contains(name)) line = line.parentElement
  return line
}

/**
 * The columns a control stands in on its own line (`FieldColumns`), never those of a box laid out
 * around the line itself: going up, the line must not come first.
 */
function ownColumnsOf(control: Element | null): Element | null {
  const line = lineOf(control)
  const columns = control?.closest('[data-field-columns]')
  return line && columns && line.contains(columns) ? columns : null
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

/**
 * The buttons a chooser field's tools' room shows in a section wide enough for them, in their
 * order: the set a narrow section folds into « ⋯ » is drawn too, and jsdom evaluates no container
 * query to hide either, so the set is read by its mark.
 */
export function fieldToolsOf(control: Element | null): HTMLButtonElement[] {
  return toolSetOf(control, 'spread')
}

/** The buttons a chooser field's tools' room shows in a narrow section: its « ⋯ » alone. */
export function foldedToolsOf(control: Element | null): HTMLButtonElement[] {
  return toolSetOf(control, 'folded')
}

function toolSetOf(control: Element | null, set: 'spread' | 'folded'): HTMLButtonElement[] {
  const room = ownColumnsOf(control)?.querySelector('[data-field-tools]')
  // A room with no sets marked — a plain list's, or one a host fills — shows what it holds.
  const shown = room?.querySelector('[data-field-tools-set]')
    ? room.querySelector(`[data-field-tools-set="${set}"]`)
    : room
  return shown ? [...shown.querySelectorAll('button')] : []
}

/**
 * Whether a control's line reserves nothing of a chooser field's columns: no glyph's box, no tools'
 * room, none marked — the line its section draws where no row wears a glyph.
 */
export function reservesNothing(control: Element | null): boolean {
  const line = lineOf(control)
  return (
    line !== null &&
    line.querySelector('[data-field-columns], [data-field-glyph], [data-field-tools]') === null
  )
}
