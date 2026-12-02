import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import { cn } from '@/helpers/cn'
import {
  FIELD_COLUMNS,
  FIELD_COLUMNS_YIELD,
  FIELD_GLYPH,
  FIELD_GLYPH_DRAWN,
  FIELD_GLYPH_QUIET,
  FIELD_TOOLS,
} from './panelStyles'
import { UiIcon } from './UiIcon'

type FieldColumnsProps = {
  /**
   * What stands in the glyph's box: a `FieldGlyph`, or an asset field's picture. Absent, and no
   * `tools` either, the row reserves nothing — no glyph's box, no tools' room — and its control
   * spans the line as any other's; the box is still drawn, so a list whose section starts
   * reserving keeps its control (and the focus it holds) rather than being mounted afresh.
   */
  glyph?: ReactNode
  /** The control, which takes what the glyph and the tools leave. */
  children: ReactNode
  /** The field's own tools; their room is drawn whenever a glyph or they are given. */
  tools?: ReactNode
  /**
   * The tools' room gives way in a section too narrow for a list to read beside it
   * (`FIELD_COLUMNS_YIELD`): a plain list's empty room, whose default glyph gives way with it.
   */
  yields?: boolean
  ref?: Ref<HTMLSpanElement>
}

/**
 * The columns of a chooser field after its name: the glyph of what it holds, the control, the
 * room of its tools. Written once for the asset field and the plain select that stands among
 * them, so in a group read one under the other their lists share both edges, and no row leaves a
 * hole where its neighbours show a glyph. The parts are marked (`data-field-…`) for what reads
 * the layout back: the tests, never a style.
 */
export function FieldColumns({ glyph, children, tools, yields, ref }: FieldColumnsProps) {
  const reserved = glyph !== undefined || tools !== undefined
  // The slots keep their places whether drawn or not: the control is never re-parented.
  return (
    <span ref={ref} className={FIELD_COLUMNS} data-field-columns={reserved ? '' : undefined}>
      {glyph}
      {children}
      {reserved && (
        <span className={cn(FIELD_TOOLS, yields && FIELD_COLUMNS_YIELD)} data-field-tools="">
          {tools}
        </span>
      )}
    </span>
  )
}

type FieldGlyphProps = {
  icon?: string
  /** Its hue: a file's kind's. */
  ink?: string
  /**
   * Drawn in the quiet ink: the glyph says what the field would hold, not what it holds — an
   * empty field's kinds, a list on « none ».
   */
  quiet?: boolean
  /** The grey of a field that waits (`greyed`), worn with its control. */
  className?: string
}

/** The glyph of what a field holds, in the box every chooser field keeps for one. */
export function FieldGlyph({ icon, ink, quiet, className }: FieldGlyphProps) {
  return (
    <span className={cn(FIELD_GLYPH, className)} data-field-glyph={quiet ? 'quiet' : 'held'}>
      {icon && (
        <span className={cn(FIELD_GLYPH_DRAWN, quiet ? FIELD_GLYPH_QUIET : ink)}>
          <UiIcon path={icon} size="fill" />
        </span>
      )}
    </span>
  )
}

/** Whether the lists of the section around reserve the columns: some row of it wears a glyph. */
const ColumnsReserved = createContext(false)

/** How a row that wears a glyph of its own tells its section so, for as long as it is mounted. */
const ColumnsHeld = createContext<(() => () => void) | null>(null)

/**
 * The run of rows one section lays out one under the other (`PropertySection`'s body): where any
 * of them wears a glyph — an asset field, a list its host gives glyphs —, every list of the run
 * reserves the glyph's column and the tools' room (`useColumnsReserved`), so they all share their
 * left and right edges; where none does, nothing is reserved. No feature asks for it.
 *
 * The decision is for LIST rows alone: a plain select, a choice row, a file field. The other kinds
 * — number, slider, toggle, colour, text, a row whose control is a button — keep the whole control
 * zone and take no glyph; their outer edges are the lists' own, and whether they should also line
 * up with the list's box inside is left to the author's eye in the running editor.
 *
 * A row holds its section while it is MOUNTED, not while it is shown: a file field the Details
 * search hides stays mounted and keeps holding it, on purpose, so the lists keep their columns
 * while a person types and nothing jumps as rows come and go.
 *
 * A section nested in this one is a run of its own: its heading stands between the two, and a
 * folded one mounts no row, so an inner glyph steering the rows above would move them as it
 * unfolds.
 */
export function FieldColumnsScope({ children }: { children: ReactNode }) {
  const [wearing, setWearing] = useState(0)
  const hold = useCallback(() => {
    setWearing(count => count + 1)
    return () => setWearing(count => count - 1)
  }, [])
  return (
    <ColumnsHeld.Provider value={hold}>
      <ColumnsReserved.Provider value={wearing > 0}>{children}</ColumnsReserved.Provider>
    </ColumnsHeld.Provider>
  )
}

/**
 * Said by a row that wears a glyph of its own while it does. Told in a layout effect, so the lists
 * beside it take their columns in the same paint: nothing moves a frame late.
 */
export function useWearsGlyph(wears: boolean) {
  const hold = useContext(ColumnsHeld)
  useLayoutEffect(() => (wears && hold ? hold() : undefined), [wears, hold])
}

/** Whether a list of this section reserves the glyph's column and the tools' room. */
export function useColumnsReserved(): boolean {
  return useContext(ColumnsReserved)
}
