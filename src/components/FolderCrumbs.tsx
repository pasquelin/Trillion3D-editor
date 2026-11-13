import { FOLDER_ROOT, folderTrail, nameOf } from '@shared/domain/folder'
import type { HintFactory } from '@/helpers/tooltip'
import { Crumbs } from './Crumbs'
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

/** The folders above the one browsed, for a flat listing, which shows one folder at a time. */
export function FolderCrumbs({
  folder,
  onPick,
  labels,
  tip,
  className,
  crumb: named,
}: FolderCrumbsProps) {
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
    <Crumbs
      trail={folderTrail(folder)}
      face={face}
      onPick={onPick}
      labels={labels}
      tip={tip}
      className={className}
    />
  )
}
