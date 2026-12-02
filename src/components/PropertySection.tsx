import { createContext, useContext, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/helpers/cn'
import { useSectionFold } from '@/hooks/useSectionFold'
import { FieldColumnsScope } from './FieldColumns'
import { PropertyFilter, PropertyMatch } from './propertyFilter'
import { PropertySectionHead, sectionInset, type SectionEnable } from './PropertySectionHead'
import { FIELD_HELP, FIELD_SECTION, PROPERTY_BODY } from './styles'

export type PropertySectionProps = {
  title: string
  children: ReactNode
  /**
   * Buttons the SECTION owns, at the end of its heading. Beside the fold, never inside it: a
   * button within a button is not markup a browser keeps.
   */
  actions?: ReactNode
  /**
   * A switch in the title row for what the whole section stands for, read folded or not. Its rows
   * show only while it is on: a field of something off changes nothing. Unfolded while off, one
   * quiet line says why it is empty: what to turn on first when the switch waits on another
   * (`blocked`), else to turn it on.
   */
  enable?: SectionEnable
  /**
   * Already translated, one line: what this group of properties DOES, for a reader who has never
   * seen the format. Drawn under the heading and only while unfolded — a sentence about rows
   * nobody can see is noise.
   */
  description?: string
  /**
   * A section standing on its own plate rather than stacked under the one above it.
   *
   * What a DOCUMENT needs and a dock panel does not: an inspector's sections are a single run of
   * properties divided by rules, whereas a file opened in the centre is a page of separate
   * blocks, and a fold with no ground of its own read as part of the block above it.
   */
  plate?: boolean
  /** Sections a node rarely needs open on sight can start folded. */
  defaultOpen?: boolean
  /**
   * Starting folded, it stays so under a search a title above it answered — every row of it
   * answers then, as with no search — rather than opening as a search opens every section: a run
   * of many such sections (a ragdoll's tuning groups) reads as it does unsearched, and mounts no
   * row until one is opened.
   */
  foldedUnderAnswer?: boolean
  /** The handle the MCP folds this section by. Never a translated word. */
  scId?: string
  /** A short value read at the end of the heading, folded or not (`PropertySectionHead`). */
  aside?: string
}

/**
 * Whether a section stands in another's body. A nested one adds no inset of its own: its heading,
 * its sentence and its rows line up with the rows of the section around it, at any depth.
 */
const NestedSection = createContext(false)

/** One group of properties under a heading that folds. What is open is session state. */
export function PropertySection({
  title,
  children,
  actions,
  enable,
  description,
  plate,
  defaultOpen = true,
  foldedUnderAnswer = false,
  scId,
  aside,
}: PropertySectionProps) {
  const { t } = useTranslation()
  // Open under the Details search whatever its default: folded, it mounts no row to answer it —
  // but where a title above answered, and it asks to stay as it is unsearched.
  const filter = useContext(PropertyFilter)
  const searching = filter !== null && !(foldedUnderAnswer && filter.matched)
  const { open, toggle } = useSectionFold(defaultOpen || searching)
  const off = enable !== undefined && !enable.on
  const nested = useContext(NestedSection)
  const inset = sectionInset(nested)

  return (
    <section
      className={cn(
        'border-border',
        plate ? 'bg-panel rounded-(--radius-sc-md) border' : 'border-b last:border-b-0',
      )}
    >
      <PropertySectionHead
        title={title}
        open={open}
        toggle={toggle}
        actions={actions}
        enable={enable}
        plate={plate}
        nested={nested}
        aside={aside}
        scId={scId}
      />

      {open && description && <p className={cn(FIELD_HELP, 'm-0 pb-2', inset)}>{description}</p>}

      {/* An open section showing nothing reads as broken: it says why, and how to fill it. */}
      {open && off && (
        <p className={cn(FIELD_HELP, 'm-0 pb-2', inset)}>
          {enable.blocked ?? t('inspector.sectionOff')}
        </p>
      )}

      {/* Unmounted rather than hidden: a folded section keeps no field mounted, and a scene with
          six sections folded costs nothing to render. */}
      {open && !off && (
        // Its width is what its rows' tools are counted by (`FIELD_SECTION`).
        <div className={cn(PROPERTY_BODY, FIELD_SECTION, inset)}>
          {/* The heading answers the search too: « Nuages » keeps every row of the clouds, none of
              which says the word. */}
          <NestedSection.Provider value>
            {/* Its rows' columns are its own, a nested section's apart (`FieldColumnsScope`). */}
            <FieldColumnsScope>
              <PropertyMatch label={title}>{children}</PropertyMatch>
            </FieldColumnsScope>
          </NestedSection.Provider>
        </div>
      )}
    </section>
  )
}
