import { useTranslation } from 'react-i18next'
import { closingRow } from '@/components/closingRow'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { SubmenuRow } from '@/components/SubmenuRow'
import { useProjectFolderName } from '@/features/content/useProjectFolderName'
import { HINT_RIGHT } from '@/helpers/tooltip'
import type { Submenus } from '@/hooks/useSubmenus'
import { needsProject } from './menuRefusals'
import type { MenuRecentEntry } from './menus'
import {
  recentDocumentFace,
  reopenRecentDocument,
  useRecentDocuments,
} from './recentDocumentsShown'

/**
 * File › Recent documents ▸: the project's documents opened last, as the start page lists them —
 * same order, glyph, name and tooltip —, a click opening one again as a click there does. Rows
 * built as « Ajouter à la collection ▸ » builds its own, which a table cannot list either. With
 * none, one greyed row says so, and why: the row stays, as a native File menu's. Until the list
 * is first read it shows the one last read, or a greyed row saying it is being read — never a
 * « none » not yet known.
 */
export function RecentDocumentsSubmenu({
  id,
  entry,
  submenus,
  onClose,
}: {
  id: string
  entry: MenuRecentEntry
  submenus: Submenus
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { projectId, documents } = useRecentDocuments()
  const root = useProjectFolderName()
  // Greyed, it says what the submenu holds: none yet, or the list being read — never a « none »
  // the read may belie, nor an empty flyout.
  const greyed = (key: string, label: string): MenuRowSpec[] => [
    {
      key,
      label,
      disabled: true,
      tip: HINT_RIGHT(needsProject() ?? t('menus.hints.noRecentDocuments')),
      onSelect: () => undefined,
    },
  ]
  const rows: MenuRowSpec[] =
    projectId === null || documents?.length === 0
      ? greyed('none', t('menus.items.noRecentDocuments'))
      : documents === null
        ? greyed('reading', t('common.loading'))
        : documents.map(document => {
            const { caption, icon, ink, hint } = recentDocumentFace(
              document,
              root,
              t,
              'documents.recentHint',
            )
            return closingRow(
              { key: document.path, label: caption, icon, ink, tip: HINT_RIGHT(hint) },
              () => void reopenRecentDocument(document, projectId),
            )
          })

  return (
    <SubmenuRow id={id} label={t(entry.label)} icon={entry.icon} submenus={submenus}>
      {renderMenuRows(rows, onClose)}
    </SubmenuRow>
  )
}
