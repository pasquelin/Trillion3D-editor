import { mdiFolderPlusOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { UiIcon } from '@/components/UiIcon'
import { WindowButton } from '@/components/WindowButton'
import { WindowNav } from '@/components/WindowNav/WindowNav'
import { WindowNavItem } from '@/components/WindowNav/WindowNavItem'
import type { CreatableKind, NewKind } from '@/features/document/creatable'
import { KIND_ICON, KIND_INK } from '@/features/content/kindStyle'
import { cn } from '@/helpers/cn'
import { HINT_RIGHT } from '@/helpers/tooltip'

export type NewDocumentKindsProps = {
  /** Already ordered by the surface the window was opened from — nearest work first. */
  creatables: readonly CreatableKind[]
  selected: NewKind | null
  /** Every kind is dimmed without one: a document is a file, and a file needs a project. */
  hasProject: boolean
  onSelect: (kind: CreatableKind) => void
  onNewProject: () => void
}

/**
 * What the editor can make, as the column of the window that makes it. The project row is pinned
 * over the scrolling list, the shape the settings window uses for its search field.
 *
 * Inked by SECTION, the hue the Content Browser already gives that file: one colour code, not two.
 */
export function NewDocumentKinds({
  creatables,
  selected,
  hasProject,
  onSelect,
  onNewProject,
}: NewDocumentKindsProps) {
  const { t } = useTranslation()

  return (
    // A gutter of its own inside the shell's: this column holds a button and a list where the
    // other windows hold a search field, and rows against the edge read as a menu that slid out.
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pt-2">
      <WindowButton
        // A margin of its own over the column's gap: the button MAKES something where every row
        // under it only chooses, and read at one gap the two ran as one list.
        className="mb-5 justify-start"
        {...HINT_RIGHT(t('project.newHint'))}
        onClick={onNewProject}
      >
        <UiIcon path={mdiFolderPlusOutline} size={14} className="shrink-0" />
        {t('project.create')}
      </WindowButton>

      <WindowNav>
        {creatables.map(kind => (
          <WindowNavItem
            key={kind}
            active={kind === selected}
            disabled={!hasProject}
            hint={hasProject ? t(`documents.newByKind.${kind}`) : t('common.needs.openProject')}
            className="gap-2 px-2"
            onSelect={() => onSelect(kind)}
          >
            <UiIcon path={KIND_ICON[kind]} size={14} className={cn('shrink-0', KIND_INK[kind])} />
            {t(`documents.kinds.${kind}`)}
          </WindowNavItem>
        ))}
      </WindowNav>
    </div>
  )
}
