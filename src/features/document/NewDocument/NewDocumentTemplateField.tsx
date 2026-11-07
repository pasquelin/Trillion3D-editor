import { mdiBookshelf } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import type { NewKind } from '@/features/document/creatable'
import { KIND_INK } from '@/features/content/kindStyle'
import {
  entryOf,
  essentialsOf,
  hasMore,
  type LibraryEntry,
} from '@/features/library/libraryCatalog'
import { showLibrary } from '@/features/shell/dialogStore'
import { NewDocumentTemplateTile } from './NewDocumentTemplateTile'

type NewDocumentTemplateFieldProps = {
  kind: NewKind
  /** The starting point chosen: a template's id, or a preset's (`creationOf`). */
  value: string
  onChange: (entry: LibraryEntry) => void
}

/**
 * What a new document opens on: ADS's row of tiles, kept to its essentials so the folder tree under
 * it keeps its height, then « Voir plus », the whole library of the kind. A starting point chosen
 * there leads the row, so what will be made is always in sight. The form is mounted per kind, so
 * one value serves whichever is shown; a project starts from what a scene starts from.
 */
export function NewDocumentTemplateField({ kind, value, onChange }: NewDocumentTemplateFieldProps) {
  const { t } = useTranslation()
  const shelf = kind === 'project' ? 'level' : kind
  const essentials = essentialsOf(shelf)
  const picked = essentials.some(entry => entry.id === value) ? null : entryOf(shelf, value)
  const shown = picked ? [picked, ...essentials] : essentials
  // A kind made from nothing, as ADS's sky: no row, no question.
  if (shown.length === 0) return null

  const seeMore = async () => {
    const entry = await showLibrary(shelf, value)
    if (entry) onChange(entry)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-muted text-xs">{t('documents.templateField')}</span>
      <ul className="m-0 flex list-none gap-1.5 overflow-x-auto p-0 pb-1">
        {shown.map(entry => (
          <li key={entry.id}>
            <NewDocumentTemplateTile
              id={entry.id}
              caption={t(entry.caption)}
              hint={t(entry.hint)}
              icon={entry.icon}
              ink={KIND_INK[shelf]}
              selected={value === entry.id}
              onPick={() => onChange(entry)}
            />
          </li>
        ))}
        {hasMore(shelf) && (
          <li>
            <NewDocumentTemplateTile
              id="more"
              caption={t('documents.templateMore')}
              hint={t('documents.templateMoreHint')}
              icon={mdiBookshelf}
              ink="text-muted"
              onPick={() => void seeMore()}
            />
          </li>
        )}
      </ul>
    </div>
  )
}
