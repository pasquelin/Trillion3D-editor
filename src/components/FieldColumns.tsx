import type { ReactNode, Ref } from 'react'
import { cn } from '@/helpers/cn'
import {
  FIELD_COLUMNS,
  FIELD_GLYPH,
  FIELD_GLYPH_DRAWN,
  FIELD_GLYPH_QUIET,
  FIELD_TOOLS,
} from './panelStyles'
import { UiIcon } from './UiIcon'

type FieldColumnsProps = {
  /** What stands in the glyph's box: a `FieldGlyph`, or an asset field's picture. */
  glyph: ReactNode
  /** The control, which takes what the glyph and the tools leave. */
  children: ReactNode
  /** The field's own tools; their room is kept empty without them. */
  tools?: ReactNode
  ref?: Ref<HTMLSpanElement>
}

/**
 * The columns of a chooser field after its name: the glyph of what it holds, the control, the
 * room of its tools. Written once for the asset field and the plain select that stands among
 * them, so in a group read one under the other their lists share both edges, and no row leaves a
 * hole where its neighbours show a glyph. The parts are marked (`data-field-…`) for what reads
 * the layout back: the tests, never a style.
 */
export function FieldColumns({ glyph, children, tools, ref }: FieldColumnsProps) {
  return (
    <span ref={ref} className={FIELD_COLUMNS} data-field-columns="">
      {glyph}
      {children}
      <span className={FIELD_TOOLS} data-field-tools="">
        {tools}
      </span>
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
