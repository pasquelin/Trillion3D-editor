import { mdiChevronRight } from '@mdi/js'
import { Fragment } from 'react'
import { FOLDER_ROOT, folderTrail, nameOf } from '@shared/domain/folder'
import { cn } from '@/helpers/cn'
import type { HintFactory } from '@/helpers/tooltip'
import { UiIcon } from './UiIcon'

export type FolderCrumbsProps = {
  /** The folder being browsed. `FOLDER_ROOT` shows the project's own crumb, alone. */
  folder: string
  onPick: (folder: string) => void
  /**
   * Already translated: this draws what it is handed and looks nothing up. `hint` explains a crumb
   * above the folder shown, `here` the folder shown itself.
   */
  labels: { nav: string; projectFolder: string; hint: string; here: string }
  /** From the host, which alone knows whether there is room below the crumbs or above them. */
  tip: HintFactory
  className?: string
  /**
   * A crumb the host names itself, with a glyph — a folder whose name on disk is not the one a
   * reader knows it by (the editor's `.trash`, its trash). Absent, every crumb is its folder's name.
   */
  crumb?: (folder: string) => { name: string; icon: string } | undefined
}

const CRUMB = cn(
  'text-mini cursor-pointer truncate border-none bg-transparent p-0 transition-colors',
  'underline-offset-2 hover:underline',
)

/**
 * The way back up, for a flat listing: it shows one folder at a time, so walking down a level
 * would shut a door behind you.
 *
 * Every crumb is a way there, the folder shown included: a search or a filter can hide it behind
 * what it found, and its crumb shows it whole again. Underlined under the pointer, as a link is:
 * muted words alone did not read as something to press.
 *
 * Not a factory: a crumb shows its own name (WCAG 2.5.3).
 */
export function FolderCrumbs({
  folder,
  onPick,
  labels,
  tip,
  className,
  crumb: named,
}: FolderCrumbsProps) {
  const trail = folderTrail(folder)
  const face = (at: string) => {
    const own = named?.(at)
    if (!own) return at === FOLDER_ROOT ? labels.projectFolder : nameOf(at)
    return (
      <span className="inline-flex items-center gap-2">
        <UiIcon path={own.icon} size={12} className="shrink-0" />
        {own.name}
      </span>
    )
  }

  return (
    <nav
      aria-label={labels.nav}
      className={cn('flex min-w-0 items-center gap-2 px-2 py-1.5', className)}
    >
      {trail.map((crumb, index) => {
        const here = index === trail.length - 1
        return (
          <Fragment key={crumb}>
            {index > 0 && (
              <UiIcon path={mdiChevronRight} size={12} className="text-muted shrink-0" />
            )}
            <button
              type="button"
              aria-current={here ? 'location' : undefined}
              {...tip(here ? labels.here : labels.hint)}
              onClick={() => onPick(crumb)}
              className={cn(CRUMB, here ? 'text-text' : 'text-muted hover:text-text shrink-0')}
            >
              {face(crumb)}
            </button>
          </Fragment>
        )
      })}
    </nav>
  )
}
